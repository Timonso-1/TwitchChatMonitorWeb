import { describe, expect, it } from "vitest";
import { RISK_WEIGHTS, assessRisk, type RiskSignals } from "./risk";

const CLEAN: RiskSignals = {
  bans: 0,
  timeouts: 0,
  deletedMessages: 0,
  criticalTermHits: 0,
  warningTermHits: 0,
  channelsWithActions: 0,
  criticalNotes: 0,
};

describe("assessRisk", () => {
  it("bewertet einen unauffälligen Zuschauer mit null", () => {
    const result = assessRisk(CLEAN);

    expect(result.score).toBe(0);
    expect(result.level).toBe("none");
    expect(result.reasons).toHaveLength(0);
  });

  it("gewichtet einen Bann schwerer als einen Timeout", () => {
    const ban = assessRisk({ ...CLEAN, bans: 1, channelsWithActions: 1 });
    const timeout = assessRisk({ ...CLEAN, timeouts: 1, channelsWithActions: 1 });

    expect(ban.score).toBeGreaterThan(timeout.score);
  });

  it("vergibt keinen Zuschlag bei nur einem betroffenen Channel", () => {
    const single = assessRisk({ ...CLEAN, bans: 1, channelsWithActions: 1 });

    expect(single.score).toBe(RISK_WEIGHTS.ban);
  });

  it("schlägt für jeden weiteren Channel auf", () => {
    const spread = assessRisk({ ...CLEAN, bans: 1, channelsWithActions: 3 });

    expect(spread.score).toBe(RISK_WEIGHTS.ban + 2 * RISK_WEIGHTS.channelSpread);
    expect(spread.reasons).toContain("in 3 Channels auffällig");
  });

  it("stuft nach Punktzahl ein", () => {
    expect(assessRisk({ ...CLEAN, timeouts: 1, channelsWithActions: 1 }).level).toBe("low");
    expect(assessRisk({ ...CLEAN, bans: 1, channelsWithActions: 1 }).level).toBe("elevated");
    expect(assessRisk({ ...CLEAN, bans: 3, channelsWithActions: 1 }).level).toBe("high");
  });

  it("nennt den Bann vor dem Timeout", () => {
    const result = assessRisk({ ...CLEAN, bans: 1, timeouts: 20, channelsWithActions: 1 });

    expect(result.reasons[0]).toBe("1× gebannt");
  });

  it("zählt Wortfilter-Treffer nach Stufe unterschiedlich", () => {
    const critical = assessRisk({ ...CLEAN, criticalTermHits: 1 });
    const warning = assessRisk({ ...CLEAN, warningTermHits: 1 });

    expect(critical.score).toBe(RISK_WEIGHTS.criticalTermHit);
    expect(warning.score).toBe(RISK_WEIGHTS.warningTermHit);
    expect(critical.score).toBeGreaterThan(warning.score);
  });

  it("summiert alle Signale", () => {
    const result = assessRisk({
      bans: 1,
      timeouts: 2,
      deletedMessages: 3,
      criticalTermHits: 1,
      warningTermHits: 1,
      channelsWithActions: 2,
      criticalNotes: 1,
    });

    const expected =
      RISK_WEIGHTS.ban +
      2 * RISK_WEIGHTS.timeout +
      3 * RISK_WEIGHTS.deletedMessage +
      RISK_WEIGHTS.criticalTermHit +
      RISK_WEIGHTS.warningTermHit +
      RISK_WEIGHTS.criticalNote +
      RISK_WEIGHTS.channelSpread;

    expect(result.score).toBe(expected);
  });
});
