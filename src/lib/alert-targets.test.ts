import { describe, expect, it } from "vitest";
import {
  buildGenericAlertPayload,
  highestSeverity,
  isValidWebhookUrl,
  shouldDeliver,
  type AlertTargetRule,
} from "./alert-targets";

const ALL_CHANNELS: AlertTargetRule = { active: true, minSeverity: "critical", channelUuid: null };

describe("highestSeverity", () => {
  it("liefert die stärkste Stufe", () => {
    expect(highestSeverity(["info", "critical", "warning"])).toBe("critical");
    expect(highestSeverity(["info", "warning"])).toBe("warning");
  });

  it("fällt ohne Angabe auf die schwächste Stufe zurück", () => {
    expect(highestSeverity([])).toBe("info");
  });

  it("ignoriert unbekannte Stufen", () => {
    expect(highestSeverity(["unsinn", "warning"])).toBe("warning");
  });
});

describe("shouldDeliver", () => {
  it("stellt einen kritischen Treffer an ein kritisches Ziel zu", () => {
    expect(shouldDeliver(ALL_CHANNELS, { channelUuid: "a", severities: ["critical"] })).toBe(true);
  });

  it("hält Treffer unter der Schwelle zurück", () => {
    expect(shouldDeliver(ALL_CHANNELS, { channelUuid: "a", severities: ["warning"] })).toBe(false);
  });

  it("stellt oberhalb der Schwelle ebenfalls zu", () => {
    const target = { ...ALL_CHANNELS, minSeverity: "warning" };

    expect(shouldDeliver(target, { channelUuid: "a", severities: ["critical"] })).toBe(true);
    expect(shouldDeliver(target, { channelUuid: "a", severities: ["info"] })).toBe(false);
  });

  it("schweigt bei inaktivem Ziel", () => {
    const target = { ...ALL_CHANNELS, active: false };

    expect(shouldDeliver(target, { channelUuid: "a", severities: ["critical"] })).toBe(false);
  });

  it("beachtet die Channel-Eingrenzung", () => {
    const target = { ...ALL_CHANNELS, channelUuid: "a" };

    expect(shouldDeliver(target, { channelUuid: "a", severities: ["critical"] })).toBe(true);
    expect(shouldDeliver(target, { channelUuid: "b", severities: ["critical"] })).toBe(false);
  });

  it("entscheidet nach der stärksten Stufe der Nachricht", () => {
    expect(shouldDeliver(ALL_CHANNELS, { channelUuid: "a", severities: ["info", "critical"] })).toBe(true);
  });
});

describe("buildGenericAlertPayload", () => {
  const hit = {
    channelUuid: "uuid-1",
    channelName: "beispielkanal",
    userId: "12345",
    userName: "spammer",
    displayName: "Spammer",
    content: "kauf billige follower",
    receivedAt: new Date("2026-07-30T12:00:00Z"),
    terms: ["follower"],
    severity: "critical",
  };

  it("gibt die Rohwerte einzeln aus", () => {
    const payload = buildGenericAlertPayload(hit, "https://panel.example.com");

    expect(payload.event).toBe("watchlist.hit");
    expect(payload.severity).toBe("critical");
    expect(payload.terms).toEqual(["follower"]);
    expect(payload.channel).toEqual({ uuid: "uuid-1", name: "beispielkanal" });
    expect(payload.message.receivedAt).toBe("2026-07-30T12:00:00.000Z");
  });

  it("verlinkt das Zuschauerprofil im Panel", () => {
    const payload = buildGenericAlertPayload(hit, "https://panel.example.com/");

    expect(payload.panelUrl).toBe("https://panel.example.com/viewers/12345");
  });

  it("lässt den Link ohne konfigurierte Adresse weg", () => {
    expect(buildGenericAlertPayload(hit).panelUrl).toBeNull();
  });
});

describe("isValidWebhookUrl", () => {
  it("nimmt HTTPS-Adressen an", () => {
    expect(isValidWebhookUrl("https://discord.com/api/webhooks/1/abc")).toBe(true);
  });

  it("lehnt HTTP ab", () => {
    expect(isValidWebhookUrl("http://discord.com/api/webhooks/1/abc")).toBe(false);
  });

  it("lehnt eingebettete Zugangsdaten ab", () => {
    expect(isValidWebhookUrl("https://user:pass@example.com/hook")).toBe(false);
  });

  it("lehnt Unsinn ab", () => {
    expect(isValidWebhookUrl("nur text")).toBe(false);
    expect(isValidWebhookUrl("")).toBe(false);
  });
});
