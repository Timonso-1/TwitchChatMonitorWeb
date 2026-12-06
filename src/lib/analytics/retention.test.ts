import { describe, expect, it } from "vitest";
import { buildRetentionTable, cohortLabel } from "./retention";

describe("buildRetentionTable", () => {
  it("bleibt ohne Kohorten leer", () => {
    const table = buildRetentionTable([], []);

    expect(table.rows).toHaveLength(0);
    expect(table.columns).toBe(1);
  });

  it("rechnet Anteile an der Kohortengrösse aus", () => {
    const table = buildRetentionTable(
      [{ cohort: "2026-07-06", viewers: 200 }],
      [
        { cohort: "2026-07-06", offset: 0, viewers: 200 },
        { cohort: "2026-07-06", offset: 1, viewers: 50 },
      ],
    );

    const row = table.rows[0]!;
    expect(row.size).toBe(200);
    expect(row.cells[0]!.percent).toBe(100);
    expect(row.cells[1]!.percent).toBe(25);
  });

  it("füllt fehlende Zellen mit null auf", () => {
    const table = buildRetentionTable(
      [{ cohort: "2026-07-06", viewers: 10 }],
      [
        { cohort: "2026-07-06", offset: 0, viewers: 10 },
        { cohort: "2026-07-06", offset: 2, viewers: 3 },
      ],
    );

    expect(table.columns).toBe(3);
    expect(table.rows[0]!.cells[1]!.viewers).toBe(0);
    expect(table.rows[0]!.cells[1]!.percent).toBe(0);
  });

  it("sortiert die neueste Kohorte nach oben", () => {
    const table = buildRetentionTable(
      [
        { cohort: "2026-06-29", viewers: 10 },
        { cohort: "2026-07-06", viewers: 10 },
      ],
      [
        { cohort: "2026-06-29", offset: 0, viewers: 10 },
        { cohort: "2026-07-06", offset: 0, viewers: 10 },
      ],
    );

    expect(table.rows.map((row) => row.cohort)).toEqual(["2026-07-06", "2026-06-29"]);
  });

  it("ignoriert Aktivität ohne passende Kohorte", () => {
    const table = buildRetentionTable(
      [{ cohort: "2026-07-06", viewers: 10 }],
      [
        { cohort: "2026-07-06", offset: 0, viewers: 10 },
        { cohort: "2020-01-06", offset: 0, viewers: 999 },
      ],
    );

    expect(table.rows).toHaveLength(1);
  });

  it("begrenzt die Breite auf maxOffset", () => {
    const table = buildRetentionTable(
      [{ cohort: "2026-07-06", viewers: 10 }],
      [
        { cohort: "2026-07-06", offset: 0, viewers: 10 },
        { cohort: "2026-07-06", offset: 20, viewers: 1 },
      ],
      8,
    );

    expect(table.columns).toBe(1);
  });

  it("gewichtet den Mittelwert nach Kohortengrösse", () => {
    // 100 Zuschauer mit 50 % und 10 mit 100 % ergeben gewichtet 54,5 %,
    // ungewichtet waeren es 75 %.
    const table = buildRetentionTable(
      [
        { cohort: "2026-07-06", viewers: 100 },
        { cohort: "2026-06-29", viewers: 10 },
      ],
      [
        { cohort: "2026-07-06", offset: 0, viewers: 100 },
        { cohort: "2026-07-06", offset: 1, viewers: 50 },
        { cohort: "2026-06-29", offset: 0, viewers: 10 },
        { cohort: "2026-06-29", offset: 1, viewers: 10 },
      ],
    );

    expect(table.averages[0]).toBe(100);
    expect(table.averages[1]).toBe(54.5);
  });

  it("lässt noch nicht vergangene Wochen aus dem Mittelwert heraus", () => {
    // Die juengste Kohorte hat Offset 1 noch vor sich. Ohne die Sonderregel
    // wuerde ihre Null den Schnitt halbieren.
    const table = buildRetentionTable(
      [
        { cohort: "2026-07-13", viewers: 100 },
        { cohort: "2026-07-06", viewers: 100 },
      ],
      [
        { cohort: "2026-07-13", offset: 0, viewers: 100 },
        { cohort: "2026-07-06", offset: 0, viewers: 100 },
        { cohort: "2026-07-06", offset: 1, viewers: 40 },
      ],
    );

    expect(table.averages[1]).toBe(40);
  });
});

describe("cohortLabel", () => {
  it("bildet den Wochenbeginn auf die Kalenderwoche ab", () => {
    expect(cohortLabel("2026-01-05")).toBe("KW 2");
  });

  it("gibt unbrauchbare Eingaben unverändert zurück", () => {
    expect(cohortLabel("kaputt")).toBe("kaputt");
  });
});
