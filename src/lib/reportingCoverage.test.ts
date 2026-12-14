import { describe, expect, it } from "vitest";
import { calculateCoverage } from "./reportingCoverage.js";

const establishments = [
  { id: "day", status: "active", reporting_mode: "visitor" },
  { id: "stay", status: "active", reporting_mode: "accommodation" },
  { id: "both", status: "active", reporting_mode: "both" },
  { id: "closed", status: "inactive", reporting_mode: "both" },
];

const range = { startDate: "2026-12-01", endDate: "2026-12-02", asOfDate: "2026-12-02" };

describe("central reporting coverage", () => {
  it("counts active day-tour obligations and submitted zero reports", () => {
    const result = calculateCoverage({
      establishments,
      reports: [{ establishment_id: "day", report_date: "2026-12-01", total_visitors: 0 }],
      service: "visitor",
      ...range,
    });
    expect(result.expectedReports).toBe(4);
    expect(result.submittedReports).toBe(1);
    expect(result.missingReports).toBe(3);
    expect(result.coveragePercent).toBe(25);
  });

  it("counts active accommodation obligations only", () => {
    const result = calculateCoverage({
      establishments,
      reports: [{ establishment_id: "stay", report_date: "2026-12-02", total_guest_nights: 4 }],
      service: "accommodation",
      ...range,
    });
    expect(result.expectedReports).toBe(4);
    expect(result.submittedReports).toBe(1);
    expect(result.missingReports).toBe(3);
  });

  it("creates both service obligations for a dual-mode establishment", () => {
    const visitor = calculateCoverage({ establishments, reports: [], service: "visitor", ...range });
    const accommodation = calculateCoverage({ establishments, reports: [], service: "accommodation", ...range });
    expect(visitor.eligibleEstablishmentIds).toContain("both");
    expect(accommodation.eligibleEstablishmentIds).toContain("both");
    expect(visitor.expectedReports).toBe(4);
    expect(accommodation.expectedReports).toBe(4);
  });

  it("does not inflate expected reports for inactive establishments", () => {
    const result = calculateCoverage({ establishments, reports: [], service: "visitor", ...range });
    expect(result.eligibleEstablishmentIds).not.toContain("closed");
    expect(result.expectedReports).toBe(4);
  });

  it("excludes non-applicable service reports from submitted coverage", () => {
    const result = calculateCoverage({
      establishments,
      reports: [{ establishment_id: "stay", report_date: "2026-12-01", total_visitors: 10 }],
      service: "visitor",
      ...range,
    });
    expect(result.submittedReports).toBe(0);
    expect(result.missingReports).toBe(4);
  });

  it("counts a valid late report by its report_date", () => {
    const result = calculateCoverage({
      establishments,
      reports: [{ establishment_id: "day", report_date: "2026-12-01", total_visitors: 8, created_at: "2026-12-10" }],
      service: "visitor",
      ...range,
    });
    expect(result.submittedReports).toBe(1);
    expect(result.missingReports).toBe(3);
  });

  it("excludes rows that are not submitted lifecycle states", () => {
    const result = calculateCoverage({
      establishments,
      reports: [
        { establishment_id: "day", report_date: "2026-12-01", total_visitors: 0, status: "draft" },
        { establishment_id: "day", report_date: "2026-12-02", total_visitors: 0, status: "submitted" },
      ],
      service: "visitor",
      ...range,
    });
    expect(result.submittedReports).toBe(1);
    expect(result.missingReports).toBe(3);
  });

  it("does not let post-cutoff rows satisfy an as-of coverage period", () => {
    const result = calculateCoverage({
      establishments,
      reports: [{ establishment_id: "day", report_date: "2026-12-03", total_visitors: 0, status: "submitted" }],
      service: "visitor",
      startDate: "2026-12-01",
      endDate: "2026-12-05",
      asOfDate: "2026-12-02",
    });
    expect(result.expectedReports).toBe(4);
    expect(result.submittedReports).toBe(0);
    expect(result.missingReports).toBe(4);
  });
});
