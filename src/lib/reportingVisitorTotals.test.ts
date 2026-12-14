import { describe, expect, it } from "vitest";
import { getCanonicalVisitorTotal, summarizeVisitors } from "./reporting";

describe("visitor total consistency", () => {
  it("derives Aurora's total from male plus female instead of a stale stored total", () => {
    const record = {
      id: "aurora-row",
      establishment_id: "aurora-id",
      report_date: "2025-07-30",
      total_male: 30,
      total_female: 10,
      total_guests: 50,
      total_visitors: 50,
      residence_category: "THIS_PROVINCE" as const,
      status: "submitted",
    };

    expect(getCanonicalVisitorTotal(record)).toBe(40);

    const summary = summarizeVisitors(
      {
        id: "aurora-id",
        name: "Aurora Resort",
        reporting_mode: "visitor",
      },
      [
        {
          ...record,
          total_male: 94,
          total_female: 136,
          total_guests: 240,
          total_visitors: 240,
        },
      ],
    );

    expect(summary.grandTotal.male).toBe(94);
    expect(summary.grandTotal.female).toBe(136);
    expect(summary.grandTotal.total).toBe(230);
  });
});
