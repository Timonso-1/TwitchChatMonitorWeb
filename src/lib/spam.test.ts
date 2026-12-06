import { describe, expect, it } from "vitest";
import { MIN_MESSAGES_FOR_ASSESSMENT, assessSpam, containsLink, type SpamSignals } from "./spam";

const NORMAL: SpamSignals = {
  messages: 20,
  distinctContents: 20,
  channelsWithSameContent: 1,
  firstMessages: 1,
  messagesWithLink: 0,
  minGapSeconds: 30,
};

describe("assessSpam", () => {
  it("bewertet normales Chatverhalten mit null", () => {
    const result = assessSpam(NORMAL);

    expect(result.score).toBe(0);
    expect(result.level).toBe("none");
  });

  it("urteilt nicht über zu wenige Nachrichten", () => {
    const result = assessSpam({
      ...NORMAL,
      messages: MIN_MESSAGES_FOR_ASSESSMENT - 1,
      distinctContents: 1,
      channelsWithSameContent: 4,
      messagesWithLink: 4,
      minGapSeconds: 1,
    });

    expect(result.score).toBe(0);
    expect(result.reasons).toHaveLength(0);
  });

  it("erkennt starke Wiederholung", () => {
    const result = assessSpam({ ...NORMAL, distinctContents: 1 });

    expect(result.score).toBeGreaterThan(0);
    expect(result.reasons.some((reason) => reason.includes("wiederholter Text"))).toBe(true);
  });

  it("wertet knappe Wiederholung schwächer als vollständige", () => {
    const knapp = assessSpam({ ...NORMAL, distinctContents: 10 });
    const komplett = assessSpam({ ...NORMAL, distinctContents: 1 });

    expect(komplett.score).toBeGreaterThan(knapp.score);
  });

  it("gewichtet denselben Text in mehreren Channels am stärksten", () => {
    const result = assessSpam({ ...NORMAL, distinctContents: 2, channelsWithSameContent: 4 });

    expect(result.level).toBe("likely");
    expect(result.reasons).toContain("gleicher Text in 4 Channels");
  });

  it("erkennt Nachrichten im Sekundentakt", () => {
    const result = assessSpam({ ...NORMAL, minGapSeconds: 1 });

    expect(result.reasons).toContain("Nachrichten im Abstand von 1 s");
  });

  it("kommt mit einer einzelnen Nachricht ohne Abstand zurecht", () => {
    const result = assessSpam({ ...NORMAL, minGapSeconds: null });

    expect(result.score).toBe(0);
  });

  it("erkennt einen hohen Linkanteil", () => {
    const result = assessSpam({ ...NORMAL, messagesWithLink: 15 });

    expect(result.reasons.some((reason) => reason.includes("mit Link"))).toBe(true);
  });

  it("stuft ein Wegwerfkonto als wahrscheinlichen Spam ein", () => {
    const result = assessSpam({
      messages: 12,
      distinctContents: 1,
      channelsWithSameContent: 5,
      firstMessages: 12,
      messagesWithLink: 12,
      minGapSeconds: 1,
    });

    expect(result.level).toBe("likely");
  });
});

describe("containsLink", () => {
  it("erkennt ausgeschriebene Adressen", () => {
    expect(containsLink("schau mal https://example.com an")).toBe(true);
    expect(containsLink("www.example.com")).toBe(true);
  });

  it("erkennt Adressen ohne Schema", () => {
    expect(containsLink("bit.ly/abc")).toBe(true);
    expect(containsLink("free-nitro .com")).toBe(true);
  });

  it("hält normalen Text frei von Treffern", () => {
    expect(containsLink("hallo zusammen, wie gehts")).toBe(false);
    expect(containsLink("das war 3.5 Sekunden")).toBe(false);
  });
});
