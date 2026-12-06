import { describe, expect, it } from "vitest";
import { HOURS_PER_DAY, WEEKDAYS, buildHeatmap, describePeak, heatmapIntensity } from "./heatmap";

describe("buildHeatmap", () => {
  it("liefert ein vollständiges Raster, auch ohne Daten", () => {
    const grid = buildHeatmap([]);

    expect(grid.cells).toHaveLength(WEEKDAYS.length);
    expect(grid.cells.every((row) => row.length === HOURS_PER_DAY)).toBe(true);
    expect(grid.total).toBe(0);
    expect(grid.peak).toBeNull();
  });

  it("trägt Zellen an der richtigen Stelle ein", () => {
    const grid = buildHeatmap([{ weekday: 2, hour: 21, total: 40 }]);

    expect(grid.cells[2]![21]).toBe(40);
    expect(grid.max).toBe(40);
    expect(grid.total).toBe(40);
    expect(grid.peak).toEqual({ weekday: 2, hour: 21, total: 40 });
  });

  it("summiert mehrfach gelieferte Zellen", () => {
    const grid = buildHeatmap([
      { weekday: 0, hour: 12, total: 5 },
      { weekday: 0, hour: 12, total: 7 },
    ]);

    expect(grid.cells[0]![12]).toBe(12);
    expect(grid.peak?.total).toBe(12);
  });

  it("bildet Summen je Wochentag und je Stunde", () => {
    const grid = buildHeatmap([
      { weekday: 1, hour: 10, total: 3 },
      { weekday: 1, hour: 11, total: 4 },
      { weekday: 5, hour: 10, total: 2 },
    ]);

    expect(grid.byWeekday[1]).toBe(7);
    expect(grid.byWeekday[5]).toBe(2);
    expect(grid.byHour[10]).toBe(5);
    expect(grid.byHour[11]).toBe(4);
  });

  it("verwirft Zellen ausserhalb des Rasters, statt zu werfen", () => {
    const grid = buildHeatmap([
      { weekday: 7, hour: 0, total: 10 },
      { weekday: -1, hour: 0, total: 10 },
      { weekday: 0, hour: 24, total: 10 },
      { weekday: 0, hour: 0, total: 5 },
    ]);

    expect(grid.total).toBe(5);
  });

  it("ignoriert leere und negative Werte", () => {
    const grid = buildHeatmap([
      { weekday: 0, hour: 0, total: 0 },
      { weekday: 0, hour: 1, total: -3 },
    ]);

    expect(grid.total).toBe(0);
    expect(grid.peak).toBeNull();
  });
});

describe("heatmapIntensity", () => {
  it("liefert 0 ohne Daten", () => {
    expect(heatmapIntensity(0, 0)).toBe(0);
    expect(heatmapIntensity(5, 0)).toBe(0);
  });

  it("normiert auf den Spitzenwert", () => {
    expect(heatmapIntensity(50, 100)).toBe(0.5);
    expect(heatmapIntensity(100, 100)).toBe(1);
  });

  it("deckelt bei 1", () => {
    expect(heatmapIntensity(150, 100)).toBe(1);
  });
});

describe("describePeak", () => {
  it("beschreibt die Spitzenstunde", () => {
    expect(describePeak({ weekday: 2, hour: 21, total: 5 })).toBe("Mi 21:00–22:00 Uhr");
  });

  it("läuft um Mitternacht korrekt um", () => {
    expect(describePeak({ weekday: 6, hour: 23, total: 5 })).toBe("So 23:00–00:00 Uhr");
  });

  it("liefert null ohne Spitze", () => {
    expect(describePeak(null)).toBeNull();
  });
});
