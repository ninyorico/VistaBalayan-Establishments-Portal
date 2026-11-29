import { useMemo, useState } from "react";
import { BarChart3, ClipboardCheck, Search, Star, TrendingUp, Trophy, Users, type LucideIcon } from "lucide-react";
import type { PerformanceClassification } from "../../../lib/performanceClassification";
import { classifyPerformance } from "../../../lib/performanceClassification";
import type { PerformanceScoreRow } from "../../../lib/establishmentPerformanceScores";
import type { ReportingMode } from "../../../lib/establishmentReportForms";
import { getEstablishmentReportingMode } from "../../../lib/establishmentReportForms";
import { useDominantAxisTableScroll } from "../../../hooks/useDominantAxisTableScroll";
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
};

const categoryLabels: Record<Category, string> = { daytour: "Day Tour", overnight: "Accommodation" };
const classificationLabels: Record<PerformanceClassification, string> = {
  HIGH: "High Volume", MODERATE: "Moderate Volume", LOW: "Low Volume", INSUFFICIENT_DATA: "Insufficient Data",
};
const segmentColors = ["#527CB0", "#9580B9", "#29846C", "#D49B42"];

export default function EstablishmentPerformanceDashboard({ periods, activePeriodKey, activePeriodLabel, comparisonLabel, performanceScores = [], comparisonEvidence = [], establishments = [] }: Props) {
  const [category, setCategory] = useState<Category>("daytour");
  const [query, setQuery] = useState("");
  const [eligibilityFilter, setEligibilityFilter] = useState<"ALL" | "ELIGIBLE" | "WITHHELD">("ALL");
  const [selectedScopeIds, setSelectedScopeIds] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const { horizontalRef } = useDominantAxisTableScroll();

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
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(rankedRows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = rankedRows.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const eligibleRows = rankedRows.filter((row) => row.score?.eligible && row.score?.score !== null);
  const averageScore = eligibleRows.length ? eligibleRows.reduce((sum, row) => sum + (row.score?.score || 0), 0) / eligibleRows.length : null;
  const averageRating = eligibleRows.length ? eligibleRows.reduce((sum, row) => sum + (row.score?.averageRating || 0), 0) / eligibleRows.length : null;
  const chartRows = eligibleRows.slice(0, 5);
  const withheldCount = scoreRows.filter((row) => !row.eligible).length;

  return (
    <section id="analytics-performance" className="analytics-performance-section analytics-neumorphic-section rounded-[2rem] p-4 sm:p-5 lg:p-6" aria-labelledby="establishment-performance-title">
      <div className="analytics-performance-heading">
        <div>
          <p className="analytics-section-kicker">Overall performance</p>
          <h3 id="establishment-performance-title">Tourism Establishment Performance Dashboard</h3>
          <p>Multidimensional assessment of tourism establishments in Balayan, Batangas. Scores are internal four-indicator evidence, not an official quality or profitability measure.</p>
        </div>
        <div className="analytics-service-tabs" role="tablist" aria-label="Performance service cohort">
          {(Object.keys(categoryLabels) as Category[]).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={category === item} onClick={() => { setCategory(item); setPage(0); }} className={category === item ? "is-active" : ""}>{categoryLabels[item]}</button>
          ))}
        </div>
      </div>

      <div className="analytics-performance-filterbar" aria-label="Performance dashboard filters">
        <label><span>Reporting period</span><select value="Yearly" disabled aria-label="Reporting period"><option>Yearly</option></select></label>
        <label><span>Year</span><select value={activePeriodKey.slice(0, 4)} disabled aria-label="Reporting year"><option>{activePeriodKey.slice(0, 4)}</option></select></label>
        <label className="analytics-performance-scope"><span>Establishment</span><details className="group relative">
          <summary>{selectedScopeIds.length === 0 ? "All establishments" : `${selectedScopeIds.length} selected`} <span aria-hidden="true">▾</span></summary>
          <div className="analytics-scope-menu">
            <label><input type="checkbox" checked={selectedScopeIds.length === 0} onChange={() => setSelectedScopeIds([])} /> All establishments</label>
            {categoryEstablishments.map((establishment) => <label key={establishment.id}><input type="checkbox" checked={selectedScopeIds.includes(establishment.id)} onChange={(event) => setSelectedScopeIds(event.target.checked ? [...selectedScopeIds, establishment.id] : selectedScopeIds.filter((id) => id !== establishment.id))} /> <span>{establishment.name}</span></label>)}
          </div>
        </details></label>
        <span className="analytics-effective-period">Effective period: {activePeriodLabel}</span>
      </div>

      <div className="analytics-performance-indicators" aria-label="Performance indicator weights">
        <Indicator label="Performance indicators" value="100%" helper="Total weight" emphasis />
        <Indicator label="Visitors" value="30%" helper="Volume" icon={Users} tone="blue" progress={30} />
        <Indicator label="Growth" value="20%" helper="Comparable period" icon={TrendingUp} tone="violet" progress={20} />
        <Indicator label="Rating" value="35%" helper="Eligible ratings" icon={Star} tone="teal" progress={35} />
        <Indicator label="Reporting" value="15%" helper="Completeness" icon={ClipboardCheck} tone="gold" progress={15} />
        <Indicator label="Overall performance score" value={averageScore === null ? "N/A" : averageScore.toFixed(2)} helper={`${eligibleRows.length} eligible`} icon={Trophy} tone="blue" progress={averageScore} emphasis />
      </div>

      <div className="analytics-ranking-shell">
        <div className="analytics-ranking-header">
          <div><h4>Overall Performance Ranking</h4><p className="sr-only">Rankings use the unchanged reference cohort; search and pagination do not renormalize scores.</p></div>
          <div className="analytics-ranking-tools">
            <label className="analytics-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder="Search establishment" aria-label="Search establishments" /></label>
            <select value={eligibilityFilter} onChange={(event) => { setEligibilityFilter(event.target.value as typeof eligibilityFilter); setPage(0); }} aria-label="Filter performance eligibility"><option value="ALL">All rows</option><option value="ELIGIBLE">Eligible only</option><option value="WITHHELD">Withheld only</option></select>
          </div>
        </div>
        <div ref={horizontalRef} className="analytics-ranking-scroll"><table><thead><tr>{["Rank", "Establishment", "Visitors", "Growth", "Rating (1-5)", "Reporting", "Score"].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{visibleRows.map((row) => { const score = row.score; return <tr key={`${row.id}-${category}`}><td><span className="analytics-rank-badge">{score?.rank ?? "-"}</span></td><td><strong>{row.name}</strong><small className="sr-only">{classificationLabels[row.classification]}</small></td><td>{row.visitorCount === null ? "N/A" : row.visitorCount.toLocaleString()}</td><td className={score?.currentVisitors != null && score?.previousVisitors != null && score.previousVisitors > 0 && score.currentVisitors >= score.previousVisitors ? "is-positive" : ""}>{score?.currentVisitors == null || score?.previousVisitors == null || score.previousVisitors <= 0 ? "N/A" : `${score.currentVisitors >= score.previousVisitors ? "+" : ""}${(((score.currentVisitors - score.previousVisitors) / score.previousVisitors) * 100).toFixed(1)}%`}</td><td>{score?.averageRating == null ? "N/A" : score.averageRating.toFixed(2)}</td><td>{score?.completenessScore == null ? "N/A" : `${score.completenessScore.toFixed(1)}%`}</td><td><span className={score?.score == null ? "analytics-withheld" : "analytics-score-value"}>{score?.score == null ? "Withheld" : score.score.toFixed(2)}</span></td></tr>; })}</tbody></table></div>
        {rankedRows.length === 0 && <p className="analytics-empty-row">No establishments match the selected filters.</p>}
        <div className="analytics-ranking-footer"><span>Showing {rankedRows.length === 0 ? 0 : safePage * pageSize + 1}-{Math.min((safePage + 1) * pageSize, rankedRows.length)} of {rankedRows.length}</span><div><button type="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={safePage === 0}>Previous</button><span>Page {safePage + 1} of {pageCount}</span><button type="button" onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} disabled={safePage >= pageCount - 1}>Next</button></div></div>
      </div>

      {eligibleRows.length > 0 && <div className="analytics-performance-lower">
        <div className="analytics-composition-card"><div className="analytics-card-title"><BarChart3 aria-hidden="true" /><div><h4>Weighted score composition</h4><p>Fixed 0-100 scale. Visitors (30), Growth (20), Rating (35), Reporting (15).</p></div></div><div className="analytics-composition-list">{chartRows.map((row) => { const score = row.score!; const parts = [score.volumeScore! * .3, score.growthScore! * .2, score.satisfactionScore! * .35, score.completenessScore! * .15]; return <div key={`bar-${row.id}`}><div className="analytics-composition-label"><span>{row.name}</span><strong>{score.score!.toFixed(2)}</strong></div><div className="analytics-score-bar">{parts.map((part, index) => <span key={index} style={{ width: `${part}%`, backgroundColor: segmentColors[index] }} title={`${part.toFixed(2)} weighted points`} />)}</div></div>; })}</div><div className="analytics-composition-legend">{["Visitors (30)", "Growth (20)", "Rating (35)", "Reporting (15)"].map((label, index) => <span key={label}><i style={{ backgroundColor: segmentColors[index] }} />{label}</span>)}</div></div>
        <PerformanceDecisionSupport scores={performanceScores} comparisonEvidence={comparisonEvidence} periodLabel={activePeriodLabel} comparisonLabel={comparisonLabel} category={category} />
      </div>}
      {eligibleRows.length === 0 && <div className="analytics-empty-score"><strong>No eligible composite score is available for this cohort and period.</strong><p>Scores are withheld when volume, comparable growth, eligible ratings, or reporting completeness is missing or unreliable. Individual indicators remain visible in the table.</p></div>}
    </section>
  );
}

function Indicator({ label, value, helper, icon: Icon, tone = "blue", progress, emphasis = false }: { label: string; value: string; helper: string; icon?: LucideIcon; tone?: "blue" | "violet" | "teal" | "gold"; progress?: number | null; emphasis?: boolean }) {
  return <div className={`analytics-indicator-card is-${tone}${emphasis ? " is-emphasis" : ""}`}>{Icon && <span className="analytics-indicator-icon"><Icon aria-hidden="true" /></span>}<div><span>{label}</span><strong>{value}</strong><small>{helper}</small>{progress != null && <span className="analytics-indicator-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} /></span>}</div></div>;
}
