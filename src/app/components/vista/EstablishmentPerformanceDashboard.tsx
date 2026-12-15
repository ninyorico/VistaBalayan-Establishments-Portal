import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { PerformanceClassification } from "../../../lib/performanceClassification";
import { classifyPerformance } from "../../../lib/performanceClassification";
import type { PerformanceScoreRow } from "../../../lib/establishmentPerformanceScores";
import type { ReportingMode } from "../../../lib/establishmentReportForms";
import { getEstablishmentReportingMode } from "../../../lib/establishmentReportForms";
import { useDominantAxisTableScroll } from "../../../hooks/useDominantAxisTableScroll";
import { getReportWeekLabel, monthNames, type ReportPeriodSelection, type ReportPeriodType } from "../../../lib/reportPeriod";
import AnalyticsSkeleton from "../AnalyticsSkeleton";
import PerformanceDecisionSupport, { type PerformanceComparisonEvidence } from "./PerformanceDecisionSupport";

type Category = "daytour" | "overnight";
export type PerformanceInputWithMode = {
  id: string;
  name: string;
  serviceType: ReportingMode;
  category: Category;
  visitorCount: number | null;
  volumeClass?: PerformanceClassification;
};

type Props = {
  periods: Record<string, PerformanceInputWithMode[]>;
  activePeriodKey: string;
  activePeriodLabel: string;
  comparisonLabel: string;
  performanceScores?: PerformanceScoreRow[];
  comparisonEvidence?: PerformanceComparisonEvidence[];
  establishments?: { id: string; name: string; type?: string | null; reporting_mode?: ReportingMode | null; status?: string | null }[];
  period: ReportPeriodSelection;
  availableYears: number[];
  onPeriodChange: (period: ReportPeriodSelection) => void;
  loading?: boolean;
};

const categoryLabels: Record<Category, string> = { daytour: "Day Tour", overnight: "Accommodation" };
const classificationLabels: Record<PerformanceClassification, string> = {
  HIGH: "High Volume", MODERATE: "Moderate Volume", LOW: "Low Volume", INSUFFICIENT_DATA: "Insufficient Data",
};
export const formatVisitorChange = (current: number | null | undefined, previous: number | null | undefined, category: Category) => {
  if (current == null || previous == null) return "N/A";
  const change = current - previous;
  return `${change > 0 ? "+" : ""}${change.toLocaleString()} ${category === "daytour" ? "visitors" : "guests"}`;
};
export default function EstablishmentPerformanceDashboard({ periods, activePeriodKey, activePeriodLabel, comparisonLabel, performanceScores = [], comparisonEvidence = [], establishments = [], period, availableYears, onPeriodChange, loading = false }: Props) {
  const [category, setCategory] = useState<Category>("daytour");
  const [query, setQuery] = useState("");
  const [eligibilityFilter, setEligibilityFilter] = useState<"ALL" | "ELIGIBLE" | "WITHHELD">("ALL");
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([]);

  const { horizontalRef } = useDominantAxisTableScroll();
  const years = [...new Set([...availableYears, period.year])].sort((a, b) => b - a);
  const updatePeriod = (next: ReportPeriodSelection) => { onPeriodChange(next); };

  const categoryEstablishments = establishments
    .filter((establishment) => establishment.status === "active" && (getEstablishmentReportingMode(establishment) === (category === "daytour" ? "visitor" : "accommodation") || getEstablishmentReportingMode(establishment) === "both"))
    .sort((a, b) => a.name.localeCompare(b.name));
  const scopedIds = new Set(selectedScopeIds);
  const scopeMatches = (id: string) => selectedScopeIds.length === 0 || scopedIds.has(id);
  const categoryRows = (periods[activePeriodKey] || []).filter((row) => row.category === category && scopeMatches(row.id));
  const scoreRows = performanceScores.filter((row) => row.category === category && scopeMatches(row.id));
  const scoreById = new Map(scoreRows.map((row) => [row.id, row]));
  const result = useMemo(() => classifyPerformance(categoryRows), [categoryRows]);
  const rows = result.rows
    .map((row) => ({ ...row, score: scoreById.get(row.id) }))
    .filter((row) => row.name.toLowerCase().includes(query.toLowerCase().trim()))
    .filter((row) => eligibilityFilter === "ALL" || (eligibilityFilter === "ELIGIBLE" ? row.score?.eligible : !row.score?.eligible));
  const rankedRows = [...rows].sort((a, b) => (b.score?.score ?? -1) - (a.score?.score ?? -1) || a.name.localeCompare(b.name));

  const eligibleRows = rankedRows.filter((row) => row.score?.eligible && row.score?.score !== null);
  const displayedRankById = new Map(eligibleRows.map((row, index) => [row.id, index + 1]));

  return (
    <section id="analytics-performance" className="analytics-performance-section analytics-neumorphic-section rounded-[2rem] p-4 sm:p-5 lg:p-6" aria-labelledby="establishment-performance-title">
      <div className="analytics-performance-heading">
        <div>
          <p className="analytics-section-kicker">Overall performance</p>
          <h3 id="establishment-performance-title">Tourism Establishment Performance Dashboard</h3>
          <p>Multidimensional assessment of tourism establishments in Balayan, Batangas.</p>
        </div>
        <div className="analytics-service-tabs" role="tablist" aria-label="Performance service cohort">
          {(Object.keys(categoryLabels) as Category[]).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={category === item} onClick={() => setCategory(item)} className={category === item ? "is-active" : ""}>{categoryLabels[item]}</button>
          ))}
        </div>
      </div>

      <div className={`analytics-performance-filterbar period-${period.type}`} role="group" aria-label="Performance dashboard filters">
        <label><span>Reporting period</span><select value={period.type} onChange={(event) => updatePeriod({ ...period, type: event.target.value as ReportPeriodType })} aria-label="Performance reporting period"><option value="year">Yearly</option><option value="month">Monthly</option><option value="quarter">Quarterly</option><option value="week">Weekly</option><option value="custom">Custom range</option></select></label>
        <label><span>Year</span><select value={period.year} onChange={(event) => updatePeriod({ ...period, year: Number(event.target.value) })} aria-label="Performance reporting year">{years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
        {period.type === "month" && <label><span>Month</span><select value={period.month} onChange={(event) => updatePeriod({ ...period, month: Number(event.target.value) })} aria-label="Performance reporting month">{monthNames.map((month, index) => <option key={month} value={index}>{month}</option>)}</select></label>}
        {period.type === "quarter" && <label><span>Quarter</span><select value={period.quarter} onChange={(event) => updatePeriod({ ...period, quarter: Number(event.target.value) })} aria-label="Performance reporting quarter">{[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>Q{quarter}</option>)}</select></label>}
        {period.type === "week" && <label><span>Week</span><select value={period.week} onChange={(event) => updatePeriod({ ...period, week: Number(event.target.value) })} aria-label="Performance reporting week">{Array.from({ length: 53 }, (_, index) => index + 1).map((week) => <option key={week} value={week}>{getReportWeekLabel(period.year, week)}</option>)}</select></label>}
        {period.type === "custom" && <><label><span>From</span><input type="date" value={period.startDate || ""} onChange={(event) => updatePeriod({ ...period, startDate: event.target.value })} aria-label="Performance start date" /></label><label><span>To</span><input type="date" value={period.endDate || ""} onChange={(event) => updatePeriod({ ...period, endDate: event.target.value })} aria-label="Performance end date" /></label></>}
        <label className="analytics-performance-scope"><span>Establishment</span><details className="group relative">
          <summary>{selectedScopeIds.length === 0 ? "All establishments" : `${selectedScopeIds.length} selected`} <span aria-hidden="true">▾</span></summary>
          <div className="analytics-scope-menu">
            <label><input type="checkbox" checked={selectedScopeIds.length === 0} onChange={() => setSelectedScopeIds([])} /> All establishments</label>
            {categoryEstablishments.map((establishment) => <label key={establishment.id}><input type="checkbox" checked={selectedScopeIds.includes(establishment.id)} onChange={(event) => setSelectedScopeIds(event.target.checked ? [...selectedScopeIds, establishment.id] : selectedScopeIds.filter((id) => id !== establishment.id))} /> <span>{establishment.name}</span></label>)}
          </div>
        </details></label>
        <span className="analytics-effective-period">Effective period: {activePeriodLabel}</span>
      </div>

      <div className="analytics-ranking-shell">
        <div className="analytics-ranking-header">
          <div><h4>Overall Performance Ranking</h4><p className="sr-only">Scores use the unchanged reference cohort; displayed positions follow the active filters. Scroll the table to see all matching establishments.</p></div>
          <div className="analytics-ranking-tools">
            <label className="analytics-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search establishment" aria-label="Search establishments" /></label>
            <select value={eligibilityFilter} onChange={(event) => setEligibilityFilter(event.target.value as typeof eligibilityFilter)} aria-label="Filter performance eligibility"><option value="ALL">All rows</option><option value="ELIGIBLE">Eligible only</option><option value="WITHHELD">Withheld only</option></select>
          </div>
        </div>
        <div ref={horizontalRef} className="analytics-ranking-scroll analytics-loading-anchor" tabIndex={0} role="region" aria-label="Scroll performance ranking to see all rows" aria-busy={loading}>{loading && <AnalyticsSkeleton label="Establishment performance table" />}<table><colgroup><col style={{ width: "6%" }} /><col style={{ width: "22%" }} /><col span={5} style={{ width: "14.4%" }} /></colgroup><thead><tr>{["Rank", "Establishment", category === "daytour" ? "Visitors" : "Guest check-ins", "Change", "Rating (1-5)", "Reporting", "Score"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{rankedRows.map((row) => { const score = row.score; const displayRank = score?.eligible && score.score !== null ? displayedRankById.get(row.id) ?? null : null; return <tr key={`${row.id}-${category}`}><td>{displayRank === null ? <span className="analytics-unranked" aria-label="Unranked">—</span> : <span className="analytics-rank-badge" data-rank={displayRank <= 3 ? displayRank : undefined}>{displayRank}</span>}</td><td><strong>{row.name}</strong><small className="sr-only">{classificationLabels[row.classification]}</small></td><td>{row.visitorCount === null ? <><span>N/A</span><small className="block text-xs text-slate-500">Not Reported</small></> : <><span>{row.visitorCount.toLocaleString()}</span>{row.visitorCount === 0 && score?.submittedReports != null && score.submittedReports > 0 && <small className="block text-xs font-semibold text-emerald-700">{category === "daytour" ? "Submitted — Zero Visitors" : "Submitted — Zero Guest Check-ins"}</small>}</>}</td><td className={score?.currentVisitors != null && score?.previousVisitors != null && score.currentVisitors > score.previousVisitors ? "is-positive" : ""}>{formatVisitorChange(score?.currentVisitors, score?.previousVisitors, category)}</td><td>{score?.averageRating == null ? "N/A" : score.averageRating.toFixed(2)}</td><td>{score?.completenessScore == null ? "N/A" : `${score.completenessScore.toFixed(1)}%`}</td><td><span className={score?.score == null ? "analytics-withheld" : "analytics-score-value"}>{score?.score == null ? "Withheld" : score.score.toFixed(2)}</span></td></tr>; })}</tbody></table></div>
        {rankedRows.length === 0 && <p className="analytics-empty-row">No establishments match the selected filters.</p>}
        <div className="analytics-ranking-footer"><span>Showing {rankedRows.length} establishment{rankedRows.length === 1 ? "" : "s"}</span><span>Scroll the table to see all rows</span></div>
      </div>

      {eligibleRows.length > 0 && <div className="analytics-performance-lower">
        <PerformanceDecisionSupport scores={performanceScores} comparisonEvidence={comparisonEvidence} periodLabel={activePeriodLabel} comparisonLabel={comparisonLabel} category={category} dataLoading={loading} />
      </div>}
      {eligibleRows.length === 0 && <div className="analytics-empty-score"><strong>No eligible composite score is available for this cohort and period.</strong><p>Scores are withheld when volume, comparable growth, eligible ratings, or reporting completeness is missing or unreliable. Individual indicators remain visible in the table.</p></div>}
    </section>
  );
}
