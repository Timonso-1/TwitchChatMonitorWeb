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
