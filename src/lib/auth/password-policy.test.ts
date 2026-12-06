import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES,
  checkPasswordStrength,
} from "./password-policy";

const VALID = "Korrektes1Passwort!";

describe("checkPasswordStrength", () => {
  it("nimmt ein Passwort an, das alle Regeln erfuellt", () => {
    expect(checkPasswordStrength(VALID)).toEqual({ ok: true, errors: [] });
  });

  it("meldet bei leerer Eingabe alles ausser der Maximallaenge", () => {
    const result = checkPasswordStrength("");

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(PASSWORD_RULES.length - 1);
  });

  it("beanstandet zu kurze Passwoerter", () => {
    const result = checkPasswordStrength("Kurz1!");

    expect(result.errors).toContain(`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen erforderlich.`);
  });

  it("beanstandet zu lange Passwoerter", () => {
    const result = checkPasswordStrength(`${VALID}${"x".repeat(PASSWORD_MAX_LENGTH)}`);

    expect(result.errors).toContain(`Maximal ${PASSWORD_MAX_LENGTH} Zeichen erlaubt.`);
  });

  it("verlangt Klein-, Grossbuchstabe, Ziffer und Sonderzeichen einzeln", () => {
    expect(checkPasswordStrength("KORREKTES1PASSWORT!").errors).toContain(
      "Mindestens ein Kleinbuchstabe erforderlich.",
    );
    expect(checkPasswordStrength("korrektes1passwort!").errors).toContain(
      "Mindestens ein Grossbuchstabe erforderlich.",
    );
    expect(checkPasswordStrength("KorrektesPasswort!").errors).toContain(
      "Mindestens eine Ziffer erforderlich.",
    );
    expect(checkPasswordStrength("Korrektes1Passwort").errors).toContain(
      "Mindestens ein Sonderzeichen erforderlich.",
    );
  });
});

describe("PASSWORD_RULES", () => {
  it("deckt mit den Einzelpruefungen genau die Fehlerliste ab", () => {
    // Anzeige und Pruefung stammen aus derselben Quelle – das darf nicht
    // wieder auseinanderlaufen.
    const failing = PASSWORD_RULES.filter((rule) => !rule.test("")).map((rule) => rule.error);

    expect(checkPasswordStrength("").errors).toEqual(failing);
  });

  it("bestaetigt bei einem gueltigen Passwort jede einzelne Regel", () => {
    for (const rule of PASSWORD_RULES) {
      expect(rule.test(VALID), rule.id).toBe(true);
    }
  });

  it("vergibt eindeutige Kennungen", () => {
    const ids = PASSWORD_RULES.map((rule) => rule.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});
