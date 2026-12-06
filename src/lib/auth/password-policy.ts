/**
 * Passwortrichtlinie ohne Node-spezifische Abhängigkeiten,
 * damit sie auch in Client-Komponenten importiert werden kann.
 */

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordRule {
  id: string;
  /** Kurzform für die Anforderungsliste im Formular. */
  label: string;
  /** Ausformulierte Meldung für die Antwort des Servers. */
  error: string;
  test: (password: string) => boolean;
}

/**
 * Regeln, Beschriftung und Prüfung an einer Stelle.
 *
 * Vorher standen Anzeige und Prüfung getrennt nebeneinander und liefen bereits
 * auseinander: Die angezeigte Liste fasste Gross- und Kleinbuchstaben zu einem
 * Punkt zusammen, geprüft wurde in zweien, und die Maximallänge fehlte in der
 * Anzeige ganz. Mit einer gemeinsamen Quelle kann das nicht mehr driften – und
 * das Formular kann jede Regel einzeln abhaken.
 */
export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    id: "min-length",
    label: `Mindestens ${PASSWORD_MIN_LENGTH} Zeichen`,
    error: `Mindestens ${PASSWORD_MIN_LENGTH} Zeichen erforderlich.`,
    test: (password) => password.length >= PASSWORD_MIN_LENGTH,
  },
  {
    id: "max-length",
    label: `Höchstens ${PASSWORD_MAX_LENGTH} Zeichen`,
    error: `Maximal ${PASSWORD_MAX_LENGTH} Zeichen erlaubt.`,
    test: (password) => password.length <= PASSWORD_MAX_LENGTH,
  },
  {
    id: "lowercase",
    label: "Ein Kleinbuchstabe",
    error: "Mindestens ein Kleinbuchstabe erforderlich.",
    test: (password) => /[a-z]/.test(password),
  },
  {
    id: "uppercase",
    label: "Ein Grossbuchstabe",
    error: "Mindestens ein Grossbuchstabe erforderlich.",
    test: (password) => /[A-Z]/.test(password),
  },
  {
    id: "digit",
    label: "Eine Ziffer",
    error: "Mindestens eine Ziffer erforderlich.",
    test: (password) => /[0-9]/.test(password),
  },
  {
    id: "special",
    label: "Ein Sonderzeichen",
    error: "Mindestens ein Sonderzeichen erforderlich.",
    test: (password) => /[^A-Za-z0-9]/.test(password),
  },
] as const;

export interface PasswordCheckResult {
  ok: boolean;
  errors: string[];
}

export function checkPasswordStrength(password: string): PasswordCheckResult {
  const errors = PASSWORD_RULES.filter((rule) => !rule.test(password)).map((rule) => rule.error);

  return { ok: errors.length === 0, errors };
}
