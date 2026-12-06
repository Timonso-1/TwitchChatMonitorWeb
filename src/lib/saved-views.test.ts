import { describe, expect, it } from "vitest";
import { normalizeSavedViewHref, normalizeSavedViewName } from "./saved-views";

describe("normalizeSavedViewHref", () => {
  it("akzeptiert Panel-Pfade mit Suchparametern", () => {
    expect(normalizeSavedViewHref("/watchlist/hits?range=7&severity=critical")).toBe(
      "/watchlist/hits?range=7&severity=critical",
    );
    expect(normalizeSavedViewHref("  /viewers  ")).toBe("/viewers");
  });

  it("lehnt fremde Adressen ab", () => {
    for (const value of ["//evil.example", "https://evil.example", "javascript:alert(1)", "evil", "/\\evil"]) {
      expect(normalizeSavedViewHref(value)).toBeNull();
    }
  });

  it("lehnt Fragmente, Leerzeichen, Steuerzeichen und .. ab", () => {
    for (const value of ["/a#b", "/a b", "/a\nb", "/a/../b", "/a?x=<script>"]) {
      expect(normalizeSavedViewHref(value)).toBeNull();
    }
  });

  it("lehnt Nicht-Text und zu lange Adressen ab", () => {
    expect(normalizeSavedViewHref(undefined)).toBeNull();
    expect(normalizeSavedViewHref(42)).toBeNull();
    expect(normalizeSavedViewHref("")).toBeNull();
    expect(normalizeSavedViewHref(`/${"a".repeat(300)}`)).toBeNull();
  });
});

describe("normalizeSavedViewName", () => {
  it("nimmt den Namen, sonst den Ersatz", () => {
    expect(normalizeSavedViewName("  Offene   Treffer ", "x")).toBe("Offene Treffer");
    expect(normalizeSavedViewName("", "Risiko")).toBe("Risiko");
    expect(normalizeSavedViewName(null, "Risiko")).toBe("Risiko");
  });

  it("kuerzt lange Namen", () => {
    const name = normalizeSavedViewName("a".repeat(200), "x");
    expect(name.length).toBe(80);
    expect(name.endsWith("…")).toBe(true);
  });
});
