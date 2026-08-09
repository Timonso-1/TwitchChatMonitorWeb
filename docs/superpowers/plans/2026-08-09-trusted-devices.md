# Vertraute Geräte — Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Nutzer kann festlegen, dass an einem bestimmten Browser für 7, 21 oder 30 Tage kein zweiter Faktor abgefragt wird — die Anmeldung besteht dort nur aus Benutzername/E-Mail und Passwort.

**Architecture:** Ein zweites, langlebiges Cookie (`tp_trusted_device`) identifiziert den Browser; sein SHA-256-Hash liegt in der neuen Tabelle `admin_trusted_devices`, genau wie heute schon der Session-Token in `admin_sessions`. `loginAction` schlägt das Cookie nach und überspringt bei einem gültigen Treffer den Schritt `/login/2fa`. Die erlaubte Dauer steht als `admin_users.totp_trust_days` am Account, die Systemobergrenze in der Umgebungsvariablen `TRUSTED_DEVICE_MAX_DAYS`.

**Tech Stack:** Next.js 15 (App Router, Server Actions), Drizzle ORM auf MySQL, Zod, vitest, Tailwind v4, Radix-basierte UI-Bausteine unter `src/components/ui`.

**Spezifikation:** `docs/superpowers/specs/2026-08-09-trusted-devices-design.md`

## Global Constraints

- **Sprache:** Alle Bezeichner und Kommentare im Code auf Deutsch bzw. wie im Bestand üblich (englische Funktionsnamen, deutsche Kommentare und Oberflächentexte). Oberflächentexte immer auf Deutsch.
- **Umlaute in Kommentaren:** Neuere Dateien im Bestand (`viewer-flags.ts`, `risk.ts`, `password-policy.test.ts`) schreiben Kommentare ohne Umlaute (`ue`, `ae`, `oe`). Neue Codekommentare ebenso. Oberflächentexte behalten echte Umlaute.
- **Commit-Stil:** Ganze englische Sätze im Imperativ, keine `feat:`/`fix:`-Präfixe — siehe `git log` (z. B. „Cache the channel filter options").
- **Erlaubte Stufen:** ausschließlich `0`, `7`, `21`, `30`. `0` bedeutet „bei jeder Anmeldung fragen".
- **Cookiename:** `tp_trusted_device`. **Umgebungsvariable:** `TRUSTED_DEVICE_MAX_DAYS`, Standard `30`.
- **Sicherer Rückfall:** Jede nicht interpretierbare Eingabe und jeder unsinnige Wert der Umgebungsvariablen ergibt `0`.
- **Abhängigkeitsrichtung:** `session.ts` → `trusted-devices.ts`. `trusted-devices.ts` importiert **nichts** aus `session.ts`.
- **Kein gleitendes Verlängern:** `expires_at` eines Geräts wird nach dem Anlegen nie verändert.
- **Nach jedem Task:** `npm run typecheck` muss durchlaufen.

## Dateiübersicht

| Datei | Verantwortung |
|---|---|
| `sql/011_trusted_devices.sql` | Tabelle `admin_trusted_devices`, Spalte `admin_users.totp_trust_days` |
| `src/lib/auth/trust-policy.ts` | **neu, rein rechnend, ohne DB und ohne `server-only`** — Stufen, Prüfung der Eingabe, Systemobergrenze, Beschriftungen. Von Client-Komponenten importierbar (Vorbild: `password-policy.ts`) |
| `src/lib/auth/trust-policy.test.ts` | **neu** — vitest für ebendiese Logik |
| `src/lib/auth/trusted-devices.ts` | **neu, `server-only`** — Cookie, Datenbankzugriffe, Widerruf |
| `src/components/trusted-devices-card.tsx` | **neu** — Regelauswahl und Geräteliste im Profil |
| `src/lib/db/schema/auth.ts` | Tabelle und Spalte in Drizzle |
| `src/lib/auth/session.ts` | Widerruf und Aufräumen anhängen (zwei Zeilen) |
| `src/lib/audit.ts` | drei neue Aktionen samt Label |
| `src/lib/actions/auth.ts` | Anmeldung, 2FA-Bestätigung, Setup, Profil-Aktionen |
| `src/lib/queries/accounts.ts` | `totpTrustDays` mitladen |
| `src/app/(auth)/login/2fa/{page,two-factor-form}.tsx` | Haken „Diesem Gerät X Tage vertrauen" |
| `src/app/(auth)/setup-2fa/{page,setup-form}.tsx` | Auswahl der Regel beim Aktivieren |
| `src/app/(panel)/profile/page.tsx` | Karte einbinden |
| `.env.example`, `README.md` | Umgebungsvariable dokumentieren |

**Warum die Zweiteilung `trust-policy.ts` / `trusted-devices.ts`:** `setup-form.tsx` und `two-factor-form.tsx` sind `"use client"`. Sie brauchen die Stufen und Beschriftungen, dürfen aber nichts importieren, was `db` oder `server-only` mitzieht. Der Bestand macht das bei Passwörtern genauso: `password-policy.ts` (rein, auch im Client) neben `password.ts` (Argon2, nur Server).

**Achtung:** `trustedDeviceMaxDays()` und `availableTrustOptions()` lesen `process.env` und dürfen deshalb **nur serverseitig** aufgerufen werden. Die Formulare bekommen das Ergebnis als Prop. Ein entsprechender Kommentar steht in der Datei.

---

### Task 1: Datenmodell und Umgebungsvariable

**Files:**
- Create: `sql/011_trusted_devices.sql`
- Modify: `src/lib/db/schema/auth.ts` (Spalte in `adminUsers` ab Zeile 33, neue Tabelle nach `adminSessions` ab Zeile 130, Typexporte am Dateiende)
- Modify: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: nichts
- Produces: `adminTrustedDevices` (Drizzle-Tabelle mit den Spalten `id`, `userUuid`, `tokenHash`, `userAgent`, `ipAddress`, `createdAt`, `lastUsedAt`, `expiresAt`), `adminUsers.totpTrustDays` (`int`, notNull, default 0), Typen `TrustedDevice` und `NewTrustedDevice`

- [ ] **Schritt 1: Migration schreiben**

Neue Datei `sql/011_trusted_devices.sql`:

```sql
-- =====================================================================
-- TwitchPanel - Vertraute Geraete
--
-- Erlaubt es, den zweiten Faktor an einem bestimmten Browser fuer 7, 21
-- oder 30 Tage zu ueberspringen. Die Regel haengt am Account
-- (`admin_users.totp_trust_days`), das Vertrauen am einzelnen Geraet.
--
-- Hinweis: Das ALTER TABLE ist nicht wiederholbar - MySQL kennt kein
-- "ADD COLUMN IF NOT EXISTS". Beim zweiten Lauf bricht es mit
-- "Duplicate column name" ab, das ist unschaedlich.
-- =====================================================================

SET NAMES utf8mb4;

ALTER TABLE `admin_users`
  ADD COLUMN `totp_trust_days` INT NOT NULL DEFAULT 0 AFTER `totp_confirmed_at`;

CREATE TABLE IF NOT EXISTS `admin_trusted_devices` (
  `id`           BIGINT       NOT NULL AUTO_INCREMENT,
  `user_uuid`    CHAR(36)     NOT NULL,
  -- SHA-256 des Cookie-Tokens. Der Klartext liegt ausschliesslich im Cookie.
  `token_hash`   CHAR(64)     NOT NULL,
  `user_agent`   VARCHAR(255) NULL DEFAULT NULL,
  `ip_address`   VARCHAR(45)  NULL DEFAULT NULL,
  `created_at`   DATETIME     NOT NULL,
  -- Reine Anzeige. Verlaengert die Gueltigkeit bewusst nicht.
  `last_used_at` DATETIME     NOT NULL,
  `expires_at`   DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trusted_devices_token` (`token_hash`),
  KEY `idx_trusted_devices_user` (`user_uuid`),
  KEY `idx_trusted_devices_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- [ ] **Schritt 2: Spalte in `adminUsers` ergänzen**

In `src/lib/db/schema/auth.ts` direkt hinter `totpConfirmedAt` (Zeile 33) einfügen:

```ts
    /** 0 = bei jeder Anmeldung nach 2FA fragen, sonst 7, 21 oder 30 Tage. */
    totpTrustDays: int("totp_trust_days").notNull().default(0),
```

- [ ] **Schritt 3: Tabelle in Drizzle ergänzen**

In derselben Datei nach `adminSessions` (also nach Zeile 130) einfügen:

```ts
/**
 * Browser, an denen der zweite Faktor fuer eine begrenzte Zeit entfaellt.
 *
 * Aufgebaut wie `admin_sessions`: In der Datenbank steht nur der SHA-256-Hash
 * des Tokens, der Klartext liegt im Cookie `tp_trusted_device`. Massgeblich ist
 * allein `expires_at` - anders als bei der Session wird es nie verlaengert,
 * sonst waeren "30 Tage" bei taeglicher Nutzung unbegrenzt.
 */
export const adminTrustedDevices = mysqlTable(
  "admin_trusted_devices",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userAgent: varchar("user_agent", { length: 255 }),
    ipAddress: varchar("ip_address", { length: 45 }),
    createdAt: datetime("created_at").notNull(),
    /** Reine Anzeige - verlaengert die Gueltigkeit nicht. */
    lastUsedAt: datetime("last_used_at").notNull(),
    expiresAt: datetime("expires_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex("uq_trusted_devices_token").on(table.tokenHash),
    index("idx_trusted_devices_user").on(table.userUuid),
    index("idx_trusted_devices_expires").on(table.expiresAt),
  ],
);
```

- [ ] **Schritt 4: Typexporte ergänzen**

Am Dateiende hinter `export type AlertDelivery = ...` einfügen:

```ts
export type TrustedDevice = typeof adminTrustedDevices.$inferSelect;
export type NewTrustedDevice = typeof adminTrustedDevices.$inferInsert;
```

- [ ] **Schritt 5: Umgebungsvariable dokumentieren**

In `.env.example` bei den übrigen Auth-Variablen (in der Nähe von `ENFORCE_2FA`) einfügen:

```dotenv
# Obergrenze fuer "vertrautes Geraet": Wie viele Tage darf ein Browser den
# zweiten Faktor hoechstens ueberspringen? 0 schaltet die Funktion ab.
TRUSTED_DEVICE_MAX_DAYS=30
```

In `README.md` direkt hinter Zeile 403 (`- \`ENFORCE_2FA=true\` (Standard) zwingt jeden Account …`) einfügen:

```markdown
- `TRUSTED_DEVICE_MAX_DAYS=30` (Standard) begrenzt, wie lange ein vertrauter Browser die 2FA-Abfrage überspringen darf; `0` schaltet die Funktion ab.
```

- [ ] **Schritt 6: Typprüfung**

Ausführen: `npm run typecheck`
Erwartet: keine Ausgabe, Exitcode 0.

- [ ] **Schritt 7: Committen**

```bash
git add sql/011_trusted_devices.sql src/lib/db/schema/auth.ts .env.example README.md
git commit -m "Add the trusted-devices table and the per-account trust policy column"
```

---

### Task 2: Regelwerk und Tests (reine Logik)

Alles, was ohne Datenbank auskommt — und damit alles, was sich sinnvoll testen lässt.

**Files:**
- Create: `src/lib/auth/trust-policy.ts`
- Test: `src/lib/auth/trust-policy.test.ts`

**Interfaces:**
- Consumes: nichts
- Produces:
  - `TRUST_DAY_OPTIONS: readonly [0, 7, 21, 30]`
  - `type TrustDays = 0 | 7 | 21 | 30`
  - `parseTrustDays(value: unknown): TrustDays`
  - `trustedDeviceMaxDays(): number` — nur serverseitig aufrufen
  - `effectiveTrustDays(userTrustDays: number): number` — nur serverseitig aufrufen
  - `availableTrustOptions(): TrustDays[]` — nur serverseitig aufrufen
  - `trustDaysLabel(days: number): string`
  - `isTrustStillValid(expiresAt: Date, now?: Date): boolean`

- [ ] **Schritt 1: Den fehlschlagenden Test schreiben**

Neue Datei `src/lib/auth/trust-policy.test.ts`:

```ts
import { afterEach, describe, expect, it } from "vitest";
import {
  TRUST_DAY_OPTIONS,
  availableTrustOptions,
  effectiveTrustDays,
  isTrustStillValid,
  parseTrustDays,
  trustDaysLabel,
  trustedDeviceMaxDays,
} from "./trust-policy";

const ORIGINAL_MAX = process.env.TRUSTED_DEVICE_MAX_DAYS;

function setMax(value: string | undefined): void {
  if (value === undefined) delete process.env.TRUSTED_DEVICE_MAX_DAYS;
  else process.env.TRUSTED_DEVICE_MAX_DAYS = value;
}

afterEach(() => setMax(ORIGINAL_MAX));

describe("parseTrustDays", () => {
  it("nimmt die vier erlaubten Stufen an", () => {
    expect(parseTrustDays("0")).toBe(0);
    expect(parseTrustDays("7")).toBe(7);
    expect(parseTrustDays("21")).toBe(21);
    expect(parseTrustDays("30")).toBe(30);
  });

  it("nimmt auch Zahlen an, nicht nur Formularstrings", () => {
    expect(parseTrustDays(21)).toBe(21);
  });

  it("faellt bei jeder anderen Eingabe auf 0 zurueck", () => {
    // Im Zweifel wird gefragt - das ist die sichere Seite.
    for (const value of ["5", "31", "-7", "abc", "", " ", undefined, null, true, {}, []]) {
      expect(parseTrustDays(value), String(value)).toBe(0);
    }
  });
});

describe("trustedDeviceMaxDays", () => {
  it("erlaubt ohne Angabe 30 Tage", () => {
    setMax(undefined);
    expect(trustedDeviceMaxDays()).toBe(30);
  });

  it("nimmt einen gesetzten Wert an", () => {
    setMax("7");
    expect(trustedDeviceMaxDays()).toBe(7);
  });

  it("schaltet bei 0 ab", () => {
    setMax("0");
    expect(trustedDeviceMaxDays()).toBe(0);
  });

  it("schaltet bei unsinnigen Werten ab statt sie zu raten", () => {
    for (const value of ["abc", "-1", "7.5", ""]) {
      setMax(value);
      expect(trustedDeviceMaxDays(), value).toBe(0);
    }
  });
});

describe("effectiveTrustDays", () => {
  it("laesst einen Wunsch unterhalb der Obergrenze unveraendert", () => {
    setMax("30");
    expect(effectiveTrustDays(21)).toBe(21);
  });

  it("deckelt auf die Obergrenze, statt den Wunsch zu verwerfen", () => {
    setMax("7");
    expect(effectiveTrustDays(30)).toBe(7);
  });

  it("bleibt bei 0, wenn der Nutzer immer gefragt werden will", () => {
    setMax("30");
    expect(effectiveTrustDays(0)).toBe(0);
  });

  it("ergibt 0, sobald die Funktion systemweit abgeschaltet ist", () => {
    setMax("0");
    expect(effectiveTrustDays(30)).toBe(0);
  });

  it("ergibt 0 bei einem unsinnigen gespeicherten Wert", () => {
    setMax("30");
    expect(effectiveTrustDays(-5)).toBe(0);
  });
});

describe("availableTrustOptions", () => {
  it("bietet bei voller Obergrenze alle Stufen an", () => {
    setMax("30");
    expect(availableTrustOptions()).toEqual([...TRUST_DAY_OPTIONS]);
  });

  it("laesst zu lange Stufen weg", () => {
    setMax("7");
    expect(availableTrustOptions()).toEqual([0, 7]);
  });

  it("laesst abgeschaltet nur die Nachfrage uebrig", () => {
    setMax("0");
    expect(availableTrustOptions()).toEqual([0]);
  });
});

describe("trustDaysLabel", () => {
  it("benennt die Nachfrage im Klartext", () => {
    expect(trustDaysLabel(0)).toBe("Bei jeder Anmeldung");
  });

  it("benennt eine Dauer in Tagen", () => {
    expect(trustDaysLabel(7)).toBe("7 Tage");
    expect(trustDaysLabel(30)).toBe("30 Tage");
  });
});

describe("isTrustStillValid", () => {
  const now = new Date("2026-08-09T12:00:00Z");

  it("gilt, solange der Zeitpunkt in der Zukunft liegt", () => {
    expect(isTrustStillValid(new Date("2026-09-01T12:00:00Z"), now)).toBe(true);
  });

  it("gilt noch eine Sekunde vor Ablauf", () => {
    expect(isTrustStillValid(new Date("2026-08-09T12:00:01Z"), now)).toBe(true);
  });

  it("gilt im Moment des Ablaufs nicht mehr", () => {
    expect(isTrustStillValid(now, now)).toBe(false);
  });

  it("gilt danach nicht mehr", () => {
    expect(isTrustStillValid(new Date("2026-08-09T11:59:59Z"), now)).toBe(false);
  });
});
```

- [ ] **Schritt 2: Test laufen lassen und Fehlschlag bestätigen**

Ausführen: `npx vitest run src/lib/auth/trust-policy.test.ts`
Erwartet: FAIL — `Failed to resolve import "./trust-policy"`.

- [ ] **Schritt 3: Die Umsetzung schreiben**

Neue Datei `src/lib/auth/trust-policy.ts`:

```ts
/**
 * Regeln fuer "vertraute Geraete" - bewusst ohne Datenbank und ohne
 * `server-only`, damit die Formulare im Client dieselben Stufen und
 * Beschriftungen verwenden koennen wie der Server. Vorbild ist die
 * Aufteilung `password-policy.ts` (rein) neben `password.ts` (Server).
 *
 * Ausnahme: `trustedDeviceMaxDays`, `effectiveTrustDays` und
 * `availableTrustOptions` lesen `process.env` und duerfen deshalb nur
 * serverseitig aufgerufen werden. Die Formulare bekommen das Ergebnis
 * als Prop uebergeben.
 */

/** Waehlbare Stufen. 0 bedeutet: bei jeder Anmeldung nach 2FA fragen. */
export const TRUST_DAY_OPTIONS = [0, 7, 21, 30] as const;

export type TrustDays = (typeof TRUST_DAY_OPTIONS)[number];

const DEFAULT_MAX_DAYS = 30;

/**
 * Liest eine Stufe aus einer Formulareingabe.
 * Alles, was nicht exakt einer erlaubten Stufe entspricht, ergibt 0 -
 * im Zweifel wird gefragt.
 */
export function parseTrustDays(value: unknown): TrustDays {
  if (typeof value !== "string" && typeof value !== "number") return 0;

  const parsed = Number(value);
  return (TRUST_DAY_OPTIONS as readonly number[]).includes(parsed) ? (parsed as TrustDays) : 0;
}

/**
 * Systemweite Obergrenze aus `TRUSTED_DEVICE_MAX_DAYS`.
 * Fehlt sie, gelten 30 Tage. Ein unsinniger Wert schaltet die Funktion ab,
 * statt ihn zu raten.
 */
export function trustedDeviceMaxDays(): number {
  const raw = process.env.TRUSTED_DEVICE_MAX_DAYS;
  if (raw === undefined) return DEFAULT_MAX_DAYS;

  const parsed = Number(raw);
  if (raw.trim() === "" || !Number.isInteger(parsed) || parsed < 0) return 0;

  return parsed;
}

/** Was von der Wunschdauer eines Accounts tatsaechlich uebrig bleibt. */
export function effectiveTrustDays(userTrustDays: number): number {
  const max = trustedDeviceMaxDays();
  if (max <= 0 || !Number.isInteger(userTrustDays) || userTrustDays <= 0) return 0;

  return Math.min(userTrustDays, max);
}

/** Stufen, die unter der aktuellen Obergrenze angeboten werden duerfen. */
export function availableTrustOptions(): TrustDays[] {
  const max = trustedDeviceMaxDays();
  return TRUST_DAY_OPTIONS.filter((days) => days === 0 || days <= max);
}

export function trustDaysLabel(days: number): string {
  return days <= 0 ? "Bei jeder Anmeldung" : `${days} Tage`;
}

/** Ein Geraet gilt bis zur Sekunde vor `expiresAt`. */
export function isTrustStillValid(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() > now.getTime();
}
```

- [ ] **Schritt 4: Test laufen lassen und Erfolg bestätigen**

Ausführen: `npx vitest run src/lib/auth/trust-policy.test.ts`
Erwartet: PASS, alle Testfälle grün.

- [ ] **Schritt 5: Gesamte Testsuite und Typprüfung**

Ausführen: `npm run test && npm run typecheck`
Erwartet: alle Dateien grün, Typprüfung ohne Ausgabe.

- [ ] **Schritt 6: Committen**

```bash
git add src/lib/auth/trust-policy.ts src/lib/auth/trust-policy.test.ts
git commit -m "Add the rules that decide how long a device may skip the second factor"
```

---

### Task 3: Cookie, Datenbankzugriffe und Widerruf

**Files:**
- Create: `src/lib/auth/trusted-devices.ts`
- Modify: `src/lib/auth/session.ts` (`destroyAllSessionsForUser` ab Zeile 146, `pruneExpiredSessions` ab Zeile 162)

**Interfaces:**
- Consumes: `adminTrustedDevices` aus Task 1; `effectiveTrustDays`, `isTrustStillValid` aus Task 2; `randomToken`, `sha256` aus `./crypto`
- Produces:
  - `TRUSTED_DEVICE_COOKIE_NAME: string`
  - `interface TrustedDeviceContext { ipAddress: string | null; userAgent: string | null }`
  - `interface TrustedDeviceItem { id: number; ipAddress: string | null; userAgent: string | null; createdAt: Date; lastUsedAt: Date; expiresAt: Date; isCurrent: boolean }`
  - `isDeviceTrusted(userUuid: string, userTrustDays: number): Promise<boolean>`
  - `rememberDevice(userUuid: string, userTrustDays: number, context: TrustedDeviceContext): Promise<void>`
  - `revokeTrustedDevices(userUuid: string, keepCurrent?: boolean): Promise<void>`
  - `revokeTrustedDevice(userUuid: string, id: number): Promise<void>`
  - `listTrustedDevices(userUuid: string): Promise<TrustedDeviceItem[]>`
  - `pruneExpiredTrustedDevices(): Promise<void>`

- [ ] **Schritt 1: Das Modul schreiben**

Neue Datei `src/lib/auth/trusted-devices.ts`:

```ts
import "server-only";
import { and, desc, eq, gt, lt, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { adminTrustedDevices } from "@/lib/db/schema";
import { randomToken, sha256 } from "./crypto";
import { effectiveTrustDays } from "./trust-policy";

/**
 * Vertraute Geraete: Ein Browser darf den zweiten Faktor fuer eine begrenzte
 * Zeit ueberspringen. Aufgebaut wie die Sessions - der Klartext-Token liegt
 * nur im Cookie, in der Datenbank steht sein SHA-256-Hash.
 *
 * Dieses Modul importiert bewusst nichts aus `session.ts`: die Abhaengigkeit
 * laeuft in die andere Richtung, damit `destroyAllSessionsForUser` den
 * Widerruf mit erledigen kann. IP und User-Agent kommen deshalb als
 * Parameter herein statt aus `getRequestContext`.
 */

export const TRUSTED_DEVICE_COOKIE_NAME = "tp_trusted_device";

const SECONDS_PER_DAY = 24 * 60 * 60;

export interface TrustedDeviceContext {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface TrustedDeviceItem {
  id: number;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  /** true fuer den Browser, in dem die Liste gerade angezeigt wird. */
  isCurrent: boolean;
}

/** Hash des Trust-Cookies dieses Browsers, falls eines gesetzt ist. */
async function currentTokenHash(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
  return token ? sha256(token) : null;
}

export async function clearTrustedDeviceCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(TRUSTED_DEVICE_COOKIE_NAME);
}

/**
 * Darf dieser Browser den zweiten Faktor ueberspringen?
 *
 * Ein Treffer aktualisiert `last_used_at` fuer die Anzeige im Profil,
 * verlaengert aber bewusst nicht `expires_at`.
 */
export async function isDeviceTrusted(userUuid: string, userTrustDays: number): Promise<boolean> {
  // Steht die Regel auf "immer fragen" oder ist die Funktion systemweit aus,
  // wird ein noch vorhandenes Cookie schlicht ignoriert.
  if (effectiveTrustDays(userTrustDays) <= 0) return false;

  const tokenHash = await currentTokenHash();
  if (!tokenHash) return false;

  const now = new Date();

  const [row] = await db
    .select({ id: adminTrustedDevices.id })
    .from(adminTrustedDevices)
    .where(
      and(
        eq(adminTrustedDevices.tokenHash, tokenHash),
        // Die Bindung an den Account verhindert, dass ein Cookie fuer einen
        // anderen Nutzer gilt.
        eq(adminTrustedDevices.userUuid, userUuid),
        gt(adminTrustedDevices.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row) return false;

  await db
    .update(adminTrustedDevices)
    .set({ lastUsedAt: now })
    .where(eq(adminTrustedDevices.id, row.id));

  return true;
}

/** Merkt sich den aktuellen Browser und setzt das Cookie. */
export async function rememberDevice(
  userUuid: string,
  userTrustDays: number,
  context: TrustedDeviceContext,
): Promise<void> {
  const days = effectiveTrustDays(userTrustDays);
  if (days <= 0) return;

  const token = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * SECONDS_PER_DAY * 1000);

  await db.insert(adminTrustedDevices).values({
    userUuid,
    tokenHash: sha256(token),
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    createdAt: now,
    lastUsedAt: now,
    expiresAt,
  });

  const cookieStore = await cookies();
  cookieStore.set(TRUSTED_DEVICE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * SECONDS_PER_DAY,
  });
}

/**
 * Entzieht das Vertrauen. `keepCurrent` verschont den Browser, aus dem der
 * Aufruf kommt - passend zum eigenen Passwortwechsel, der die eigene Sitzung
 * ebenfalls bestehen laesst.
 *
 * Das Cookie wird hier nie geloescht: Bei einem Eingriff durch einen
 * Administrator gehoert das Cookie im Request einem anderen Menschen. Ein
 * verwaistes Cookie ist harmlos, weil die Zeile in der Datenbank fehlt.
 */
export async function revokeTrustedDevices(userUuid: string, keepCurrent = false): Promise<void> {
  const tokenHash = keepCurrent ? await currentTokenHash() : null;

  await db
    .delete(adminTrustedDevices)
    .where(
      tokenHash
        ? and(
            eq(adminTrustedDevices.userUuid, userUuid),
            ne(adminTrustedDevices.tokenHash, tokenHash),
          )
        : eq(adminTrustedDevices.userUuid, userUuid),
    );
}

/** Entzieht einem einzelnen Geraet das Vertrauen (Liste im Profil). */
export async function revokeTrustedDevice(userUuid: string, id: number): Promise<void> {
  await db
    .delete(adminTrustedDevices)
    .where(and(eq(adminTrustedDevices.id, id), eq(adminTrustedDevices.userUuid, userUuid)));
}

/** Gueltige Geraete eines Accounts, das aktuelle zuerst erkennbar markiert. */
export async function listTrustedDevices(userUuid: string): Promise<TrustedDeviceItem[]> {
  const tokenHash = await currentTokenHash();

  const rows = await db
    .select({
      id: adminTrustedDevices.id,
      tokenHash: adminTrustedDevices.tokenHash,
      ipAddress: adminTrustedDevices.ipAddress,
      userAgent: adminTrustedDevices.userAgent,
      createdAt: adminTrustedDevices.createdAt,
      lastUsedAt: adminTrustedDevices.lastUsedAt,
      expiresAt: adminTrustedDevices.expiresAt,
    })
    .from(adminTrustedDevices)
    .where(and(eq(adminTrustedDevices.userUuid, userUuid), gt(adminTrustedDevices.expiresAt, new Date())))
    .orderBy(desc(adminTrustedDevices.lastUsedAt));

  return rows.map(({ tokenHash: rowHash, ...row }) => ({
    ...row,
    isCurrent: rowHash === tokenHash,
  }));
}

/** Entfernt abgelaufene Geraete. Wird beim Login opportunistisch aufgerufen. */
export async function pruneExpiredTrustedDevices(): Promise<void> {
  await db.delete(adminTrustedDevices).where(lt(adminTrustedDevices.expiresAt, new Date()));
}
```

- [ ] **Schritt 2: Widerruf und Aufräumen in `session.ts` anhängen**

In `src/lib/auth/session.ts` den Import ergänzen (nach dem Import von `./crypto`, Zeile 7):

```ts
import { pruneExpiredTrustedDevices, revokeTrustedDevices } from "./trusted-devices";
```

`destroyAllSessionsForUser` (ab Zeile 146) vollständig ersetzen durch:

```ts
/**
 * Beendet alle Sessions eines Accounts, optional mit Ausnahme einer Session.
 *
 * Zieht die vertrauten Geraete mit: Wer hier alle Geraete abmeldet, will nicht,
 * dass eines davon beim naechsten Mal ohne zweiten Faktor wieder hereinkommt.
 * Die Ausnahme gilt fuer beides - beim eigenen Passwortwechsel bleiben die
 * aktuelle Sitzung und das aktuelle Geraet bestehen.
 */
export async function destroyAllSessionsForUser(userUuid: string, exceptSessionId?: string): Promise<void> {
  await revokeTrustedDevices(userUuid, Boolean(exceptSessionId));

  if (exceptSessionId) {
    await db
      .delete(adminSessions)
      .where(and(eq(adminSessions.userUuid, userUuid), ne(adminSessions.id, exceptSessionId)));
    return;
  }

  await db.delete(adminSessions).where(eq(adminSessions.userUuid, userUuid));
}
```

`pruneExpiredSessions` (ab Zeile 162) ersetzen durch:

```ts
/** Entfernt abgelaufene Sessions und Geraete. Wird beim Login opportunistisch aufgerufen. */
export async function pruneExpiredSessions(): Promise<void> {
  await db.delete(adminSessions).where(lt(adminSessions.expiresAt, new Date()));
  await pruneExpiredTrustedDevices();
}
```

- [ ] **Schritt 3: Prüfen, dass alle Admin-Pfade abgedeckt sind**

Ausführen: `npx rg -n "destroyAllSessionsForUser" src/`
Erwartet: Treffer in `src/lib/auth/session.ts` (Definition), `src/lib/actions/auth.ts` (Passwortwechsel, mit Ausnahme) sowie in `src/lib/actions/accounts.ts` an vier Stellen (Account deaktiviert, Passwort zurückgesetzt, 2FA zurückgesetzt, Sessions beendet) — jeweils **ohne** zweites Argument.

Damit ist jeder Admin-Eingriff abgedeckt, ohne `accounts.ts` anzufassen. Falls dort eine Stelle *mit* zweitem Argument auftaucht, ist das ein Fund: melden statt selbst umbauen.

- [ ] **Schritt 4: Typprüfung und Testsuite**

Ausführen: `npm run typecheck && npm run test`
Erwartet: beides ohne Fehler. Achte besonders auf eine Meldung über einen Importzyklus — es darf keine geben.

- [ ] **Schritt 5: Committen**

```bash
git add src/lib/auth/trusted-devices.ts src/lib/auth/session.ts
git commit -m "Remember and revoke trusted devices alongside sessions"
```

---

### Task 4: Anmeldung überspringt den zweiten Faktor

Ab hier ist das Feature erstmals wirksam — noch ohne Möglichkeit, ein Gerät zu merken. Das kommt in Task 5; getestet wird dieser Task über einen von Hand gesetzten Datenbankeintrag.

**Files:**
- Modify: `src/lib/audit.ts` (`AUDIT_ACTIONS` ab Zeile 6, `AUDIT_ACTION_LABELS` ab Zeile 69)
- Modify: `src/lib/actions/auth.ts` (`loginAction`, Zeilen 144–174)

**Interfaces:**
- Consumes: `isDeviceTrusted` aus Task 3
- Produces: `AUDIT_ACTIONS.TRUSTED_DEVICE_ADDED`, `AUDIT_ACTIONS.TRUSTED_DEVICE_REVOKED`, `AUDIT_ACTIONS.TRUST_POLICY_CHANGED`

- [ ] **Schritt 1: Audit-Aktionen ergänzen**

In `src/lib/audit.ts` in `AUDIT_ACTIONS` hinter `PASSWORD_RESET` (Zeile 19) einfügen:

```ts
  TRUSTED_DEVICE_ADDED: "auth.trusted_device.added",
  TRUSTED_DEVICE_REVOKED: "auth.trusted_device.revoked",
  TRUST_POLICY_CHANGED: "auth.2fa.trust_policy_changed",
```

In `AUDIT_ACTION_LABELS` hinter der Zeile für `PASSWORD_RESET` (Zeile 77) einfügen:

```ts
  [AUDIT_ACTIONS.TRUSTED_DEVICE_ADDED]: "Geraet als vertraut markiert",
  [AUDIT_ACTIONS.TRUSTED_DEVICE_REVOKED]: "Geraetevertrauen entzogen",
  [AUDIT_ACTIONS.TRUST_POLICY_CHANGED]: "2FA-Abfrage geaendert",
```

Hinweis: Diese Beschriftungen erscheinen in der Oberfläche. Sieh in `audit.ts` nach, ob die vorhandenen Labels echte Umlaute verwenden (z. B. „Passwort geändert") — falls ja, hier ebenfalls „Gerät als vertraut markiert", „Gerätevertrauen entzogen", „2FA-Abfrage geändert" schreiben.

- [ ] **Schritt 2: Import in `auth.ts` ergänzen**

In `src/lib/actions/auth.ts` hinter dem Importblock aus `@/lib/auth/session` (endet Zeile 29) einfügen:

```ts
import { clearTrustedDeviceCookie, isDeviceTrusted } from "@/lib/auth/trusted-devices";
```

- [ ] **Schritt 3: `loginAction` umbauen**

In `src/lib/actions/auth.ts` den Block von `await pruneExpiredSessions();` (Zeile 144) bis einschliesslich `metadata: { twoFactor: false },` und der schliessenden `});` (Zeile 163) ersetzen durch:

```ts
  await pruneExpiredSessions();

  // Vertrautes Geraet: Der zweite Faktor entfaellt fuer die gewaehlte Dauer.
  const trusted = user.totpEnabled && (await isDeviceTrusted(user.uuid, user.totpTrustDays));

  await createSession(user.uuid, !user.totpEnabled || trusted);

  if (user.totpEnabled && !trusted) {
    // Ein abgelaufenes oder fremdes Cookie hat hier nichts mehr verloren.
    await clearTrustedDeviceCookie();
    redirect("/login/2fa");
  }

  await db
    .update(adminUsers)
    .set({ lastLoginAt: now })
    .where(eq(adminUsers.uuid, user.uuid));

  await writeAudit({
    action: AUDIT_ACTIONS.LOGIN_SUCCESS,
    actorUuid: user.uuid,
    actorName: user.username,
    // Ein uebersprungener Schritt bekommt kein eigenes Ereignis - sonst
    // stuende dieselbe Anmeldung zweimal im Protokoll.
    metadata: trusted ? { twoFactor: true, trustedDevice: true } : { twoFactor: false },
  });
```

Der Rest von `loginAction` (`mustChangePassword`, `isTwoFactorEnforced`, `redirect("/dashboard")`) bleibt unverändert.

Wichtig: `redirect()` wirft intern eine Ausnahme. Der Aufruf darf nicht in ein `try` wandern.

- [ ] **Schritt 4: Typprüfung**

Ausführen: `npm run typecheck`
Erwartet: keine Ausgabe. Schlägt es mit `Property 'totpTrustDays' does not exist` fehl, wurde Task 1 Schritt 2 nicht ausgeführt.

- [ ] **Schritt 5: Von Hand prüfen**

`npm run dev`, dann in der Datenbank für den eigenen Account die Regel setzen und ein Gerät eintragen:

```sql
UPDATE admin_users SET totp_trust_days = 30 WHERE username = 'DEIN_NAME';
```

Der Trust-Cookie existiert noch nicht — erwartetes Verhalten also: Anmeldung fragt weiterhin nach 2FA. Damit ist geprüft, dass der Umbau nichts kaputt gemacht hat. Der Positivfall wird in Task 5 geprüft, sobald der Haken das Cookie setzt.

Prüfe zusätzlich: Anmeldung eines Accounts **ohne** 2FA funktioniert unverändert.

- [ ] **Schritt 6: Committen**

```bash
git add src/lib/audit.ts src/lib/actions/auth.ts
git commit -m "Let a trusted device sign in without the second factor"
```

---

### Task 5: Vertrauen beim Login vergeben

**Files:**
- Modify: `src/lib/actions/auth.ts` (`twoFactorSchema` Zeilen 176–179, `verifyTwoFactorAction` Zeilen 182–261)
- Modify: `src/app/(auth)/login/2fa/page.tsx`
- Modify: `src/app/(auth)/login/2fa/two-factor-form.tsx`

**Interfaces:**
- Consumes: `rememberDevice`, `TrustedDeviceContext` aus Task 3; `effectiveTrustDays`, `trustDaysLabel` aus Task 2; `getRequestContext` aus `@/lib/auth/session`; `AUDIT_ACTIONS.TRUSTED_DEVICE_ADDED` aus Task 4
- Produces: `TwoFactorForm` nimmt neu die Prop `trustDays: number` (0 = kein Haken anzeigen)

- [ ] **Schritt 1: Importe in `auth.ts` ergänzen**

In `src/lib/actions/auth.ts`: `getRequestContext` in den bestehenden Importblock aus `@/lib/auth/session` aufnehmen (alphabetisch zwischen `destroyCurrentSession` und `getSession`), und die beiden anderen Importe ergänzen:

```ts
import { effectiveTrustDays } from "@/lib/auth/trust-policy";
import { isDeviceTrusted, rememberDevice } from "@/lib/auth/trusted-devices";
```

(Die Zeile mit `isDeviceTrusted` aus Task 4 wird dabei erweitert, nicht verdoppelt.)

- [ ] **Schritt 2: Eingabeprüfung um den Haken erweitern**

`twoFactorSchema` (Zeile 176) ersetzen durch:

```ts
const twoFactorSchema = z.object({
  code: z.string().trim().min(1, "Code erforderlich.").max(32),
  mode: z.enum(["totp", "recovery"]).default("totp"),
  // Das Formular schickt "1" oder "0" aus einem versteckten Feld.
  trustDevice: z.literal(["0", "1"]).default("0"),
});
```

Falls die installierte Zod-Fassung `z.literal` mit einem Array nicht kennt (Fehler bei `npm run typecheck`), stattdessen:

```ts
  trustDevice: z.enum(["0", "1"]).default("0"),
```

Und im `safeParse`-Aufruf (Zeile 190) das Feld ergänzen:

```ts
  const parsed = twoFactorSchema.safeParse({
    code: formData.get("code"),
    mode: formData.get("mode") ?? "totp",
    trustDevice: formData.get("trustDevice") ?? "0",
  });
```

- [ ] **Schritt 3: `totpTrustDays` mitladen**

In `verifyTwoFactorAction` die Auswahl (Zeile 197 ff.) um eine Spalte ergänzen:

```ts
  const [user] = await db
    .select({
      uuid: adminUsers.uuid,
      username: adminUsers.username,
      totpSecret: adminUsers.totpSecret,
      totpEnabled: adminUsers.totpEnabled,
      totpTrustDays: adminUsers.totpTrustDays,
      mustChangePassword: adminUsers.mustChangePassword,
    })
    .from(adminUsers)
    .where(eq(adminUsers.uuid, session.userUuid))
    .limit(1);
```

- [ ] **Schritt 4: Nach erfolgreicher Prüfung das Gerät merken**

In `verifyTwoFactorAction` direkt hinter dem Block

```ts
  await writeAudit({
    action: usedRecovery ? AUDIT_ACTIONS.TWO_FACTOR_RECOVERY_USED : AUDIT_ACTIONS.TWO_FACTOR_SUCCESS,
    actorUuid: user.uuid,
    actorName: user.username,
  });
```

und **vor** dem folgenden `await writeAudit({ action: AUDIT_ACTIONS.LOGIN_SUCCESS, ... })` einfügen:

```ts
  // Der Recovery-Code gilt als vollwertiger zweiter Faktor und darf das
  // Geraet ebenfalls merken.
  const trustDays = effectiveTrustDays(user.totpTrustDays);

  if (parsed.data.trustDevice === "1" && trustDays > 0) {
    await rememberDevice(user.uuid, trustDays, await getRequestContext());

    await writeAudit({
      action: AUDIT_ACTIONS.TRUSTED_DEVICE_ADDED,
      actorUuid: user.uuid,
      actorName: user.username,
      metadata: { days: trustDays },
    });
  }
```

- [ ] **Schritt 5: Die Dauer an das Formular reichen**

In `src/app/(auth)/login/2fa/page.tsx` den Import ergänzen:

```ts
import { effectiveTrustDays } from "@/lib/auth/trust-policy";
```

und `<TwoFactorForm />` (Zeile 58) ersetzen durch:

```tsx
      <TwoFactorForm trustDays={effectiveTrustDays(trustDays)} />
```

Dafür wird der gespeicherte Wert des Nutzers gebraucht. `getSession()` liefert ihn heute nicht mit; statt `session.ts` zu erweitern, wird er hier direkt gelesen. Oberhalb des `return` einfügen:

```tsx
  const [account] = await db
    .select({ totpTrustDays: adminUsers.totpTrustDays })
    .from(adminUsers)
    .where(eq(adminUsers.uuid, session.userUuid))
    .limit(1);

  const trustDays = account?.totpTrustDays ?? 0;
```

mit den passenden Importen am Dateianfang:

```ts
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminUsers } from "@/lib/db/schema";
```

- [ ] **Schritt 6: Den Haken einbauen**

`src/app/(auth)/login/2fa/two-factor-form.tsx` ersetzen durch:

```tsx
"use client";

import { useActionState, useState } from "react";
import { KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { cancelLoginAction, verifyTwoFactorAction } from "@/lib/actions/auth";
import { IDLE_STATE } from "@/lib/actions/types";

interface TwoFactorFormProps {
  /** 0 = der Account will bei jeder Anmeldung gefragt werden. */
  trustDays: number;
}

export function TwoFactorForm({ trustDays }: TwoFactorFormProps) {
  const [state, formAction] = useActionState(verifyTwoFactorAction, IDLE_STATE);
  const [mode, setMode] = useState<"totp" | "recovery">("totp");
  // Vorausgewaehlt, weil der Nutzer die Regel bereits bewusst gesetzt hat.
  // Der Zustand liegt ausserhalb des Formulars, damit ihn der Moduswechsel
  // (key={mode}) nicht zuruecksetzt.
  const [trustDevice, setTrustDevice] = useState(true);

  const isRecovery = mode === "recovery";

  return (
    <div className="space-y-5">
      {state.status === "error" && state.message && (
        <Alert variant="destructive" role="alert">
          {state.message}
        </Alert>
      )}

      {/* key erzwingt Neuaufbau des Feldes beim Moduswechsel */}
      <form action={formAction} className="space-y-5" key={mode}>
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="trustDevice" value={trustDevice ? "1" : "0"} />

        <div className="space-y-1.5">
          <Label htmlFor="code">{isRecovery ? "Recovery-Code" : "Authenticator-Code"}</Label>
          <Input
            id="code"
            name="code"
            autoFocus
            autoComplete="one-time-code"
            inputMode={isRecovery ? "text" : "numeric"}
            placeholder={isRecovery ? "XXXX-XXXX-XXXX" : "123456"}
            maxLength={isRecovery ? 20 : 6}
            required
            className={isRecovery ? "font-mono tracking-widest" : "text-center font-mono text-lg tracking-[0.5em]"}
          />
          <p className="text-xs text-[var(--color-subtle)]">
            {isRecovery
              ? "Gib einen deiner Recovery-Codes ein."
              : "Sechsstelliger Code aus deiner Authenticator-App."}
          </p>
        </div>

        {trustDays > 0 && (
          <div className="flex items-start gap-2.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5">
            <Checkbox
              id="trust-device"
              checked={trustDevice}
              onCheckedChange={(checked) => setTrustDevice(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label htmlFor="trust-device" className="cursor-pointer font-medium">
                Diesem Gerät {trustDays} Tage vertrauen
              </Label>
              <p className="text-xs text-[var(--color-subtle)]">Nur auf privaten Geräten aktivieren.</p>
            </div>
          </div>
        )}

        <SubmitButton className="w-full" pendingLabel="Prüfen…">
          Bestätigen
        </SubmitButton>
      </form>

      <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-5 text-sm sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto justify-start p-0"
          onClick={() => setMode(isRecovery ? "totp" : "recovery")}
        >
          <KeyRound />
          {isRecovery ? "Authenticator-Code verwenden" : "Recovery-Code verwenden"}
        </Button>

        <form action={cancelLoginAction}>
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="h-auto p-0 text-[var(--color-muted-foreground)]"
          >
            Abbrechen
          </Button>
        </form>
      </div>
    </div>
  );
}
```

- [ ] **Schritt 7: Typprüfung und Aufbau**

Ausführen: `npm run typecheck && npm run build`
Erwartet: beides ohne Fehler.

- [ ] **Schritt 8: Von Hand durchspielen**

`npm run dev`, dann:

1. In der Datenbank `UPDATE admin_users SET totp_trust_days = 30 WHERE username = 'DEIN_NAME';`
2. Abmelden, neu anmelden → auf der 2FA-Seite steht der Haken „Diesem Gerät 30 Tage vertrauen", vorausgewählt. Code eingeben, bestätigen.
3. Prüfen: `SELECT * FROM admin_trusted_devices;` → genau eine Zeile, `expires_at` rund 30 Tage in der Zukunft.
4. Abmelden, erneut anmelden → **kein** 2FA-Schritt, direkt im Dashboard.
5. Im Audit-Log stehen „Gerät als vertraut markiert" und eine erfolgreiche Anmeldung.
6. Gegenprobe im privaten Fenster: dort wird weiterhin nach 2FA gefragt.
7. Gegenprobe ohne Haken: Haken abwählen, bestätigen → keine neue Zeile in `admin_trusted_devices`.

- [ ] **Schritt 9: Committen**

```bash
git add src/lib/actions/auth.ts "src/app/(auth)/login/2fa/page.tsx" "src/app/(auth)/login/2fa/two-factor-form.tsx"
git commit -m "Offer to trust the current device after a successful 2FA check"
```

---

### Task 6: Die Regel beim Aktivieren wählen

**Files:**
- Modify: `src/app/(auth)/setup-2fa/page.tsx`
- Modify: `src/app/(auth)/setup-2fa/setup-form.tsx`
- Modify: `src/lib/actions/auth.ts` (`confirmSchema` Zeilen 263–269, `confirmTwoFactorSetup` Zeilen 272–316)

**Interfaces:**
- Consumes: `availableTrustOptions`, `parseTrustDays`, `trustDaysLabel`, `TrustDays` aus Task 2; `revokeTrustedDevices` aus Task 3
- Produces: `SetupTwoFactorForm` nimmt neu die Prop `trustOptions: TrustDays[]`

- [ ] **Schritt 1: Optionen an das Formular reichen**

In `src/app/(auth)/setup-2fa/page.tsx` den Import ergänzen:

```ts
import { availableTrustOptions } from "@/lib/auth/trust-policy";
```

und den Aufruf (Zeilen 53–58) ersetzen durch:

```tsx
      <SetupTwoFactorForm
        secret={setup.secret}
        secretToken={setup.secretToken}
        qrCode={setup.qrCode}
        accountLabel={session.user.email}
        trustOptions={availableTrustOptions()}
      />
```

- [ ] **Schritt 2: Auswahl ins Formular einbauen**

In `src/app/(auth)/setup-2fa/setup-form.tsx`:

Importe ergänzen:

```ts
import { type TrustDays, trustDaysLabel } from "@/lib/auth/trust-policy";
```

Die Props erweitern:

```ts
interface SetupTwoFactorFormProps {
  secret: string;
  secretToken: string;
  qrCode: string;
  accountLabel: string;
  /** Vom Server berechnet - die Obergrenze steht in der Umgebung. */
  trustOptions: TrustDays[];
}

export function SetupTwoFactorForm({
  secret,
  secretToken,
  qrCode,
  accountLabel,
  trustOptions,
}: SetupTwoFactorFormProps) {
```

Im Formular zwischen dem Codefeld und dem `<SubmitButton>` einfügen:

```tsx
        {trustOptions.length > 1 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">2FA-Abfrage</legend>
            <p className="text-xs text-[var(--color-subtle)]">
              Lässt sich später im Profil ändern.
            </p>

            {trustOptions.map((days) => (
              <label
                key={days}
                className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-secondary)]"
              >
                <input
                  type="radio"
                  name="trustDays"
                  value={days}
                  defaultChecked={days === 0}
                  className="accent-[var(--color-primary)]"
                />
                {days === 0 ? "Bei jeder Anmeldung fragen" : `Vertrautes Gerät ${trustDaysLabel(days)} nicht fragen`}
              </label>
            ))}
          </fieldset>
        )}
```

Die sichere Stufe ist vorausgewählt: `defaultChecked={days === 0}`.

- [ ] **Schritt 3: Die Regel speichern**

In `src/lib/actions/auth.ts` den Import ergänzen (bzw. die vorhandenen Zeilen erweitern):

```ts
import { effectiveTrustDays, parseTrustDays } from "@/lib/auth/trust-policy";
import { isDeviceTrusted, rememberDevice, revokeTrustedDevices } from "@/lib/auth/trusted-devices";
```

In `confirmTwoFactorSetup` den `update`-Aufruf (Zeile 296 ff.) ersetzen durch:

```ts
  // Der Wert kommt aus einer Radiogruppe; alles Unerwartete ergibt 0.
  const trustDays = effectiveTrustDays(parseTrustDays(formData.get("trustDays")));

  await db
    .update(adminUsers)
    .set({
      totpSecret: encryptTotpSecret(secret),
      totpEnabled: true,
      totpConfirmedAt: now,
      totpTrustDays: trustDays,
      updatedAt: now,
    })
    .where(eq(adminUsers.uuid, session.userUuid));

  // Frisch eingerichtete 2FA setzt alte Geraetevertrauen zurueck.
  await revokeTrustedDevices(session.userUuid);
```

Und den abschliessenden Audit-Eintrag um die Regel ergänzen:

```ts
  await writeAudit({
    action: AUDIT_ACTIONS.TWO_FACTOR_ENABLED,
    actorUuid: session.userUuid,
    actorName: session.user.username,
    metadata: { trustDays },
  });
```

- [ ] **Schritt 4: Beim Abschalten von 2FA aufräumen**

In `disableOwnTwoFactor` den `update`-Aufruf (Zeile 458 ff.) ersetzen durch:

```ts
  await db
    .update(adminUsers)
    .set({ totpSecret: null, totpEnabled: false, totpConfirmedAt: null, totpTrustDays: 0, updatedAt: now })
    .where(eq(adminUsers.uuid, session.userUuid));

  await revokeTrustedDevices(session.userUuid);
```

- [ ] **Schritt 5: Typprüfung und Aufbau**

Ausführen: `npm run typecheck && npm run build`
Erwartet: beides ohne Fehler.

- [ ] **Schritt 6: Von Hand durchspielen**

1. Für einen Testaccount 2FA zurücksetzen (Adminbereich) und neu einrichten.
2. Auf `/setup-2fa` erscheint die Auswahl mit „Bei jeder Anmeldung fragen" vorausgewählt.
3. „30 Tage" wählen, Code eingeben, aktivieren → `SELECT totp_trust_days FROM admin_users WHERE username = '…';` ergibt 30.
4. Abmelden, anmelden → der Haken erscheint auf der 2FA-Seite.
5. Gegenprobe: mit `TRUSTED_DEVICE_MAX_DAYS=0` in der `.env` und Neustart des Servers verschwindet die Auswahl vollständig, und auf der 2FA-Seite gibt es keinen Haken.
6. `TRUSTED_DEVICE_MAX_DAYS=7` → nur „Bei jeder Anmeldung" und „7 Tage" werden angeboten; ein Account mit gespeicherten 30 bekommt beim Login den Haken mit „7 Tage".
7. Danach die `.env` wieder auf `30` stellen.

- [ ] **Schritt 7: Committen**

```bash
git add "src/app/(auth)/setup-2fa/page.tsx" "src/app/(auth)/setup-2fa/setup-form.tsx" src/lib/actions/auth.ts
git commit -m "Choose how often 2FA is asked for while switching it on"
```

---

### Task 7: Regel und Geräteliste im Profil

**Files:**
- Create: `src/components/trusted-devices-card.tsx`
- Modify: `src/lib/actions/auth.ts` (neue Aktionen am Dateiende, vor `logoutAction`)
- Modify: `src/lib/queries/accounts.ts` (`AccountDetail` Zeile 208 ff., `getAccountDetail` Rückgabe Zeile 246 ff.)
- Modify: `src/app/(panel)/profile/page.tsx`

**Interfaces:**
- Consumes: `listTrustedDevices`, `revokeTrustedDevice`, `revokeTrustedDevices`, `TrustedDeviceItem` aus Task 3; `availableTrustOptions`, `parseTrustDays`, `trustDaysLabel`, `effectiveTrustDays` aus Task 2
- Produces:
  - `updateTrustPolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState>`
  - `revokeTrustedDeviceAction(formData: FormData): Promise<void>`
  - `revokeAllTrustedDevicesAction(): Promise<void>`
  - `AccountDetail.totpTrustDays: number`

- [ ] **Schritt 1: `totpTrustDays` mitladen**

In `src/lib/queries/accounts.ts` in `AccountDetail` (Zeile 208) ergänzen:

```ts
  totpTrustDays: number;
```

und in der Rückgabe von `getAccountDetail` hinter `totpConfirmedAt: user.totpConfirmedAt,` (Zeile 263):

```ts
    totpTrustDays: user.totpTrustDays,
```

- [ ] **Schritt 2: Die drei Aktionen schreiben**

In `src/lib/actions/auth.ts` unmittelbar vor `export async function logoutAction` einfügen:

```ts
/** Stellt ein, wie oft nach dem zweiten Faktor gefragt wird. */
export async function updateTrustPolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await getSession();
  if (!session) redirect("/login");

  const [user] = await db
    .select({ totpEnabled: adminUsers.totpEnabled, totpTrustDays: adminUsers.totpTrustDays })
    .from(adminUsers)
    .where(eq(adminUsers.uuid, session.userUuid))
    .limit(1);

  if (!user?.totpEnabled) {
    return errorState("Zwei-Faktor-Authentifizierung ist für diesen Account nicht aktiv.");
  }

  const trustDays = effectiveTrustDays(parseTrustDays(formData.get("trustDays")));

  if (trustDays === user.totpTrustDays) {
    return successState("Einstellung unverändert.");
  }

  await db
    .update(adminUsers)
    .set({ totpTrustDays: trustDays, updatedAt: new Date() })
    .where(eq(adminUsers.uuid, session.userUuid));

  // "Bei jeder Anmeldung" muss sofort gelten, sonst waere die Einstellung
  // eine Luege: vorhandene Geraete verlieren ihr Vertrauen.
  if (trustDays === 0) {
    await revokeTrustedDevices(session.userUuid);
  }

  await writeAudit({
    action: AUDIT_ACTIONS.TRUST_POLICY_CHANGED,
    actorUuid: session.userUuid,
    actorName: session.user.username,
    metadata: { from: user.totpTrustDays, to: trustDays },
  });

  revalidatePath("/profile");

  return successState(
    trustDays === 0
      ? "Ab sofort wird bei jeder Anmeldung nach 2FA gefragt."
      : `Vertraute Geräte fragen für ${trustDays} Tage nicht mehr nach 2FA.`,
  );
}

/** Entzieht einem einzelnen Geraet das Vertrauen. */
export async function revokeTrustedDeviceAction(formData: FormData): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");

  const id = Number(formData.get("deviceId"));
  if (!Number.isInteger(id) || id <= 0) return;

  await revokeTrustedDevice(session.userUuid, id);

  await writeAudit({
    action: AUDIT_ACTIONS.TRUSTED_DEVICE_REVOKED,
    actorUuid: session.userUuid,
    actorName: session.user.username,
    metadata: { count: 1 },
  });

  revalidatePath("/profile");
}

/** Entzieht allen Geraeten das Vertrauen, auch dem aktuellen. */
export async function revokeAllTrustedDevicesAction(): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");

  await revokeTrustedDevices(session.userUuid);

  await writeAudit({
    action: AUDIT_ACTIONS.TRUSTED_DEVICE_REVOKED,
    actorUuid: session.userUuid,
    actorName: session.user.username,
    metadata: { all: true },
  });

  revalidatePath("/profile");
}
```

Den Import aus `@/lib/auth/trusted-devices` entsprechend erweitern:

```ts
import {
  isDeviceTrusted,
  rememberDevice,
  revokeTrustedDevice,
  revokeTrustedDevices,
} from "@/lib/auth/trusted-devices";
```

- [ ] **Schritt 3: Die Karte schreiben**

Neue Datei `src/components/trusted-devices-card.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { Laptop, ShieldOff } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { SessionDevice } from "@/components/session-device";
import { revokeAllTrustedDevicesAction, revokeTrustedDeviceAction, updateTrustPolicyAction } from "@/lib/actions/auth";
import { IDLE_STATE } from "@/lib/actions/types";
import type { TrustedDeviceItem } from "@/lib/auth/trusted-devices";
import { type TrustDays, trustDaysLabel } from "@/lib/auth/trust-policy";
import { formatIpAddress } from "@/lib/user-agent";
import { formatRelative } from "@/lib/utils";

interface TrustedDevicesCardProps {
  /** Aktuell gespeicherte Regel des Accounts. */
  trustDays: number;
  /** Vom Server berechnet - die Obergrenze steht in der Umgebung. */
  trustOptions: TrustDays[];
  devices: TrustedDeviceItem[];
}

export function TrustedDevicesCard({ trustDays, trustOptions, devices }: TrustedDevicesCardProps) {
  const [state, formAction] = useActionState(updateTrustPolicyAction, IDLE_STATE);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Laptop className="size-4 text-[var(--color-muted-foreground)]" />
          Vertraute Geräte
        </CardTitle>
        <CardDescription>
          An einem vertrauten Gerät genügt für die gewählte Dauer das Passwort. Auf fremden Rechnern wird
          weiterhin nach dem Code gefragt.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {state.status === "error" && state.message && <Alert variant="destructive">{state.message}</Alert>}
        {state.status === "success" && state.message && <Alert variant="success">{state.message}</Alert>}

        <form action={formAction} className="space-y-2">
          <Label htmlFor="trust-days">2FA-Abfrage</Label>
          <Select id="trust-days" name="trustDays" defaultValue={String(trustDays)}>
            {trustOptions.map((days) => (
              <option key={days} value={days}>
                {trustDaysLabel(days)}
              </option>
            ))}
          </Select>
          <SubmitButton size="sm" variant="outline" className="w-full" pendingLabel="Speichern…">
            Speichern
          </SubmitButton>
        </form>

        {devices.length === 0 ? (
          <p className="border-t border-[var(--color-border)] pt-4 text-sm text-[var(--color-muted-foreground)]">
            Kein Gerät gemerkt.
          </p>
        ) : (
          <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
            {devices.map((device) => (
              <div
                key={device.id}
                className="flex items-center justify-between gap-3 rounded-md border border-[var(--color-border)] px-3 py-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <SessionDevice userAgent={device.userAgent} />
                    {device.isCurrent && <span className="text-xs text-[var(--color-subtle)]">dieses Gerät</span>}
                  </div>
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    {formatIpAddress(device.ipAddress)} · läuft {formatRelative(device.expiresAt)} ab
                  </p>
                </div>

                <form action={revokeTrustedDeviceAction}>
                  <input type="hidden" name="deviceId" value={device.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Entziehen
                  </Button>
                </form>
              </div>
            ))}

            <form action={revokeAllTrustedDevicesAction}>
              <Button type="submit" variant="outline" size="sm" className="w-full">
                <ShieldOff />
                Allen Geräten entziehen
              </Button>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
```

Hinweise: `Alert` kennt die Variante `success` (siehe `src/components/ui/alert.tsx`), `SubmitButton` reicht `size` und `variant` an `Button` durch. Der Typ `TrustedDeviceItem` wird bewusst mit `import type` geholt — so wird der Import beim Übersetzen entfernt und das `server-only`-Modul landet nicht im Client-Bündel.

- [ ] **Schritt 4: Karte im Profil einbinden**

In `src/app/(panel)/profile/page.tsx` die Importe ergänzen:

```ts
import { TrustedDevicesCard } from "@/components/trusted-devices-card";
import { availableTrustOptions } from "@/lib/auth/trust-policy";
import { listTrustedDevices } from "@/lib/auth/trusted-devices";
```

Die Datenbeschaffung (Zeile 31 ff.) erweitern:

```tsx
  const [account, recoveryCodesLeft, trustedDevices, cookieStore] = await Promise.all([
    getAccountDetail(session.user.uuid),
    session.user.totpEnabled ? countUnusedRecoveryCodes(session.user.uuid) : Promise.resolve(0),
    session.user.totpEnabled ? listTrustedDevices(session.user.uuid) : Promise.resolve([]),
    cookies(),
  ]);
```

Unterhalb von `const enforced = isTwoFactorEnforced();` ergänzen:

```tsx
  const trustOptions = availableTrustOptions();
```

Und in der rechten Spalte direkt hinter der Karte „Zwei-Faktor" (also nach deren schliessendem `</Card>`, vor der Karte „Erscheinungsbild") einfügen:

```tsx
          {account.totpEnabled && trustOptions.length > 1 && (
            <TrustedDevicesCard
              trustDays={account.totpTrustDays}
              trustOptions={trustOptions}
              devices={trustedDevices}
            />
          )}
```

- [ ] **Schritt 5: Typprüfung, Tests und Aufbau**

Ausführen: `npm run typecheck && npm run test && npm run build`
Erwartet: alles ohne Fehler.

- [ ] **Schritt 6: Von Hand durchspielen**

1. `/profile` aufrufen → Karte „Vertraute Geräte" mit der aktuellen Regel und dem gemerkten Gerät („dieses Gerät").
2. Regel auf „Bei jeder Anmeldung" umstellen und speichern → Liste ist leer, Meldung erscheint, `SELECT COUNT(*) FROM admin_trusted_devices;` ergibt 0 für diesen Account.
3. Abmelden, anmelden → es wird wieder nach 2FA gefragt, ohne Haken.
4. Regel auf 21 Tage stellen, abmelden, anmelden, Haken setzen → neue Zeile, danach Anmeldung ohne 2FA.
5. „Entziehen" beim Gerät klicken → Zeile weg, nächste Anmeldung fragt wieder.
6. Passwortwechsel-Probe: In einem zweiten Browser vertrauen lassen, dann im ersten Browser das Passwort ändern → das Gerät des ersten Browsers bleibt, das des zweiten ist weg (`SELECT * FROM admin_trusted_devices;`).
7. Adminprobe: Für einen Testaccount im Adminbereich „Sessions beenden" → alle seine Geräte verschwinden, das eigene Gerät des Administrators bleibt unberührt.
8. Audit-Log prüfen: „2FA-Abfrage geändert" und „Gerätevertrauen entzogen" sind vorhanden.

- [ ] **Schritt 7: Committen**

```bash
git add src/components/trusted-devices-card.tsx src/lib/actions/auth.ts src/lib/queries/accounts.ts "src/app/(panel)/profile/page.tsx"
git commit -m "Manage the 2FA prompt interval and trusted devices from the profile"
```

---

## Ausrollen

Nach dem letzten Task, gemäss dem üblichen Weg für dieses Projekt:

1. `sql/011_trusted_devices.sql` gegen die Datenbank fahren.
2. Optional `TRUSTED_DEVICE_MAX_DAYS` in der `.env` auf dem Server setzen (ohne Angabe gelten 30 Tage).
3. Bauen und den systemd-Dienst neu starten — sonst läuft weiter der alte Stand.

Bestehende Accounts haben `totp_trust_days = 0` und merken keinen Unterschied, bis sie die Regel selbst ändern.
