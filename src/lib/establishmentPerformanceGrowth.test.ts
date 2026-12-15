import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import EstablishmentPerformanceDashboard, { formatVisitorChange } from "../app/components/vista/EstablishmentPerformanceDashboard";
import { buildPerformanceScores, type PerformanceScoreInput } from "./establishmentPerformanceScores";

const inputs: PerformanceScoreInput[] = [
  { id: "rise", name: "Rising Park", category: "daytour", currentVisitors: 1309, previousVisitors: 309, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 1, expectedReports: 1 },
  { id: "fall", name: "Falling Park", category: "daytour", currentVisitors: 20, previousVisitors: 70, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 1, expectedReports: 1 },
  { id: "missing", name: "New Park", category: "daytour", currentVisitors: 30, previousVisitors: null, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 1, expectedReports: 1 },
  { id: "zero", name: "Zero Baseline Park", category: "daytour", currentVisitors: 12, previousVisitors: 0, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 1, expectedReports: 1 },
];

function growthCell(html: string, name: string): string {
  const row = [...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g)].find((match) => match[1].includes(`<strong>${name}</strong>`));
  expect(row, `row for ${name}`).toBeDefined();
  return [...row![1].matchAll(/<td\b[^>]*>(.*?)<\/td>/g)][3][1];
}

function renderDashboard(scores = buildPerformanceScores(inputs)) {
  return renderToStaticMarkup(createElement(EstablishmentPerformanceDashboard, {
    periods: { active: inputs.map((input) => ({ id: input.id, name: input.name, serviceType: "visitor" as const, category: input.category, visitorCount: input.currentVisitors })) },
    activePeriodKey: "active", activePeriodLabel: "2026", comparisonLabel: "2025",
    performanceScores: scores,
    period: { type: "year", year: 2026, month: 0, quarter: 1, week: 1 },
    availableYears: [2025, 2026], onPeriodChange: () => {},
  }));
}

describe("Performance Dashboard Growth column", () => {
  it("labels accommodation check-in changes as guests", () => {
    expect(formatVisitorChange(120, 50, "overnight")).toBe("+70 guests");
    expect(formatVisitorChange(20, 70, "overnight")).toBe("-50 guests");
  });

  it("shows signed absolute visitor changes, not percentages", () => {
    const html = renderDashboard();
    expect(growthCell(html, "Rising Park")).toBe("+1,000 visitors");
    expect(growthCell(html, "Falling Park")).toBe("-50 visitors");
  });

  it("renders rank from the visible score order instead of stale row metadata", () => {
    const scores = buildPerformanceScores(inputs.map((input) => ({ ...input, averageRating: 4.5, ratingCount: 10, feedbackEligible: true })));
    const staleScores = scores.map((row) => row.id === "rise" ? { ...row, rank: 9 } : row);
    const html = renderDashboard(staleScores);
    const row = [...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/g)].find((match) => match[1].includes("Rising Park"));
    expect(row?.[1]).toContain('data-rank="1"');
  });

  it("shows N/A only when prior comparison evidence is absent", () => {
    const html = renderDashboard();
    expect(growthCell(html, "New Park")).toBe("N/A");
    expect(growthCell(html, "Zero Baseline Park")).toBe("+12 visitors");
  });

  it("ranks within the visible service category, not across day-tour and accommodation rows", () => {
    const rows = buildPerformanceScores([
      { ...inputs[0], category: "daytour", averageRating: 4.5, ratingCount: 10, feedbackEligible: true },
      { ...inputs[1], category: "daytour", averageRating: 4.5, ratingCount: 10, feedbackEligible: true },
      { ...inputs[2], category: "overnight", previousVisitors: 10, averageRating: 4.5, ratingCount: 10, feedbackEligible: true },
      { ...inputs[3], category: "overnight", previousVisitors: 10, averageRating: 4.5, ratingCount: 10, feedbackEligible: true },
    ]);
    const dayTourRows = rows.filter((row) => row.category === "daytour").sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    expect(dayTourRows[0].rank).toBe(1);
    expect(dayTourRows[1].rank).toBe(2);
    expect(rows.filter((row) => row.category === "overnight").every((row) => row.rank !== null)).toBe(true);
  });

  it("withholds composite score and rank when no report was submitted", () => {
    const [row] = buildPerformanceScores([{
      id: "unreported",
      name: "Unreported Resort",
      category: "daytour",
      currentVisitors: 120,
      previousVisitors: 100,
      averageRating: 4.5,
      ratingCount: 10,
      feedbackEligible: true,
      submittedReports: 0,
      expectedReports: 1,
    }]);
    expect(row.score).toBeNull();
    expect(row.rank).toBeNull();
    expect(row.eligible).toBe(false);
    expect(row.eligibilityReason).toContain("no submitted report for selected period");
  });
  it("preserves submitted-zero evidence for accommodation while withholding missing accommodation", () => {
    const rows = buildPerformanceScores([
      { id: "zero-overnight", name: "Zero Overnight Lodge", category: "overnight", currentVisitors: 0, previousVisitors: 0, averageRating: 4.5, ratingCount: 10, feedbackEligible: true, submittedReports: 1, expectedReports: 1 },
      { id: "missing-overnight", name: "Missing Overnight Lodge", category: "overnight", currentVisitors: null, previousVisitors: null, averageRating: 4.5, ratingCount: 10, feedbackEligible: true, submittedReports: 0, expectedReports: 1 },
    ]);
    expect(rows[0].submittedReports).toBe(1);
    expect(rows[0].currentVisitors).toBe(0);
    expect(rows[1].score).toBeNull();
    expect(rows[1].rank).toBeNull();
  });
});
