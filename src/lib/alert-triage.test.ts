import { describe, expect, it } from "vitest";
import { isTriageStatus, normalizeTriageStatus, triageLabel } from "./alert-triage";

describe("alert-triage", () => {
  it("erkennt nur bekannte Status", () => {
    expect(isTriageStatus("handled")).toBe(true);
    expect(isTriageStatus("done")).toBe(false);
    expect(isTriageStatus(undefined)).toBe(false);
  });

  it("faellt bei unbekannter Eingabe auf offen zurueck", () => {
    expect(normalizeTriageStatus("bogus")).toBe("open");
    expect(normalizeTriageStatus("")).toBe("open");
    expect(normalizeTriageStatus(null)).toBe("open");
    expect(normalizeTriageStatus("ignored")).toBe("ignored");
  });

  it("liefert lesbare Bezeichnungen", () => {
    expect(triageLabel("handled")).toBe("Bearbeitet");
    expect(triageLabel("x")).toBe("x");
  });
});
