import { describe, expect, it } from "vitest";
import { buildScopedSeasonalSeries } from "./analyticsChartSeries";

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
