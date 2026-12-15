import { describe, expect, it } from "vitest";
import { buildScopedSeasonalSeries, buildTrendBuckets, getTrendBucketKey } from "./analyticsChartSeries";

describe("buildScopedSeasonalSeries", () => {
  it("keeps selected establishments' visitor and check-in trends distinct by month", () => {
    const result = buildScopedSeasonalSeries(
      ["2026-01", "2026-02", "2026-03"],
      [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }],
      [
        { establishment_id: "a", report_date: "2026-01-03", total_guests: 12 },
        { establishment_id: "a", report_date: "2026-01-04", total_guests: 3 },
        { establishment_id: "b", report_date: "2026-01-08", total_guests: 7 },
        { establishment_id: "b", report_date: "2026-03-08", total_guests: 9 },
      ],
      [{ establishment_id: "b", report_date: "2026-02-08", total_check_ins: 4 }],
    );
    expect(result.series).toEqual([
      { key: "visitors:a", label: "Alpha visitors", kind: "visitors" },
      { key: "visitors:b", label: "Beta visitors", kind: "visitors" },
      { key: "checkIns:b", label: "Beta guest check-ins", kind: "checkIns" },
    ]);
    expect(result.rows).toEqual([
      { "visitors:a": 15, "visitors:b": 7, month: "2026-01" },
      { "checkIns:b": 4, month: "2026-02" },
      { "visitors:b": 9, month: "2026-03" },
    ]);
  });
});

describe("buildTrendBuckets", () => {
  it("uses three month buckets for a quarter", () => {
    const buckets = buildTrendBuckets(
      { type: "quarter", year: 2026, month: 0, quarter: 2, week: 1 },
      { startDate: "2026-04-01", endDate: "2026-06-30" },
    );
    expect(buckets.map((bucket) => bucket.label)).toEqual(["Apr", "May", "Jun"]);
  });

  it("uses week buckets for a selected month", () => {
    const buckets = buildTrendBuckets(
      { type: "month", year: 2026, month: 1, quarter: 1, week: 1 },
      { startDate: "2026-02-01", endDate: "2026-02-28" },
    );
    expect(buckets.map((bucket) => bucket.label)).toEqual(["Week 1", "Week 2", "Week 3", "Week 4"]);
    expect(getTrendBucketKey("2026-02-22", buckets)).toBe("2026-02-W4");
  });

  it("uses seven daily buckets for a selected week", () => {
    const buckets = buildTrendBuckets(
      { type: "week", year: 2026, month: 0, quarter: 1, week: 2 },
      { startDate: "2026-01-05", endDate: "2026-01-11" },
    );
    expect(buckets).toHaveLength(7);
    expect(buckets[0].label).toBe("5 Mon");
    expect(buckets[6].label).toBe("11 Sun");
  });
});
