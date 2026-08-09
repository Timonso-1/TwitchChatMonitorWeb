# Vertraute Geräte: 2FA für 7/21/30 Tage überspringen

**Datum:** 2026-08-09
**Status:** Entwurf abgenommen

## Problem

Wer 2FA aktiviert hat, muss bei jeder Anmeldung einen TOTP-Code eingeben — auch am
eigenen Arbeitsrechner, mehrmals täglich. Das ist der häufigste Grund, 2FA gar nicht
erst einzuschalten.

## Ziel

Ein Nutzer kann festlegen, dass an einem *bestimmten Gerät* für 7, 21 oder 30 Tage
kein zweiter Faktor abgefragt wird. Die Anmeldung besteht dort nur aus Benutzername
bzw. E-Mail und Passwort. Voreinstellung bleibt „bei jeder Anmeldung fragen".

## Entscheidungen

| Frage | Entscheidung | Begründung |
|---|---|---|
| Geltungsbereich | pro Gerät/Browser | Am fremden Rechner wird weiter gefragt. Eine kontoweite Schonfrist würde bedeuten, dass ein gestohlenes Passwort allein genügt. |
| Wo eingestellt | Kontoeinstellung + Haken beim Login | Die Regel („bis zu 30 Tage") wird einmal bewusst gesetzt, die Anwendung auf ein konkretes Gerät bleibt pro Anmeldung entscheidbar. |
| Systemgrenze | Umgebungsvariable | Passt zum vorhandenen Muster (`ENFORCE_2FA`, `SESSION_TTL_SECONDS`) und gibt einen Notausschalter ohne Codeänderung. |
| Recovery-Code-Login | darf ebenfalls Vertrauen vergeben | Der Recovery-Code ist ein vollwertiger zweiter Faktor. |

## Datenmodell

### Neue Tabelle `admin_trusted_devices`

`sql/011_trusted_devices.sql` plus Drizzle-Definition in `src/lib/db/schema/auth.ts`.

| Spalte | Typ | Zweck |
|---|---|---|
| `id` | bigint autoincrement, PK | |
| `user_uuid` | char(36), notNull | Besitzer. Das Vertrauen hängt am Account, nicht nur am Browser. |
| `token_hash` | char(64), notNull, unique | SHA-256 des Cookie-Tokens. Der Klartext liegt ausschließlich im Cookie — dasselbe Verfahren wie bei `admin_sessions.id`. |
| `user_agent` | varchar(255), nullable | Anzeige im Profil |
| `ip_address` | varchar(45), nullable | Anzeige im Profil |
| `created_at` | datetime, notNull | |
| `last_used_at` | datetime, notNull | Anzeige; verlängert **nicht** die Gültigkeit |
| `expires_at` | datetime, notNull | Maßgeblich für die Gültigkeit |

Indizes: `idx_trusted_devices_user` auf `user_uuid`, `idx_trusted_devices_expires`
auf `expires_at`, Unique auf `token_hash`.

### Neue Spalte in `admin_users`

`totp_trust_days` int notNull default `0`.
`0` = bei jeder Anmeldung fragen. Sonst ausschließlich `7`, `21` oder `30`.

### Cookie

Name `tp_trusted_device`, 32-Byte-Zufallstoken (`randomToken(32)`), `httpOnly`,
`secure` in Produktion, `sameSite: "lax"`, `path: "/"`, `maxAge` = gewählte Tage
in Sekunden.

## Ablauf

### Anmeldung

In `loginAction`, nach erfolgreicher Passwortprüfung und nur wenn `user.totpEnabled`:

1. Trust-Cookie lesen. Fehlt es, weiter mit Schritt 4.
2. Zeile suchen mit passendem `token_hash`, `user_uuid` = angemeldeter Nutzer und
   `expires_at > jetzt`. Die Bindung an `user_uuid` verhindert, dass ein Cookie für
   einen anderen Account gilt.
3. Treffer: Session direkt mit `twoFactorVerified: true` anlegen, `last_used_at`
   setzen, `auth.login.success` mit `metadata.trustedDevice: true` schreiben,
   `lastLoginAt` aktualisieren, weiter nach `/change-password` bzw. `/dashboard`.
   Kein Treffer oder abgelaufen: Cookie löschen.
4. Session mit `twoFactorVerified: false` anlegen, Weiterleitung nach `/login/2fa`
   — wie bisher.

### 2FA-Bestätigung

In `verifyTwoFactorAction`, nach gültigem TOTP- oder Recovery-Code: Ist das Feld
`trustDevice` gesetzt **und** `effectiveTrustDays(user) > 0`, wird eine Zeile in
`admin_trusted_devices` angelegt (`expires_at` = jetzt + Tage) und das Cookie
gesetzt. Audit `auth.trusted_device.added` mit den Tagen.

### Kein gleitendes Verlängern

Anders als die Session (`getSession` verlängert `expires_at` gleitend) läuft das
Gerätevertrauen nach den gewählten Tagen hart ab. Andernfalls wären „30 Tage" bei
täglicher Nutzung faktisch unbegrenzt.

### Ein Cookie pro Browser

Melden sich zwei Accounts im selben Browser an, überschreibt der zweite das Cookie
des ersten; der erste muss dann wieder 2FA eingeben. Ein Cookie-Name je Account
würde im Browser offenlegen, welche Accounts dort benutzt werden — der schlechtere
Tausch.

## Effektive Regel

```
effectiveTrustDays(user) = min(user.totpTrustDays, TRUSTED_DEVICE_MAX_DAYS)
```

`TRUSTED_DEVICE_MAX_DAYS` steht in `.env.example`, Standard `30`.

- `0` schaltet das Feature panelweit ab: keine Auswahl im Profil, kein Haken beim
  Login, keine Geräteliste; bestehende Zeilen werden nicht mehr ausgewertet.
- Ein kleinerer Wert (z. B. `7`) begrenzt die Auswahl auf die zulässigen Stufen und
  deckelt eine bereits gespeicherte längere Regel beim Login, statt sie zu ignorieren.
- Nicht interpretierbare Werte fallen auf `0` zurück — im Zweifel die sichere Seite.

## Widerruf

Der Widerruf hängt sich an `destroyAllSessionsForUser(userUuid, exceptSessionId?)` in
`session.ts` — also genau dort, wo heute schon Geräte abgemeldet werden. Die
vorhandene Unterscheidung passt exakt:

- **mit** `exceptSessionId` (eigener Passwortwechsel): das aktuelle Gerät behält sein
  Vertrauen, alle anderen verlieren es
- **ohne** (alle Admin-Eingriffe): alle Geräte verlieren ihr Vertrauen

Damit sind sämtliche Admin-Pfade in `lib/actions/accounts.ts` — Passwort
zurücksetzen, 2FA zurücksetzen, Account deaktivieren, „Sessions beenden",
Account löschen — ohne eine einzige Änderung abgedeckt. Eine vergessene Aufrufstelle
kann es nicht geben.

Explizit aufgerufen wird `revokeTrustedDevices` nur dort, wo heute *keine* Sessions
beendet werden:

| Auslöser | Umfang |
|---|---|
| 2FA aktiviert oder neu eingerichtet (`confirmTwoFactorSetup`) | alle |
| 2FA deaktiviert (`disableOwnTwoFactor`) | alle |
| Regel auf „bei jeder Anmeldung" gestellt | alle |
| Klick auf „Entziehen" im Profil | das eine Gerät |

Abgelaufene Zeilen räumt `pruneExpiredTrustedDevices()` weg, aufgerufen aus dem
vorhandenen `pruneExpiredSessions()`.

**Abhängigkeitsrichtung:** `session.ts` → `trusted-devices.ts`, nie umgekehrt.
`trusted-devices.ts` importiert nichts aus `session.ts`; `rememberDevice` bekommt
IP und User-Agent als Parameter übergeben, statt `getRequestContext` selbst
aufzurufen. Sonst entstünde ein Importzyklus.

Nicht widerrufen wird beim Login per Recovery-Code (bewusste Entscheidung, siehe oben).

## Bedienung

### Beim Aktivieren — `/setup-2fa`

Unter dem Code-Feld eine Radio-Gruppe, die mit dem Formular abgeschickt wird:

```
Code aus der App
[ 1 2 3 4 5 6 ]

2FA-Abfrage
 (•) Bei jeder Anmeldung          ← Vorauswahl
 ( ) Vertrautes Gerät 7 Tage nicht fragen
 ( ) … 21 Tage
 ( ) … 30 Tage
        [ Aktivieren ]
```

Vorausgewählt ist „bei jeder Anmeldung": die sichere Variante soll die sein, die man
nicht anklicken muss. Die Gruppe entfällt, wenn `TRUSTED_DEVICE_MAX_DAYS = 0`.

### Später ändern — Profil, Karte „Zwei-Faktor"

Dieselbe Auswahl als eigener Abschnitt, darunter die Liste der vertrauten Geräte.
Umstellen auf „bei jeder Anmeldung" entzieht allen Geräten sofort das Vertrauen.

```
2FA-Abfrage          [ Bei jeder Anmeldung ▾ ]

Vertraute Geräte
Chrome · Windows   192.168.x.x   noch 12 Tage   [Entziehen]
Firefox · Android  85.x.x.x      noch 3 Tage    [Entziehen]
                                 [ Allen entziehen ]
```

Darstellung mit den vorhandenen `<SessionDevice>`, `formatIpAddress` und
`formatRelative` — die Tabelle spiegelt „Aktive Sitzungen".

### Beim Login — `/login/2fa`

```
[ 1 2 3 4 5 6 ]
[x] Diesem Gerät 30 Tage vertrauen
    Nur auf privaten Geräten aktivieren.
        [ Bestätigen ]
```

Der Haken erscheint nur bei `effectiveTrustDays > 0` und benennt die Dauer konkret.
Vorausgewählt, weil der Nutzer die Regel bereits bewusst gesetzt hat — abwählbar für
den fremden Rechner. Er erscheint auch im Recovery-Code-Modus.

## Audit

Neu in `AUDIT_ACTIONS` samt deutschem Label in `AUDIT_ACTION_LABELS`:

- `auth.trusted_device.added` — „Gerät als vertraut markiert", `metadata: { days }`
- `auth.trusted_device.revoked` — „Gerätevertrauen entzogen", `metadata: { count, reason }`
- `auth.2fa.trust_policy_changed` — „2FA-Abfrage geändert", `metadata: { from, to }`

Ein übersprungener 2FA-Schritt erzeugt **kein** eigenes Ereignis, sondern
`auth.login.success` mit `metadata.trustedDevice: true`. Sonst stünde für dieselbe
Anmeldung zweimal dasselbe im Log.

## Aufbau

Zwei Dateien, getrennt nach „rein rechnend" und „mit Datenbank" — genau wie der
Bestand es bei Passwörtern macht (`password-policy.ts` neben `password.ts`). Die
Formulare sind `"use client"` und dürfen nichts importieren, was `db` oder
`server-only` mitzieht.

`src/lib/auth/trust-policy.ts` — ohne Datenbank, auch im Client verwendbar:

- `TRUST_DAY_OPTIONS`, `type TrustDays`
- `parseTrustDays(value)` — akzeptiert nur `0 | 7 | 21 | 30`, sonst `0`
- `trustedDeviceMaxDays()` — liest und validiert die Umgebungsvariable
- `effectiveTrustDays(userTrustDays)` — deckelt auf das Systemmaximum
- `availableTrustOptions()` — Stufen unterhalb der Obergrenze
- `trustDaysLabel(days)`, `isTrustStillValid(expiresAt, now?)`

Die drei Funktionen, die `process.env` lesen, dürfen nur serverseitig aufgerufen
werden; die Formulare bekommen das Ergebnis als Prop.

`src/lib/auth/trusted-devices.ts` — `server-only`, Cookie und Datenbank:

- `TRUSTED_DEVICE_COOKIE_NAME`
- `isDeviceTrusted(userUuid, userTrustDays)` — liest Cookie, sucht Zeile, prüft Ablauf
- `clearTrustedDeviceCookie()`
- `clearTrustedDeviceCookie()`
- `rememberDevice(userUuid, days, { ipAddress, userAgent })` — Zeile anlegen und Cookie setzen
- `revokeTrustedDevices(userUuid, keepCurrent?)`
- `listTrustedDevices(userUuid)`
- `pruneExpiredTrustedDevices()`

`session.ts` bekommt zwei Zeilen: den Aufruf in `destroyAllSessionsForUser` und den
in `pruneExpiredSessions`. `lib/actions/auth.ts` ist mit gut 500 Zeilen lang genug —
dort kommen nur die Aufrufe hinzu, keine Logik.

Das UI der Geräteliste liegt in `src/components/trusted-devices-card.tsx`, damit
`profile/page.tsx` nicht weiter wächst.

## Tests

`src/lib/auth/trust-policy.test.ts` (vitest, wie `password-policy.test.ts`) für
die reine Logik ohne Datenbank:

- `parseTrustDays`: `"7"` → 7, `"21"` → 21, `"30"` → 30, `"0"` → 0, `"5"` → 0,
  `"abc"` → 0, `undefined` → 0, negative Werte → 0
- `effectiveTrustDays`: 30 bei Maximum 7 → 7; 0 bleibt 0; Maximum 0 → immer 0;
  Maximum größer als Wunsch → Wunsch unverändert
- `trustedDeviceMaxDays`: fehlende Variable → 30; `"0"` → 0; unsinniger Wert → 0
- Ablaufprüfung: abgelaufen → ungültig, eine Sekunde vor Ablauf → gültig,
  in der Zukunft → gültig

## Berührte Dateien

**Neu**

- `sql/011_trusted_devices.sql`
- `src/lib/auth/trust-policy.ts` (rein rechnend) und `src/lib/auth/trust-policy.test.ts`
- `src/lib/auth/trusted-devices.ts` (Cookie und Datenbank)
- `src/components/trusted-devices-card.tsx`

**Geändert**

- `src/lib/db/schema/auth.ts` — Tabelle, Spalte, Typen
- `src/lib/actions/auth.ts` — Login, 2FA-Bestätigung, Setup, Passwortwechsel,
  2FA-Deaktivierung, neue Aktionen für Regel und Widerruf
- `src/lib/auth/session.ts` — Widerruf in `destroyAllSessionsForUser`, Aufräumen in
  `pruneExpiredSessions`
- `src/lib/audit.ts` — drei neue Aktionen samt Label
- `src/lib/queries/accounts.ts` — `totpTrustDays` mitladen
- `src/app/(auth)/setup-2fa/setup-form.tsx` — Radio-Gruppe
- `src/app/(auth)/login/2fa/two-factor-form.tsx` — Haken
- `src/app/(auth)/login/2fa/page.tsx` — effektive Tage an das Formular reichen
- `src/app/(panel)/profile/page.tsx` — Karte einbinden
- `src/app/(panel)/profile/profile-two-factor-panel.tsx` — Regelauswahl
- `.env.example`, `README.md` — `TRUSTED_DEVICE_MAX_DAYS` dokumentieren

## Bewusst nicht enthalten

- **Keine Prüfung gegen IP oder User-Agent.** Beide ändern sich im Alltag
  (Mobilfunk, Browser-Update) und würden das Feature unbrauchbar machen, ohne einen
  Angreifer mit gestohlenem Cookie ernsthaft aufzuhalten.
- **Keine E-Mail bei neuem vertrauten Gerät.** Das Panel verschickt derzeit keine Mails.
- **Keine frei wählbare Dauer.** Drei Stufen decken den Bedarf und halten die
  Prüfung der Eingabe trivial.
- **Kein Umbenennen von Geräten.** User-Agent und IP genügen zur Wiedererkennung.

## Ausrollen

1. `sql/011_trusted_devices.sql` gegen die Datenbank fahren.
2. Optional `TRUSTED_DEVICE_MAX_DAYS` in der `.env` setzen (Standard 30, `0` = aus).
3. Build und Neustart des systemd-Dienstes.

Bestehende Accounts haben `totp_trust_days = 0` und merken keinen Unterschied,
bis sie die Regel selbst ändern.
