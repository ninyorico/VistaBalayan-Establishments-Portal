import { useMemo, useState } from "react";
import { BarChart3, Search } from "lucide-react";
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
  const comparisonById = new Map(comparisonEvidence.filter((row) => row.category === category).map((row) => [row.id, row]));

  const chartRows = eligibleRows.slice(0, 10);

  return (
    <section id="analytics-performance" className="analytics-neumorphic-section space-y-5 rounded-[2rem] p-4 sm:p-5 lg:p-6" aria-labelledby="establishment-performance-title">
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#29846C]">Overall performance</p>
          <h3 id="establishment-performance-title" className="mt-1 text-xl font-semibold text-[#183153]">Tourism Establishment Performance Dashboard</h3>
          <p className="mt-1 max-w-3xl text-sm text-[#64748B]">Multidimensional assessment of tourism establishments in Balayan, Batangas. Scores are internal four-indicator evidence, not an official quality or profitability measure.</p>
          <p className="mt-2 text-xs font-medium text-[#64748B]">Effective period: {activePeriodLabel}. Day-tour and accommodation cohorts are assessed separately.</p>
        </div>
        <div className="inline-flex w-full rounded-lg border border-[#E2E8F0] bg-white p-1 sm:w-auto" role="tablist" aria-label="Performance service cohort">
          {(Object.keys(categoryLabels) as Category[]).map((item) => <button key={item} type="button" role="tab" aria-selected={category === item} onClick={() => setCategory(item)} className={`flex-1 rounded-md px-4 py-2 text-sm font-semibold sm:flex-none ${category === item ? "bg-[#183153] text-white" : "text-[#64748B] hover:text-[#183153]"}`}>{categoryLabels[item]}</button>)}
        </div>
      </div>

      <div className="rounded-lg border border-[#E2E8F0] bg-white p-3" aria-label="Performance dashboard filters">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#64748B]">Performance filters</p>
            <p className="mt-1 text-xs text-[#64748B]">Scope options match the active {categoryLabels[category]} cohort.</p>
          </div>
          <details className="group relative w-full sm:w-72">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#334155] [&::-webkit-details-marker]:hidden">
              <span className="truncate">{selectedScopeIds.length === 0 ? `All ${categoryLabels[category].toLowerCase()} establishments` : `${selectedScopeIds.length} establishment${selectedScopeIds.length === 1 ? "" : "s"} selected`}</span><span aria-hidden="true" className="ml-2 text-[#64748B] transition group-open:rotate-180">▾</span>
            </summary>
            <div className="absolute right-0 z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-[#E2E8F0] bg-white p-2 shadow-xl">
              <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm font-semibold text-[#183153] hover:bg-[#F8FAFC]"><input type="checkbox" checked={selectedScopeIds.length === 0} onChange={() => setSelectedScopeIds([])} /> All {categoryLabels[category].toLowerCase()} establishments</label>
              {categoryEstablishments.map((establishment) => <label key={establishment.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-[#334155] hover:bg-[#F8FAFC]"><input type="checkbox" checked={selectedScopeIds.includes(establishment.id)} onChange={(event) => setSelectedScopeIds(event.target.checked ? [...selectedScopeIds, establishment.id] : selectedScopeIds.filter((id) => id !== establishment.id))} /> <span className="truncate">{establishment.name}</span></label>)}
            </div>
          </details>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Average eligible score" value={averageScore === null ? "N/A" : averageScore.toFixed(2)} helper={`${eligibleRows.length} eligible`} />
        <Kpi label="Average eligible rating" value={averageRating === null ? "N/A" : `${averageRating.toFixed(2)} / 5`} helper="Establishment mean" />
        <Kpi label="Eligible / assessed" value={`${eligibleRows.length} / ${scoreRows.length}`} helper="Current cohort" />
        <Kpi label="Insufficient data" value={String(scoreRows.filter((row) => !row.eligible).length)} helper="Score withheld" />
      </div>

      <div className="analytics-weight-row grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Performance indicator weights">
        <Weight label="Visitors" value="30%" />
        <Weight label="Growth" value="20%" />
        <Weight label="Rating" value="35%" />
        <Weight label="Reporting" value="15%" />
      </div>

      <div className="analytics-table-shell rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-[#E2E8F0] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h4 className="font-semibold text-[#183153]">Overall Performance Ranking</h4><p className="text-xs text-[#64748B]">Rankings use the unchanged reference cohort; search and pagination do not renormalize scores.</p></div>
          <div className="flex flex-col gap-2 sm:flex-row"><label className="relative"><Search className="absolute left-2 top-2 h-3.5 w-3.5 text-[#64748B]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search establishment" aria-label="Search establishments" className="w-full rounded-md border border-[#E2E8F0] py-1.5 pl-8 pr-2 text-xs sm:w-44" /></label><select value={eligibilityFilter} onChange={(event) => setEligibilityFilter(event.target.value as typeof eligibilityFilter)} aria-label="Filter performance eligibility" className="rounded-md border border-[#E2E8F0] px-2 py-1.5 text-xs"><option value="ALL">All rows</option><option value="ELIGIBLE">Eligible only</option><option value="WITHHELD">Withheld only</option></select></div>
        </div>
        <div ref={horizontalRef} className="overflow-auto"><table className="w-full min-w-[48rem] text-left text-xs"><thead className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]"><tr>{["Rank / Establishment", "Visitors", "Growth", "Rating", "Reporting", "Score"].map((label) => <th key={label} className="px-3 py-2 font-semibold">{label}</th>)}</tr></thead><tbody className="divide-y divide-[#E2E8F0]">{visibleRows.map((row) => { const score = row.score; return <tr key={`${row.id}-${category}`} className="hover:bg-[#F8FAFC]"><td className="px-3 py-2"><div className="font-semibold text-[#183153]">{score?.rank ?? "Unranked"} · {row.name}</div><div className="mt-0.5 text-[#64748B]">{classificationLabels[row.classification]}</div></td><td className="px-3 py-2">{row.visitorCount === null ? "N/A" : row.visitorCount.toLocaleString()}</td><td className="px-3 py-2">{score?.growthScore === null || score?.growthScore === undefined ? "N/A" : `${(score.growthScore - 50).toFixed(1)}%`}</td><td className="px-3 py-2">{score?.averageRating == null ? "N/A" : `${score.averageRating.toFixed(2)} / 5`} <span className="text-[#64748B]">({score?.ratingCount ?? 0})</span></td><td className="px-3 py-2">{score?.completenessScore == null ? "N/A" : `${score.completenessScore.toFixed(1)}%`}</td><td className="px-3 py-2"><span className="font-bold text-[#183153]">{score?.score == null ? "Withheld" : score.score.toFixed(2)}</span></td></tr>; })}</tbody></table></div>
        <div className="flex items-center justify-between border-t border-[#E2E8F0] px-4 py-2 text-xs text-[#64748B]"><span>Showing {rankedRows.length === 0 ? 0 : safePage * pageSize + 1}-{Math.min((safePage + 1) * pageSize, rankedRows.length)} of {rankedRows.length}</span><div className="flex items-center gap-2"><button type="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={safePage === 0} className="rounded-md px-2 py-1 font-semibold text-[#183153] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40">Previous</button><span>Page {safePage + 1} of {pageCount}</span><button type="button" onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))} disabled={safePage >= pageCount - 1} className="rounded-md px-2 py-1 font-semibold text-[#183153] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40">Next</button></div></div>
      </div>

      {eligibleRows.length > 0 && <div className="analytics-performance-lower"><div className="analytics-composition-card rounded-2xl p-4"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-[#29846C]" /><h4 className="font-semibold text-[#183153]">Weighted score composition</h4></div><p className="mt-1 text-xs text-[#64748B]">Fixed 0–100 scale; segments are weighted points: volume 30, growth 20, satisfaction 35, reporting 15.</p><div className="mt-4 space-y-3">{chartRows.map((row) => { const score = row.score!; const parts = [score.volumeScore! * .3, score.growthScore! * .2, score.satisfactionScore! * .35, score.completenessScore! * .15]; return <div key={`bar-${row.id}`}><div className="mb-1 flex justify-between text-xs font-semibold text-[#334155]"><span>{row.name}</span><span>{score.score!.toFixed(2)}</span></div><div className="flex h-5 overflow-hidden rounded bg-[#E2E8F0]">{parts.map((part, index) => <span key={index} style={{ width: `${part}%`, backgroundColor: segmentColors[index] }} title={`${part.toFixed(2)} weighted points`} />)}</div></div>; })}</div><div className="mt-4 flex flex-wrap gap-3 text-[11px] text-[#64748B]">{["Volume (30)", "Growth (20)", "Satisfaction (35)", "Reporting (15)"].map((label, index) => <span key={label}><i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: segmentColors[index] }} />{label}</span>)}</div></div><PerformanceDecisionSupport scores={performanceScores} comparisonEvidence={comparisonEvidence} periodLabel={activePeriodLabel} comparisonLabel={comparisonLabel} category={category} /></div>}
      {eligibleRows.length === 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>No eligible composite score is available for this cohort and period.</strong><p className="mt-1">Scores are withheld when volume, comparable growth, eligible ratings, or reporting completeness is missing or unreliable. Individual indicators remain visible in the table.</p></div>}
    </section>
  );
}

function Kpi({ label, value, helper }: { label: string; value: string; helper: string }) { return <div className="rounded-lg border border-[#E2E8F0] bg-white p-3 shadow-sm"><p className="text-xs text-[#64748B]">{label}</p><p className="mt-2 text-xl font-bold text-[#183153]">{value}</p><p className="mt-1 text-[11px] text-[#64748B]">{helper}</p></div>; }

function Weight({ label, value }: { label: string; value: string }) { return <div className="analytics-weight-card flex items-center justify-between gap-2 rounded-lg px-3 py-2"><span>{label}</span><strong>{value}</strong></div>; }