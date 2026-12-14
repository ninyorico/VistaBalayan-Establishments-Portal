import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EstablishmentPerformanceDashboard from "../app/components/vista/EstablishmentPerformanceDashboard";
import PerformanceDecisionSupport from "../app/components/vista/PerformanceDecisionSupport";
import analyticsSource from "../app/pages/officer/Analytics.tsx?raw";
import { buildPerformanceScores } from "./establishmentPerformanceScores";

describe("performance loading boundary", () => {
  it("labels the fourth ranking column Change without a hard-coded comparison year", () => {
    const html = renderToStaticMarkup(<EstablishmentPerformanceDashboard
      periods={{}} activePeriodKey="2026-01-01:2026-12-31" activePeriodLabel="2026" comparisonLabel="Year 2025"
      period={{ type: "year", year: 2026, month: 0, quarter: 1, week: 1 }} availableYears={[2025, 2026]}
      onPeriodChange={() => {}}
    />);
    expect(html).toMatch(/<th scope="col">Change<\/th>/);
    expect(html).not.toContain("Change vs Year 2025");
    expect(html).not.toContain("Scores are internal four-indicator evidence, not an official quality or profitability measure.");
  });

  it("keeps filters and ranking tools interactive while masking only the table", () => {
    const html = renderToStaticMarkup(<EstablishmentPerformanceDashboard
      periods={{}} activePeriodKey="2026-01-01:2026-12-31" activePeriodLabel="2026" comparisonLabel="2025"
      period={{ type: "year", year: 2026, month: 0, quarter: 1, week: 1 }} availableYears={[2025, 2026]}
      onPeriodChange={() => {}} loading
    />);
    expect(html).toContain('aria-label="Performance reporting year"');
    expect(html).toContain('aria-label="Search establishments"');
    const tableStart = html.indexOf('class="analytics-ranking-scroll');
    const skeleton = html.indexOf('aria-label="Establishment performance table loading"');
    expect(tableStart).toBeGreaterThan(0);
    expect(skeleton).toBeGreaterThan(tableStart);
    expect(skeleton).toBeLessThan(html.indexOf('</table>', tableStart) + 150);
  });
  it("shows every ranked row with the name beside a narrow rank column without pagination", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({ id: `id-${index}`, name: `Resort ${index}`, category: "daytour" as const, serviceType: "visitor" as const, visitorCount: index + 1 }));
    const html = renderToStaticMarkup(<EstablishmentPerformanceDashboard
      periods={{ current: rows }} activePeriodKey="current" activePeriodLabel="2026" comparisonLabel="Year 2025"
      period={{ type: "year", year: 2026, month: 0, quarter: 1, week: 1 }} availableYears={[2025, 2026]}
      onPeriodChange={() => {}}
    />);
    expect(html).toContain('aria-label="Scroll performance ranking to see all rows"');
    expect(html).toContain('<colgroup><col style="width:6%"/><col style="width:22%"/>');
    expect(html).toContain("Resort 11");
    expect(html).not.toContain('>Previous</button>');
    expect(html).not.toContain('>Next</button>');
  });
  it("shows explicit submitted-zero and not-reported states", () => {
    const rows = [
      { id: "zero", name: "Kubo & Cove", category: "daytour" as const, serviceType: "visitor" as const, visitorCount: 0 },
      { id: "missing", name: "Missing Resort", category: "daytour" as const, serviceType: "visitor" as const, visitorCount: null },
    ];
    const scores = buildPerformanceScores([
      { id: "zero", name: "Kubo & Cove", category: "daytour", currentVisitors: 0, previousVisitors: 0, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 1, expectedReports: 1 },
      { id: "missing", name: "Missing Resort", category: "daytour", currentVisitors: null, previousVisitors: null, averageRating: null, ratingCount: 0, feedbackEligible: false, submittedReports: 0, expectedReports: 1 },
    ]);
    const html = renderToStaticMarkup(<EstablishmentPerformanceDashboard
      periods={{ current: rows }} activePeriodKey="current" activePeriodLabel="2026-12-12" comparisonLabel="2025-12-12"
      performanceScores={scores} establishments={[{ id: "zero", name: "Kubo & Cove", reporting_mode: "visitor", status: "active" }, { id: "missing", name: "Missing Resort", reporting_mode: "visitor", status: "active" }]}
      period={{ type: "custom", year: 2026, month: 11, quarter: 4, week: 50, startDate: "2026-12-12", endDate: "2026-12-12" }} availableYears={[2026]}
      onPeriodChange={() => {}}
    />);
    expect(html).toContain("Submitted — Zero Visitors");
    expect(html).toContain("Not Reported");
    expect(html).toContain(">0</span>");
    expect(html).toContain(">N/A</span>");
    expect(html).toContain('aria-label="Unranked"');
    expect(html).not.toContain('data-rank="1"');
  });
  it("visually emphasizes the evidence headline and action without altering their wording", () => {
    const html = renderToStaticMarkup(<PerformanceDecisionSupport scores={[]} comparisonEvidence={[]} periodLabel="2026" comparisonLabel="2025" category="daytour" />);
    expect(html).toContain('class="analytics-decision-headline"');
    expect(html).toContain('class="analytics-decision-action-text"');
  });
});

describe("trends comparison year", () => {
  it("orders the current period before the independent comparison year and never switches to comparison mode", () => {
    const panel = analyticsSource.slice(analyticsSource.indexOf('const panelFilter ='), analyticsSource.indexOf('const anomalyMarkers ='));
    expect(panel.indexOf('>Scope</p>')).toBeLessThan(panel.indexOf('>{section === "origins" ? "Period" : label}</p>'));
    expect(panel.indexOf('>{section === "origins" ? "Period" : label}</p>')).toBeLessThan(panel.indexOf('<ReportPeriodFilter'));
    expect(panel.indexOf('<ReportPeriodFilter')).toBeLessThan(panel.indexOf('>Compare with</p>'));
    expect(analyticsSource).toContain('aria-label="Select comparison year"');
    expect(panel).not.toContain('setCompareEnabled');
    expect(panel).not.toContain('comparison={section === "trends"');
    expect(panel).not.toContain('setAnalyticsPeriod((prior)');
    expect(analyticsSource.match(/getEffectiveComparisonRange\(analyticsPeriod, Number\(comparisonYear\)\)/g)?.length).toBe(2);
  });
});

describe("visitor origins table layout", () => {
  it("declares seven identically sized columns for the header and rows", () => {
    expect(analyticsSource.includes('<colgroup><col span={7} style={{ width: "calc(100% / 7)" }} /></colgroup>')).toBe(true);
  });
});
