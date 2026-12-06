import { describe, expect, it } from "vitest";
import { buildPushPayload, isAllowedPushEndpoint, parsePushSubscription } from "./push";

const P256DH = "B".repeat(87);
const AUTH = "a".repeat(22);

describe("isAllowedPushEndpoint", () => {
  it("erlaubt die Push-Dienste der Browser", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abc")).toBe(true);
  });

  it("lehnt interne und fremde Ziele ab", () => {
    for (const value of [
      "http://fcm.googleapis.com/x",
      "https://127.0.0.1/x",
      "https://localhost/x",
      "https://169.254.169.254/latest/meta-data",
      "https://evil.example/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com.example/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "not a url",
    ]) {
      expect(isAllowedPushEndpoint(value)).toBe(false);
    }
  });

  it("lehnt zu lange Adressen ab", () => {
    expect(isAllowedPushEndpoint(`https://fcm.googleapis.com/${"a".repeat(1100)}`)).toBe(false);
  });
});

describe("parsePushSubscription", () => {
  const valid = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: P256DH, auth: AUTH } };

  it("uebernimmt eine gueltige Anmeldung", () => {
    expect(parsePushSubscription(valid)).toEqual({
      endpoint: valid.endpoint,
      p256dh: P256DH,
      auth: AUTH,
    });
  });

  it("lehnt fehlende oder ungueltige Teile ab", () => {
    expect(parsePushSubscription(null)).toBeNull();
    expect(parsePushSubscription({ endpoint: valid.endpoint })).toBeNull();
    expect(parsePushSubscription({ ...valid, keys: { p256dh: "kurz", auth: AUTH } })).toBeNull();
    expect(parsePushSubscription({ ...valid, keys: { p256dh: P256DH, auth: "a b" } })).toBeNull();
    expect(parsePushSubscription({ ...valid, endpoint: "https://evil.example/x" })).toBeNull();
  });
});

describe("buildPushPayload", () => {
  it("enthaelt weder den Nachrichtentext noch mehr als drei Begriffe", () => {
    const payload = buildPushPayload({
      channelName: "pixelpilot",
      userName: "viewer_001",
      displayName: null,
      terms: ["a", "b", "c", "d", "e"],
    });
    expect(payload.body).toBe("viewer_001 in pixelpilot – a, b, c +2");
    expect(payload.url).toBe("/inbox");
  });

  it("bevorzugt den Anzeigenamen und begrenzt die Laenge", () => {
    const payload = buildPushPayload({
      channelName: "c".repeat(300),
      userName: "u",
      displayName: "Anzeige",
      terms: ["x"],
    });
    expect(payload.body.startsWith("Anzeige in ")).toBe(true);
    expect(payload.body.length).toBeLessThanOrEqual(160);
  });
});
