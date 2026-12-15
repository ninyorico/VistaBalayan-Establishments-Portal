import { describe, expect, it } from "vitest";
import { getElapsedYearComparisonRanges, getReportPeriodRange, getReportWeekRange, periodMatchesDate } from "./reportPeriod";

describe("report period matching", () => {
  it("matches ISO Monday-Sunday weeks", () => {
    const range = getReportWeekRange(2026, 1);
    expect(range).toEqual({ startDate: "2025-12-29", endDate: "2026-01-04" });
    expect(periodMatchesDate("2025-12-29", { type: "week", year: 2026, month: 0, quarter: 1, week: 1 })).toBe(true);
    expect(periodMatchesDate("2026-01-04", { type: "week", year: 2026, month: 0, quarter: 1, week: 1 })).toBe(true);
    expect(periodMatchesDate("2026-01-05", { type: "week", year: 2026, month: 0, quarter: 1, week: 1 })).toBe(false);
  });

  it("supports custom date ranges", () => {
    const period = { type: "custom" as const, year: 2026, month: 0, quarter: 1, week: 1, startDate: "2026-02-10", endDate: "2026-03-05" };
    expect(getReportPeriodRange(period)).toEqual({ startDate: "2026-02-10", endDate: "2026-03-05" });
    expect(periodMatchesDate("2026-02-10", period)).toBe(true);
    expect(periodMatchesDate("2026-03-06", period)).toBe(false);
  });

  it("aligns both years to the same Manila cutoff when either year is current", () => {
    expect(getElapsedYearComparisonRanges(2026, 2025, "2026-12-15")).toEqual({
      selected: { startDate: "2026-01-01", endDate: "2026-12-15" },
      comparison: { startDate: "2025-01-01", endDate: "2025-12-15" },
      isElapsedComparison: true,
      cutoffDate: "2026-12-15",
    });
    expect(getElapsedYearComparisonRanges(2025, 2026, "2026-12-15")).toEqual({
      selected: { startDate: "2025-01-01", endDate: "2025-12-15" },
      comparison: { startDate: "2026-01-01", endDate: "2026-12-15" },
      isElapsedComparison: true,
      cutoffDate: "2026-12-15",
    });
  });

  it("clamps February 29 to February 28 in a non-leap comparison year", () => {
    expect(getElapsedYearComparisonRanges(2024, 2023, "2024-02-29").comparison.endDate).toBe("2023-02-28");
  });
});
