import { useState, useEffect, useRef } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceDot,
  ResponsiveContainer,
} from "recharts";
import { CalendarDays, Globe2, MapPin, Plane, RefreshCw, TrendingDown, TrendingUp, Users } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { getEstablishmentReportingMode, type ReportingMode } from "../../../lib/establishmentReportForms";
import { formatResidencePlace, getCanonicalVisitorTotal } from "../../../lib/reporting";
import { aggregateMonthlyMetrics, coverageConfidence } from "../../../lib/tourismMetrics.js";
import DataState from "../../components/DataState";
import EstablishmentPerformanceDashboard, { type PerformanceInputWithMode } from "../../components/vista/EstablishmentPerformanceDashboard";
import type { PerformanceComparisonEvidence } from "../../components/vista/PerformanceDecisionSupport";
import { useDominantAxisTableScroll } from "../../../hooks/useDominantAxisTableScroll";
import { AiAnomalyCard, AiRecommendationCard, type AiDecisionSupport } from "../../components/vista/AiInsightsDesign";
import { MAX_AI_ITEMS } from "../../../lib/aiInsights";
import ReportPeriodFilter from "../../components/ReportPeriodFilter";
import AnalyticsSkeleton from "../../components/AnalyticsSkeleton";
import { getElapsedYearComparisonRanges, getReportPeriodRange, type ReportPeriodSelection } from "../../../lib/reportPeriod";
import { geminiService } from "../../../services/geminiService";
import { assignRecommendationsToAnomalies, deduplicateStandaloneRecommendations, isEvidenceBoundRecommendation, recommendationSupportsMetric, recommendationSupportsPeriod } from "../../../lib/aiRecommendationIntegrity";
import { selectTourismRecommendationStrategies } from "../../../lib/tourismRecommendationStrategies.js";
import { classifyFeedbackThemes, type FeedbackTheme } from "../../../lib/customerFeedbackThemes";
import { classifyFeedbackDecisionSegments } from "../../../lib/customerFeedbackDecisionSupport";
import { buildAnalyticsAnalysis, filterAnalyticsFindings, formatCoverage, type AnalyticsFinding, type AnalyticsPattern, type AnomalySeverity, type CoverageFilter, type AnalysisEstablishment, type AnalyticsCategory, type PeriodEvidence } from "../../../lib/analyticsAnalysis";
import { buildVisitorOriginMetrics, type OriginScope, type VisitorOriginMetric } from "../../../lib/visitorOriginMetrics";
import { buildPerformanceScores, type PerformanceScoreRow } from "../../../lib/establishmentPerformanceScores";
import { buildScopedSeasonalSeries, buildTrendBuckets, getTrendBucketKey, type ScopedSeasonalSeries } from "../../../lib/analyticsChartSeries";
import { calculateCoverage } from "../../../lib/reportingCoverage.js";

const AI_RULE_VERSION = "decision-support-v13";

interface AnalyticsData {
  seasonalData: ({ month: string; visitors: number | null; guestCheckIns: number | null; guestNights: number | null; comparisonVisitors?: number | null; comparisonGuestCheckIns?: number | null } & Record<string, string | number | null | undefined>)[];
  seasonalSeries: ScopedSeasonalSeries[];
  comparisonSeasonalSeries: ScopedSeasonalSeries[];
  comparisonAvailable: boolean;
  visitorOrigins: VisitorOriginMetric[];
  originSummary: ReturnType<typeof buildVisitorOriginMetrics>;
  performancePeriods: Record<string, PerformanceInputWithMode[]>;
  performanceScores: PerformanceScoreRow[];
  performanceComparisonEvidence: PerformanceComparisonEvidence[];
  peakSeason: { month: string; activity: number; visitors: number; guestCheckIns: number; growth: number };
  topOrigin: { location: string; percentage: number };
  growthRate: number | null;
  comparisonLabel: string;
  elapsedYearComparison: ElapsedYearComparisonSummary | null;
  originComparisonLabel: string;
  comparisonRankings: { name: string; current: number; comparison: number; change: number | null }[];
  customerFeedback: CustomerFeedbackRow[];
  feedbackThemes: FeedbackTheme[];
  feedbackCurrentSatisfaction: Record<string, number | null>;
  feedbackPriorSatisfaction: Record<string, number | null>;
  analysisRows: AnalysisEstablishment[];
  analysisFindings: AnalyticsFinding[];
  multipleDecline: ReturnType<typeof buildAnalyticsAnalysis>["multipleDecline"];
}

type Establishment = {
  id: string;
  name: string;
  type?: string | null;
  total_rooms?: number | null;
  reporting_mode?: ReportingMode | null;
  status?: string | null;
};

type CustomerFeedbackRow = {
  establishment_id: string;
  average_rating: number | null;
  rating_count: number;
  positive_rating_percentage: number | null;
  customer_satisfaction_score: number | null;
  feedback_eligibility: string;
};

type ElapsedCoverageSummary = {
  expectedReports: number | null;
  submittedReports: number | null;
  coveragePercent: number | null;
};

type ElapsedYearComparisonSummary = {
  selectedStartDate: string;
  selectedEndDate: string;
  comparisonStartDate: string;
  comparisonEndDate: string;
  selectedDays: number;
  comparisonDays: number;
  isElapsedComparison: boolean;
  dayTour: { selected: ElapsedCoverageSummary; comparison: ElapsedCoverageSummary };
  accommodation: { selected: ElapsedCoverageSummary; comparison: ElapsedCoverageSummary };
};

type AnalyticsDemoRatingRow = {
  establishment_id: string;
  service_category: "daytour" | "overnight";
  rating: number;
  reporting_year: number;
  simulation_label: string;
  is_simulated: boolean;
};

type AnalyticsDemoVisitorReport = {
  establishment_id: string;
  report_date: string;
  total_guests: number | null;
  total_visitors?: number | null;
  total_male?: number | null;
  total_female?: number | null;
  male_visitors?: number | null;
  female_visitors?: number | null;
  residence_type: string | null;
  place_of_residence: string | null;
  reporting_year: number;
  simulation_label: string;
  is_simulated: boolean;
};

type AnalyticsDemoAccommodationReport = {
  establishment_id: string;
  report_date: string;
  total_rooms: number | null;
  total_occupied_rooms: number | null;
  total_check_ins: number | null;
  total_guest_nights: number | null;
  reporting_year: number;
  simulation_label: string;
  is_simulated: boolean;
};

type ChartCalloutProps = {
  viewBox?: { x?: number; y?: number; cx?: number; cy?: number };
  title: "Peak" | "Drop";
  color: string;
  align?: "center" | "end";
};


function ChartCallout({ viewBox, title, color, align = "center" }: ChartCalloutProps) {
  const cx = Number(viewBox?.cx ?? viewBox?.x);
  const cy = Number(viewBox?.cy ?? viewBox?.y);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;

  return (
    <text
      className="analytics-chart-callout"
      x={align === "end" ? cx - 9 : cx}
      y={cy - 13}
      fill={color}
      fontSize={10}
      fontWeight={800}
      textAnchor={align === "end" ? "end" : "middle"}
      pointerEvents="none"
    >
      {title}
    </text>
  );
}

function ElapsedYearComparisonPanel({ summary }: { summary: ElapsedYearComparisonSummary | null }) {
  if (!summary) return null;
  const shortDate = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const metricValue = (value: number | null) => value == null ? "N/A" : value.toLocaleString();
  const coverageValue = (value: number | null) => value == null ? "N/A" : `${value.toFixed(1)}%`;
  const status = summary.isElapsedComparison
    ? "Incomplete year (YTD)"
    : summary.selectedDays === summary.comparisonDays
      ? "Completed years"
      : "Completed years — leap-day difference";
  const metrics = [
    { label: "Day-tour", current: summary.dayTour.selected, comparison: summary.dayTour.comparison },
    { label: "Accommodation", current: summary.accommodation.selected, comparison: summary.accommodation.comparison },
  ];
  return (
    <section className="relative mt-3 rounded-2xl border border-slate-200 bg-slate-50/80 px-2.5 py-2 shadow-sm sm:px-3" aria-label="Equivalent elapsed-year comparison">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className="text-sm font-semibold text-slate-900">Equivalent elapsed-year comparison</h4>
            <span className="text-[11px] font-semibold text-amber-800">• {status}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-600">{shortDate(summary.selectedStartDate)}–{shortDate(summary.selectedEndDate)}, {summary.selectedStartDate.slice(0, 4)} vs. {shortDate(summary.comparisonStartDate)}–{shortDate(summary.comparisonEndDate)}, {summary.comparisonStartDate.slice(0, 4)} <span className="whitespace-nowrap">| {summary.selectedDays} / {summary.comparisonDays} days</span></p>
        </div>
        <div className="grid grid-cols-1 gap-x-4 gap-y-1 text-[11px] text-slate-700 sm:grid-cols-2 lg:min-w-[430px]">
          {metrics.map((metric) => <div key={metric.label} className="whitespace-nowrap"><span className="font-semibold text-slate-600">{metric.label}:</span> {coverageValue(metric.current.coveragePercent)} vs. {coverageValue(metric.comparison.coveragePercent)}</div>)}
        </div>
        <details className="shrink-0 text-xs text-slate-700">
          <summary className="cursor-pointer rounded-lg px-2 py-1 font-semibold text-slate-700 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-violet-500">Details</summary>
          <div className="absolute right-2 top-full z-10 mt-1 w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-white p-2.5 shadow-lg ring-1 ring-slate-200" role="region" aria-label="Elapsed-year reporting details">
            <div className="grid gap-2 sm:grid-cols-2">
              {metrics.map((metric) => <div key={`${metric.label}-details`}><p className="font-semibold text-slate-800">{metric.label}</p><p>Selected {summary.selectedStartDate.slice(0, 4)}: <strong>{metricValue(metric.current.submittedReports)} / {metricValue(metric.current.expectedReports)}</strong> ({coverageValue(metric.current.coveragePercent)})</p><p>Comparison {summary.comparisonStartDate.slice(0, 4)}: <strong>{metricValue(metric.comparison.submittedReports)} / {metricValue(metric.comparison.expectedReports)}</strong> ({coverageValue(metric.comparison.coveragePercent)})</p></div>)}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">Coverage is submitted / expected required reports using eligible establishments, inclusive effective dates, and the same ranges used by chart totals. N/A means no reporting obligation was expected.</p>
          </div>
        </details>
      </div>
    </section>
  );
}


type VisitorReport = {
  establishment_id: string;
  report_date: string;
  total_guests: number | null;
  total_visitors?: number | null;
  total_male?: number | null;
  total_female?: number | null;
  male_visitors?: number | null;
  female_visitors?: number | null;
  residence_type: string | null;
  place_of_residence: string | null;
  establishments?: { name: string } | null;
};

type AccommodationReport = {
  establishment_id: string;
  report_date: string;
  total_rooms: number | null;
  total_occupied_rooms: number | null;
  total_check_ins: number | null;
  total_guest_nights: number | null;
  establishments?: { name: string } | null;
};

type ResidenceCategory = "THIS_PROVINCE" | "OTHER_PROVINCE" | "FOREIGN";

type AnalyticsAiAnomaly = {
  id: string;
  anomaly_type: string;
  severity: string;
  description: string;
  recommendation: string;
  establishments?: { name: string } | null;
  detected_at: string;
  is_resolved: boolean;
  input_snapshot?: Record<string, unknown> | null;
};

type AnalyticsAiInsight = {
  id: string;
  title: string;
  description: string;
  impact: string;
  category: string;
  recommended_action?: string;
  input_snapshot?: Record<string, unknown> | null;
};

const RESIDENCE_CATEGORIES: ResidenceCategory[] = ["THIS_PROVINCE", "OTHER_PROVINCE", "FOREIGN"];

const normalizeResidenceCategory = (record: VisitorReport): ResidenceCategory | null => {
  const residenceType = String(record.residence_type || "").trim().toUpperCase();
  if (RESIDENCE_CATEGORIES.includes(residenceType as ResidenceCategory)) {
    return residenceType as ResidenceCategory;
  }

  const searchText = `${record.residence_type || ""} ${record.place_of_residence || ""}`.toLowerCase();
  if (searchText.includes("foreign") || searchText.includes("international")) return "FOREIGN";
  if (searchText.includes("batangas") || searchText.includes("within") || searchText.includes("this province")) return "THIS_PROVINCE";
  if (searchText.includes("other") || searchText.includes("domestic") || searchText.includes("province") || searchText.includes("municipality")) return "OTHER_PROVINCE";
  return null;
};

const getSpecificOriginLabel = (record: VisitorReport, category: ResidenceCategory): string | null => {
  if (category === "THIS_PROVINCE") return "Batangas";
  const specificOrigin = formatResidencePlace(record.place_of_residence);
  return specificOrigin || null;
};

const monthLabel = (date: string) =>
  new Date(date).toLocaleString("default", { month: "short", year: "numeric" });

const seasonalTickLabel = (value: string, index: number) => {
  if (index % 2 === 0) return "";
  return String(value).split(" ")[0];
};

const performanceColors = ["#193364", "#0E5A72", "#D69A3A", "#E9C98A", "#6C9772", "#E65355"];

const monthKey = (date: string) => date.slice(0, 7);
const todayInManila = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const isFutureAnalyticsMonth = (month: string) => /^\d{4}-\d{2}$/.test(month) && month > todayInManila().slice(0, 7);

const percentChange = (current: number, previous: number) =>
  previous > 0 ? ((current - previous) / previous) * 100 : null;

const getAnalyticsYearRange = (year: string) => ({
  label: year,
  start: `${year}-01-01`,
  end: `${year}-12-31`,
});

const getEffectivePeriodRange = (period: ReportPeriodSelection) => {
  const range = getReportPeriodRange(period);
  const today = todayInManila();
  // Never present future dates as reported data. This applies to a current
  // year, quarter, month, week, or custom range—not only a current year.
  if (range.startDate <= today && range.endDate > today) {
    return { ...range, endDate: today };
  }
  return range;
};

const getComparisonPeriod = (period: ReportPeriodSelection, year: number): ReportPeriodSelection => {
  const currentRange = getEffectivePeriodRange(period);
  if (period.type !== "custom" && period.type !== "year") {
    const originalRange = getReportPeriodRange(period);
    const comparison = { ...period, year };
    if (currentRange.endDate !== originalRange.endDate) {
      return { ...comparison, endDate: `${year}-${currentRange.endDate.slice(5)}` };
    }
    return comparison;
  }
  if (period.type === "year") {
    const elapsed = getElapsedYearComparisonRanges(period.year, year, todayInManila());
    return { ...period, year, startDate: elapsed.comparison.startDate, endDate: elapsed.comparison.endDate };
  }
  const shift = (value: string | undefined) => value ? `${year}-${value.slice(5)}` : "";
  return { ...period, year, startDate: shift(period.startDate), endDate: shift(period.endDate) };
};

const getTrendPeriodLabel = (period: ReportPeriodSelection) => {
  if (period.type === "year") return String(period.year);
  if (period.type === "quarter") return `Q${period.quarter} ${period.year}`;
  if (period.type === "month") return `${new Date(2000, period.month, 1).toLocaleString("default", { month: "short" })} ${period.year}`;
  if (period.type === "week") return `Week ${period.week}, ${period.year}`;
  return "Custom range";
};

const getComparisonLabel = (period: ReportPeriodSelection, comparisonYear: string) =>
  period.type === "year" ? `Year ${comparisonYear}` : `${period.type === "quarter" ? `Q${period.quarter}` : period.type === "month" ? new Date(2000, period.month, 1).toLocaleString("default", { month: "short" }) : period.type === "week" ? `Week ${period.week}` : "Custom range"} ${comparisonYear}`;
const inclusiveDays = (startDate: string, endDate: string) => {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  return Number.isFinite(start) && Number.isFinite(end) && end >= start ? Math.floor((end - start) / 86400000) + 1 : 0;
};
const getEffectiveSelectedRange = (period: ReportPeriodSelection, comparisonYear?: number) => {
  if (period.type === "year" && Number.isFinite(comparisonYear)) {
    return getElapsedYearComparisonRanges(period.year, Number(comparisonYear), todayInManila()).selected;
  }
  return getEffectivePeriodRange(period);
};

const getEffectiveComparisonRange = (period: ReportPeriodSelection, year: number) => {
  if (period.type === "year") {
    return getElapsedYearComparisonRanges(period.year, year, todayInManila()).comparison;
  }
  const comparison = getComparisonPeriod(period, year);
  const range = getEffectivePeriodRange(comparison);
  const currentRange = getEffectivePeriodRange(period);
  const originalRange = getReportPeriodRange(period);
  if (period.type !== "custom" && currentRange.endDate !== originalRange.endDate) {
    return { ...range, endDate: `${year}-${currentRange.endDate.slice(5)}` };
  }
  return range;
};

const aiFindingMatchesPeriod = (anomaly: AnalyticsAiAnomaly, period: ReportPeriodSelection) => {
  const month = anomaly.input_snapshot?.current_month;
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) return true;
  if (isFutureAnalyticsMonth(month)) return false;
  const monthStart = `${month}-01`;
  const [year, monthNumber] = month.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
  const range = getReportPeriodRange(period);
  return monthStart <= range.endDate && monthEnd >= range.startDate;
};

const aiRecommendationMatchesPeriod = (insight: AnalyticsAiInsight, period: ReportPeriodSelection, comparisonYear: number) => {
  const snapshot = insight.input_snapshot || {};
  const month = snapshot.current_month;
  if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) {
    if (isFutureAnalyticsMonth(month)) return false;
    const monthStart = `${month}-01`;
    const [year, monthNumber] = month.split("-").map(Number);
    const monthEnd = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
    const range = getReportPeriodRange(period);
    if (!(monthStart <= range.endDate && monthEnd >= range.startDate)) return false;
  }
  const analysisPeriod = snapshot.analysis_period;
  if (analysisPeriod && typeof analysisPeriod === "object") {
    const saved = analysisPeriod as Record<string, unknown>;
    const savedStart = String(saved.selectedStartDate || saved.queryStart || "");
    const savedEnd = String(saved.selectedEndDate || saved.queryEnd || "");
    if (savedStart && savedEnd) {
      const range = getEffectiveSelectedRange(period, comparisonYear);
      // AI findings are period-specific. Overlap is insufficient because it
      // can keep a stale finding generated for another comparison year.
      if (savedStart !== range.startDate || savedEnd !== range.endDate) return false;
      const savedComparisonStart = String(saved.comparisonStartDate || "");
      const savedComparisonEnd = String(saved.comparisonEndDate || "");
      if (!savedComparisonStart || !savedComparisonEnd) return false;
      const comparisonRange = getEffectiveComparisonRange(period, comparisonYear);
      if (savedComparisonStart !== comparisonRange.startDate || savedComparisonEnd !== comparisonRange.endDate) return false;
    }
  }
  return true;
};

export default function Analytics() {
  const { horizontalRef: originsTableRef } = useDominantAxisTableScroll();
  const [data, setData] = useState<AnalyticsData>({
    seasonalData: [],
    seasonalSeries: [],
    comparisonSeasonalSeries: [],
    comparisonAvailable: false,
    visitorOrigins: [],
    originSummary: buildVisitorOriginMetrics([], { currentTotalVisitors: 0, previousTotalVisitors: 0 }),
    performancePeriods: {},
    performanceScores: [],
    performanceComparisonEvidence: [],
    peakSeason: { month: "", activity: 0, visitors: 0, guestCheckIns: 0, growth: 0 },
    topOrigin: { location: "", percentage: 0 },
    growthRate: null,
    comparisonLabel: "",
    elapsedYearComparison: null,
    originComparisonLabel: "",
    comparisonRankings: [],
    customerFeedback: [],
    feedbackThemes: [],
    feedbackCurrentSatisfaction: {},
    feedbackPriorSatisfaction: {},
    analysisRows: [],
    analysisFindings: [],
    multipleDecline: {
      daytour: { eligibleEstablishments: 0, affectedEstablishments: 0, stableEstablishments: 0, increasingEstablishments: 0, insufficientEstablishments: 0, affectedPercentage: null, combinedDecrease: 0 },
      overnight: { eligibleEstablishments: 0, affectedEstablishments: 0, stableEstablishments: 0, increasingEstablishments: 0, insufficientEstablishments: 0, affectedPercentage: null, combinedDecrease: 0 },
    },
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busySections, setBusySections] = useState({ trends: false, origins: false, performance: false });
  const requestRef = useRef(0);
  const markSectionBusy = (section: keyof typeof busySections) => {
    requestRef.current += 1;
    setBusySections((previous) => ({ ...previous, [section]: true }));
  };
  const hasLoadedRef = useRef(false);
  const currentDate = new Date();
  const [analyticsPeriod, setAnalyticsPeriod] = useState<ReportPeriodSelection>({ type: "year", year: currentDate.getFullYear(), month: currentDate.getMonth(), quarter: Math.floor(currentDate.getMonth() / 3) + 1, week: 1 });
  const [originPeriod, setOriginPeriod] = useState<ReportPeriodSelection>({ type: "year", year: currentDate.getFullYear(), month: currentDate.getMonth(), quarter: Math.floor(currentDate.getMonth() / 3) + 1, week: 1 });
  const [performancePeriod, setPerformancePeriod] = useState<ReportPeriodSelection>({ type: "year", year: currentDate.getFullYear(), month: currentDate.getMonth(), quarter: Math.floor(currentDate.getMonth() / 3) + 1, week: 1 });
  const selectedYear = String(analyticsPeriod.year);
  const [comparisonYear, setComparisonYear] = useState(String(currentDate.getFullYear() - 1));
  const [aiAnomalies, setAiAnomalies] = useState<AnalyticsAiAnomaly[]>([]);
  const [aiInsights, setAiInsights] = useState<AnalyticsAiInsight[]>([]);
  const [refreshingAi, setRefreshingAi] = useState(false);
  const [aiRefreshError, setAiRefreshError] = useState<string | null>(null);
  const [feedbackSort, setFeedbackSort] = useState<"satisfaction" | "rating" | "positive" | "count">("satisfaction");
  const [selectedEstablishmentIds, setSelectedEstablishmentIds] = useState<string[]>([]);
  const [originEstablishmentIds, setOriginEstablishmentIds] = useState<string[]>([]);
  const selectedEstablishmentId = selectedEstablishmentIds.length === 1 ? selectedEstablishmentIds[0] : "";
  const [availableEstablishments, setAvailableEstablishments] = useState<Establishment[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([currentDate.getFullYear() - 2, currentDate.getFullYear() - 1, currentDate.getFullYear()]);
  const [analysisPattern, setAnalysisPattern] = useState<AnalyticsPattern>("all");
  const [originScopeFilter, setOriginScopeFilter] = useState<OriginScope | "ALL">("ALL");
  const [originPage, setOriginPage] = useState(0);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);


  useEffect(() => {
    // Scope checkboxes can be clicked in quick succession. Debounce the
    // expensive Supabase fan-out so the page does not reload once per click.
    const timer = window.setTimeout(() => {
      const request = fetchAnalytics();
      const requestId = requestRef.current;
      void request.catch((error) => {
        console.error("Unable to load analytics:", error);
        if (requestId === requestRef.current) {
          setBusySections({ trends: false, origins: false, performance: false });
          setRefreshing(false);
          setLoading(false);
        }
      });
    }, hasLoadedRef.current ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [analyticsPeriod, originPeriod, performancePeriod, comparisonYear, selectedEstablishmentIds, originEstablishmentIds]);

  const fetchAnalytics = async () => {
    const requestId = ++requestRef.current;
    if (hasLoadedRef.current) {
      // Keep the current dashboard visible while a filter refreshes instead
      // of replacing the whole page with the loading state.
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    const selectedRange = getEffectiveSelectedRange(analyticsPeriod, Number(comparisonYear));
    const comparisonRange = getEffectiveComparisonRange(analyticsPeriod, Number(comparisonYear));
    const originRange = getEffectivePeriodRange(originPeriod);
    const originComparisonRange = getEffectiveComparisonRange(originPeriod, originPeriod.year - 1);
    const performanceRange = getEffectivePeriodRange(performancePeriod);
    const performanceComparisonRange = getEffectiveComparisonRange(performancePeriod, performancePeriod.year - 1);
    const sameRange = (a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }) => a.startDate === b.startDate && a.endDate === b.endDate;

    const fetchAllReports = async (
      table: "visitor_reports" | "accommodation_reports",
      select: string,
      range = selectedRange,
    ) => {
      const pageSize = 1000;
      const allRows: Record<string, unknown>[] = [];

      for (let page = 0; ; page += 1) {
        let query = supabase
          .from(table)
          .select(select)
          .in("status", ["pending", "submitted", "validated", "approved"])
          .gte("report_date", range.startDate)
          .lte("report_date", range.endDate)
          .order("report_date", { ascending: true });
        const { data, error } = await query.range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) return { data: null, error };
        allRows.push(...((data || []) as unknown as Record<string, unknown>[]));
        if (!data || data.length < pageSize) break;
      }

      return { data: allRows, error: null };
    };

    const fetchAllFeedbackRows = async (
      table: "establishment_rating_reviews" | "establishment_rating_period_summaries",
      select: string,
      orderColumn: "created_at" | "period_start",
    ) => {
      const pageSize = 1000;
      const allRows: Record<string, unknown>[] = [];
      for (let page = 0; ; page += 1) {
        let query = supabase
          .from(table)
          .select(select)
          .order(orderColumn, { ascending: true });
        const { data, error } = await query.range(page * pageSize, (page + 1) * pageSize - 1);
        if (error) return { data: null, error };
        allRows.push(...((data || []) as unknown as Record<string, unknown>[]));
        if (!data || data.length < pageSize) break;
      }
      return { data: allRows, error: null };
    };

    const fetchAvailableReportYears = async () => {
      const years = new Set<number>();
      for (const table of ["visitor_reports", "accommodation_reports"] as const) {
        for (let page = 0; ; page += 1) {
          const { data, error } = await supabase
            .from(table)
            .select("report_date")
            .in("status", ["pending", "submitted", "validated", "approved"])
            .order("report_date", { ascending: true })
            .range(page * 1000, (page + 1) * 1000 - 1);
          if (error) return [];
          (data || []).forEach((row) => {
            const year = Number(String(row.report_date || "").slice(0, 4));
            if (Number.isInteger(year) && year > 1900) years.add(year);
          });
          if (!data || data.length < 1000) break;
        }
      }
      return [...years].sort((a, b) => a - b);
    };

    const aiAnomalyQuery = supabase
      .from("ai_anomalies_cache")
      .select("id,establishment_id,anomaly_type,severity,description,recommendation,detected_at,is_resolved,input_snapshot,establishments(name)")
      .eq("status", "active")
      .eq("is_resolved", false)
      .order("detected_at", { ascending: false })
      .limit(MAX_AI_ITEMS);
    const scopedAiAnomalyQuery = selectedEstablishmentIds.length ? aiAnomalyQuery.in("establishment_id", selectedEstablishmentIds) : aiAnomalyQuery.is("establishment_id", null);
    const aiInsightQuery = supabase
      .from("ai_recommendations")
      .select("id,establishment_id,title,description,impact,category,recommended_action,input_snapshot")
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(MAX_AI_ITEMS);
    const scopedAiInsightQuery = selectedEstablishmentIds.length ? aiInsightQuery.in("establishment_id", selectedEstablishmentIds) : aiInsightQuery.is("establishment_id", null);
    const feedbackSummaryQuery = supabase.from("establishment_rating_summaries").select("establishment_id,average_rating,rating_count,positive_rating_percentage,customer_satisfaction_score,feedback_eligibility");
    const demoRatingQuery = supabase.from("analytics_demo_ratings").select("establishment_id,service_category,rating,reporting_year,simulation_label,is_simulated").eq("reporting_year", performancePeriod.year);
    const demoVisitorQuery = supabase.from("analytics_demo_visitor_reports").select("establishment_id,report_date,total_guests,residence_type,place_of_residence,reporting_year,simulation_label,is_simulated").eq("is_simulated", true).gte("report_date", performanceRange.startDate).lte("report_date", performanceRange.endDate);
    const demoComparisonVisitorQuery = supabase.from("analytics_demo_visitor_reports").select("establishment_id,report_date,total_guests,residence_type,place_of_residence,reporting_year,simulation_label,is_simulated").eq("is_simulated", true).gte("report_date", performanceComparisonRange.startDate).lte("report_date", performanceComparisonRange.endDate);
    const demoAccommodationQuery = supabase.from("analytics_demo_accommodation_reports").select("establishment_id,report_date,total_rooms,total_occupied_rooms,total_check_ins,total_guest_nights,reporting_year,simulation_label,is_simulated").eq("is_simulated", true).gte("report_date", performanceRange.startDate).lte("report_date", performanceRange.endDate);
    const demoComparisonAccommodationQuery = supabase.from("analytics_demo_accommodation_reports").select("establishment_id,report_date,total_check_ins,reporting_year,simulation_label,is_simulated").eq("is_simulated", true).gte("report_date", performanceComparisonRange.startDate).lte("report_date", performanceComparisonRange.endDate);

      const [
      { data: establishmentData, error: establishmentError },
      visitorResult,
      accommodationResult,
      comparisonVisitorResult,
      comparisonAccommodationResult,
      aiAnomalyResult,
      aiInsightResult,
      feedbackSummaryResult,
      demoRatingResult,
      demoVisitorResult,
      demoComparisonVisitorResult,
      demoAccommodationResult,
      demoComparisonAccommodationResult,
    ] = await Promise.all([
      supabase
        .from("establishments")
        .select("id,name,type,total_rooms,reporting_mode,status"),
      fetchAllReports(
        "visitor_reports",
        `
          establishment_id,
          report_date,
          total_guests,
          total_visitors,
          total_male,
          total_female,
          male_visitors,
          female_visitors,
          residence_type,
          place_of_residence,
          establishments (name)
        `,
      ),
      fetchAllReports(
        "accommodation_reports",
        `
          establishment_id,
          report_date,
          total_rooms,
          total_occupied_rooms,
          total_check_ins,
          total_guest_nights,
          establishments (name)
        `,
      ),
      fetchAllReports("visitor_reports", `establishment_id, report_date, total_guests, total_visitors, total_male, total_female, male_visitors, female_visitors, residence_type, place_of_residence`, comparisonRange),
      fetchAllReports("accommodation_reports", `establishment_id, report_date, total_check_ins`, comparisonRange),
      scopedAiAnomalyQuery,
      scopedAiInsightQuery,
      feedbackSummaryQuery,
      demoRatingQuery,
      demoVisitorQuery,
      demoComparisonVisitorQuery,
      demoAccommodationQuery,
      demoComparisonAccommodationQuery,
    ]);
    const [originVisitorResult, originComparisonResult, performanceVisitorResult, performanceAccommodationResult, performancePriorVisitorResult, performancePriorAccommodationResult] = await Promise.all([
      sameRange(originRange, selectedRange) ? visitorResult : fetchAllReports("visitor_reports", "establishment_id, report_date, total_guests, total_visitors, total_male, total_female, male_visitors, female_visitors, residence_type, place_of_residence", originRange),
      sameRange(originComparisonRange, comparisonRange) ? comparisonVisitorResult : fetchAllReports("visitor_reports", "establishment_id, report_date, total_guests, total_visitors, total_male, total_female, male_visitors, female_visitors, residence_type, place_of_residence", originComparisonRange),
      sameRange(performanceRange, selectedRange) ? visitorResult : fetchAllReports("visitor_reports", "establishment_id, report_date, total_guests, total_visitors, total_male, total_female, male_visitors, female_visitors", performanceRange),
      sameRange(performanceRange, selectedRange) ? accommodationResult : fetchAllReports("accommodation_reports", "establishment_id, report_date, total_rooms, total_occupied_rooms, total_check_ins, total_guest_nights", performanceRange),
      sameRange(performanceComparisonRange, comparisonRange) ? comparisonVisitorResult : fetchAllReports("visitor_reports", "establishment_id, report_date, total_guests, total_visitors, total_male, total_female, male_visitors, female_visitors", performanceComparisonRange),
      sameRange(performanceComparisonRange, comparisonRange) ? comparisonAccommodationResult : fetchAllReports("accommodation_reports", "establishment_id, report_date, total_check_ins", performanceComparisonRange),
    ]);
    for (const [section, result] of [["Origins", originVisitorResult], ["Origins comparison", originComparisonResult], ["Performance visitors", performanceVisitorResult], ["Performance accommodation", performanceAccommodationResult], ["Performance comparison visitors", performancePriorVisitorResult], ["Performance comparison accommodation", performancePriorAccommodationResult]] as const) {
      if (result.error) console.error(`Error fetching ${section} analytics:`, result.error);
    }
    if (requestId !== requestRef.current) return;

    const currentRuleAnomalies = (aiAnomalyResult.data || []).filter((row) => row.input_snapshot?.rule_version === AI_RULE_VERSION);
    const currentRuleInsights = (aiInsightResult.data || []).filter((row) => row.input_snapshot?.rule_version === AI_RULE_VERSION);
    const periodAnomalies = currentRuleAnomalies
      .map((anomaly) => ({
        ...anomaly,
        establishments: Array.isArray(anomaly.establishments) ? anomaly.establishments[0] || null : anomaly.establishments,
      }))
      .filter((anomaly) => aiFindingMatchesPeriod(anomaly as AnalyticsAiAnomaly, analyticsPeriod)) as AnalyticsAiAnomaly[];
    setAiAnomalies(periodAnomalies);
    setAiInsights(currentRuleInsights as AnalyticsAiInsight[]);

    const { data: visitorData, error: visitorError } = visitorResult;
    const { data: accommodationData, error: accError } = accommodationResult;

    if (establishmentError) console.error("Error fetching establishments:", establishmentError);
    if (visitorError) console.error("Error fetching visitor data:", visitorError);
    if (accError) console.error("Error fetching accommodation data:", accError);

    const establishments = (establishmentData || []) as Establishment[];
    setAvailableEstablishments(establishments);
    const allVisitors = (visitorData || []) as unknown as VisitorReport[];
    const allAccommodations = (accommodationData || []) as unknown as AccommodationReport[];
    const loadedYears = new Set<number>([performancePeriod.year, Number(comparisonYear), originPeriod.year, analyticsPeriod.year]);
    [...allVisitors, ...allAccommodations].forEach((row) => {
      const year = Number(String(row.report_date || "").slice(0, 4));
      if (Number.isInteger(year) && year > 1900) loadedYears.add(year);
    });
    setAvailableYears([...loadedYears].sort((a, b) => a - b));
    const scopeRows = <T extends { establishment_id: string }>(rows: T[], ids: string[]) => ids.length === 0 ? rows : rows.filter((row) => ids.includes(row.establishment_id));
    const visitors = scopeRows(allVisitors, selectedEstablishmentIds);
    const accommodations = scopeRows(allAccommodations, selectedEstablishmentIds);
    const demoVisitors = (demoVisitorResult.data || []) as unknown as AnalyticsDemoVisitorReport[];
    const demoComparisonVisitors = (demoComparisonVisitorResult.data || []) as unknown as AnalyticsDemoVisitorReport[];
    const demoAccommodations = (demoAccommodationResult.data || []) as unknown as AnalyticsDemoAccommodationReport[];
    const demoComparisonAccommodations = (demoComparisonAccommodationResult.data || []) as unknown as AnalyticsDemoAccommodationReport[];
    const performanceVisitors: VisitorReport[] = [...((performanceVisitorResult.data || []) as unknown as VisitorReport[]), ...demoVisitors];
    const performanceComparisonVisitors: VisitorReport[] = [...((performancePriorVisitorResult.data || []) as unknown as VisitorReport[]), ...demoComparisonVisitors];
    const performanceAccommodations: AccommodationReport[] = [...((performanceAccommodationResult.data || []) as unknown as AccommodationReport[]), ...demoAccommodations];
    const performanceComparisonAccommodations: AccommodationReport[] = [...((performancePriorAccommodationResult.data || []) as unknown as AccommodationReport[]), ...demoComparisonAccommodations];
    const comparisonVisitors = scopeRows((comparisonVisitorResult.data || []) as unknown as VisitorReport[], selectedEstablishmentIds);
    const comparisonAccommodations = scopeRows((comparisonAccommodationResult.data || []) as unknown as AccommodationReport[], selectedEstablishmentIds);
    const elapsedYearComparison = analyticsPeriod.type === "year" ? getElapsedYearComparisonRanges(analyticsPeriod.year, Number(comparisonYear), todayInManila()) : null;
    const coverageSummary = (establishmentRows: Establishment[], reports: Array<{ establishment_id: string; report_date: string }>, startDate: string, endDate: string, service: "visitor" | "accommodation"): ElapsedCoverageSummary => {
      const coverage = calculateCoverage({ establishments: establishmentRows, reports, startDate, endDate, service });
      const hasObligations = coverage.eligibleEstablishmentCount > 0;
      return {
        expectedReports: hasObligations ? coverage.expectedReports : null,
        submittedReports: hasObligations ? coverage.submittedReports : null,
        coveragePercent: hasObligations ? coverage.coveragePercent : null,
      };
    };
    const elapsedYearSummary: ElapsedYearComparisonSummary | null = elapsedYearComparison ? {
      selectedStartDate: selectedRange.startDate,
      selectedEndDate: selectedRange.endDate,
      comparisonStartDate: comparisonRange.startDate,
      comparisonEndDate: comparisonRange.endDate,
      selectedDays: inclusiveDays(selectedRange.startDate, selectedRange.endDate),
      comparisonDays: inclusiveDays(comparisonRange.startDate, comparisonRange.endDate),
      isElapsedComparison: elapsedYearComparison.isElapsedComparison,
      dayTour: {
        selected: coverageSummary(establishments.filter((item) => selectedEstablishmentIds.length === 0 || selectedEstablishmentIds.includes(item.id)), visitors, selectedRange.startDate, selectedRange.endDate, "visitor"),
        comparison: coverageSummary(establishments.filter((item) => selectedEstablishmentIds.length === 0 || selectedEstablishmentIds.includes(item.id)), comparisonVisitors, comparisonRange.startDate, comparisonRange.endDate, "visitor"),
      },
      accommodation: {
        selected: coverageSummary(establishments.filter((item) => selectedEstablishmentIds.length === 0 || selectedEstablishmentIds.includes(item.id)), accommodations, selectedRange.startDate, selectedRange.endDate, "accommodation"),
        comparison: coverageSummary(establishments.filter((item) => selectedEstablishmentIds.length === 0 || selectedEstablishmentIds.includes(item.id)), comparisonAccommodations, comparisonRange.startDate, comparisonRange.endDate, "accommodation"),
      },
    } : null;
    const currentVisitorTotals = new Map<string, number>();
    visitors.forEach((item) => currentVisitorTotals.set(item.establishment_id, (currentVisitorTotals.get(item.establishment_id) || 0) + getCanonicalVisitorTotal(item)));
    const comparisonVisitorTotals = new Map<string, number>();
    comparisonVisitors.forEach((item) => comparisonVisitorTotals.set(item.establishment_id, (comparisonVisitorTotals.get(item.establishment_id) || 0) + getCanonicalVisitorTotal(item)));
    const comparisonRankings = establishments.map((establishment) => {
      const current = currentVisitorTotals.get(establishment.id) || 0;
      const comparison = comparisonVisitorTotals.get(establishment.id) || 0;
      return { name: establishment.name, current, comparison, change: percentChange(current, comparison) };
    }).sort((a, b) => b.current - a.current).slice(0, 10);

    const performancePeriods: Record<string, PerformanceInputWithMode[]> = {};
    const performancePeriodKeys = Array.from(new Set([
      ...performanceVisitors.map((item) => monthKey(item.report_date)),
      ...performanceAccommodations.map((item) => monthKey(item.report_date)),
    ])).sort();
    performancePeriodKeys.forEach((periodKey) => {
      const visitorTotals = new Map<string, number>();
      const visitorReportIds = new Set<string>();
      performanceVisitors.filter((item) => monthKey(item.report_date) === periodKey).forEach((item) => {
        const current = visitorTotals.get(item.establishment_id) || 0;
        visitorTotals.set(item.establishment_id, current + getCanonicalVisitorTotal(item));
        visitorReportIds.add(item.establishment_id);
      });
      const overnightTotals = new Map<string, number>();
      const overnightReportIds = new Set<string>();
      performanceAccommodations.filter((item) => monthKey(item.report_date) === periodKey).forEach((item) => {
        const current = overnightTotals.get(item.establishment_id) || 0;
        overnightTotals.set(item.establishment_id, current + (item.total_check_ins ?? 0));
        overnightReportIds.add(item.establishment_id);
      });
      performancePeriods[periodKey] = establishments.flatMap((establishment) => {
        const mode = getEstablishmentReportingMode(establishment);
        const rows: PerformanceInputWithMode[] = [];
        if (mode === "visitor" || mode === "both") rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "daytour", visitorCount: visitorReportIds.has(establishment.id) ? visitorTotals.get(establishment.id) || 0 : null });
        if (mode === "accommodation" || mode === "both") rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "overnight", visitorCount: overnightReportIds.has(establishment.id) ? overnightTotals.get(establishment.id) || 0 : null });
        return rows;
      });
    });

    const performanceYearKeys = Array.from(new Set(performancePeriodKeys.map((periodKey) => periodKey.slice(0, 4))));
    performanceYearKeys.forEach((performanceYear) => {
      const visitorTotals = new Map<string, number>();
      const visitorReportIds = new Set<string>();
      performanceVisitors.filter((item) => item.report_date.startsWith(`${performanceYear}-`)).forEach((item) => {
        const current = visitorTotals.get(item.establishment_id) || 0;
        visitorTotals.set(item.establishment_id, current + getCanonicalVisitorTotal(item));
        visitorReportIds.add(item.establishment_id);
      });
      const overnightTotals = new Map<string, number>();
      const overnightReportIds = new Set<string>();
      performanceAccommodations.filter((item) => item.report_date.startsWith(`${performanceYear}-`)).forEach((item) => {
        const current = overnightTotals.get(item.establishment_id) || 0;
        overnightTotals.set(item.establishment_id, current + (item.total_check_ins ?? 0));
        overnightReportIds.add(item.establishment_id);
      });
      performancePeriods[`${performanceYear}-FULL_YEAR`] = establishments.flatMap((establishment) => {
        const mode = getEstablishmentReportingMode(establishment);
        const rows: PerformanceInputWithMode[] = [];
        if (mode === "visitor" || mode === "both") rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "daytour", visitorCount: visitorReportIds.has(establishment.id) ? visitorTotals.get(establishment.id) || 0 : null });
        if (mode === "accommodation" || mode === "both") rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "overnight", visitorCount: overnightReportIds.has(establishment.id) ? overnightTotals.get(establishment.id) || 0 : null });
        return rows;
      });
    });
    const eligibleVisitorEstablishments = establishments.filter((item) => {
      const mode = getEstablishmentReportingMode(item);
      return mode === "visitor" || mode === "both";
    }).length;
    const eligibleAccommodationEstablishments = establishments.filter((item) => {
      const mode = getEstablishmentReportingMode(item);
      return mode === "accommodation" || mode === "both";
    }).length;
    const monthlyData = Object.fromEntries(
      aggregateMonthlyMetrics(visitors, accommodations, eligibleVisitorEstablishments, eligibleAccommodationEstablishments, { startDate: selectedRange.startDate, endDate: selectedRange.endDate }, todayInManila()).map((item) => [item.month, {
        label: monthLabel(`${item.month}-01`),
        visitors: item.dayTourVisitors,
        guestCheckIns: item.guestCheckIns,
        guestNights: accommodations
          .filter((row) => monthKey(row.report_date) === item.month)
          .reduce((sum, row) => sum + Number((row as AccommodationReport & { total_guest_nights?: number | null }).total_guest_nights || 0), 0),
      }])
    );

    const sortedMonthKeys = Object.keys(monthlyData).sort();
    const trendBuckets = buildTrendBuckets(analyticsPeriod, selectedRange);
    const comparisonTrendPeriod = { ...analyticsPeriod, year: Number(comparisonYear) };
    const comparisonTrendBuckets = buildTrendBuckets(comparisonTrendPeriod, comparisonRange);
    const aggregateTrendBuckets = <T extends { report_date: string }>(rows: T[], buckets: ReturnType<typeof buildTrendBuckets>, valueOf: (row: T) => number | null) => {
      const totals = new Map<string, number>();
      rows.forEach((row) => {
        const key = getTrendBucketKey(row.report_date, buckets);
        const value = valueOf(row);
        if (!key || value == null || !Number.isFinite(value)) return;
        totals.set(key, (totals.get(key) || 0) + value);
      });
      return totals;
    };
    const visitorTrendTotals = aggregateTrendBuckets(visitors, trendBuckets, (row) => getCanonicalVisitorTotal(row));
    const checkInTrendTotals = aggregateTrendBuckets(accommodations, trendBuckets, (row) => row.total_check_ins);
    const comparisonVisitorTrendTotals = aggregateTrendBuckets(comparisonVisitors, comparisonTrendBuckets, (row) => getCanonicalVisitorTotal(row));
    const comparisonCheckInTrendTotals = aggregateTrendBuckets(comparisonAccommodations, comparisonTrendBuckets, (row) => row.total_check_ins);
    const scopedEstablishments = establishments.filter((item) => selectedEstablishmentIds.includes(item.id));
    const scopedSeasonal = buildScopedSeasonalSeries(trendBuckets.map((bucket) => bucket.key), scopedEstablishments, visitors, accommodations, (date) => getTrendBucketKey(date, trendBuckets));
    const scopedComparison = buildScopedSeasonalSeries(comparisonTrendBuckets.map((bucket) => bucket.key), scopedEstablishments, comparisonVisitors, comparisonAccommodations, (date) => getTrendBucketKey(date, comparisonTrendBuckets));
    const seasonalData = trendBuckets.map((bucket, index) => ({
      month: bucket.label,
      visitors: visitorTrendTotals.has(bucket.key) ? visitorTrendTotals.get(bucket.key)! : null,
      guestCheckIns: checkInTrendTotals.has(bucket.key) ? checkInTrendTotals.get(bucket.key)! : null,
      guestNights: null,
      comparisonVisitors: comparisonTrendBuckets[index] && comparisonVisitorTrendTotals.has(comparisonTrendBuckets[index].key) ? comparisonVisitorTrendTotals.get(comparisonTrendBuckets[index].key) ?? null : null,
      comparisonGuestCheckIns: comparisonTrendBuckets[index] && comparisonCheckInTrendTotals.has(comparisonTrendBuckets[index].key) ? comparisonCheckInTrendTotals.get(comparisonTrendBuckets[index].key) ?? null : null,
      ...(selectedEstablishmentIds.length > 1 ? Object.fromEntries(Object.entries(scopedSeasonal.rows[index] || {}).filter(([name]) => name !== "month")) : {}),
      ...(selectedEstablishmentIds.length > 1 ? Object.fromEntries(Object.entries(scopedComparison.rows[index] || {}).filter(([name]) => name !== "month").map(([name, value]) => [`comparison:${name}`, value])) : {}),
    }));

    const visitorsByEstablishment: Record<string, { id: string; name: string; visitors: number; monthly: Record<string, number>; reportCounts: Record<string, number> }> = {};
    establishments.forEach((establishment) => {
      visitorsByEstablishment[establishment.id] = {
        id: establishment.id,
        name: establishment.name,
        visitors: 0,
        monthly: {},
        reportCounts: {},
      };
    });
    visitors.forEach((item) => {
      const id = item.establishment_id;
      const name = item.establishments?.name || establishments.find((establishment) => establishment.id === id)?.name || "Unknown";
      const key = monthKey(item.report_date);
      if (!visitorsByEstablishment[id]) {
        visitorsByEstablishment[id] = { id, name, visitors: 0, monthly: {}, reportCounts: {} };
      }
      visitorsByEstablishment[id].visitors += getCanonicalVisitorTotal(item);
      visitorsByEstablishment[id].monthly[key] =
        (visitorsByEstablishment[id].monthly[key] || 0) + getCanonicalVisitorTotal(item);
      visitorsByEstablishment[id].reportCounts[key] = (visitorsByEstablishment[id].reportCounts[key] || 0) + 1;
    });

    const accommodationByEstablishment: Record<string, { months: Record<string, { rooms: number; occupied: number; guestNights: number; reportCount: number }> }> = {};
    accommodations.forEach((item) => {
      const id = item.establishment_id;
      const key = monthKey(item.report_date);
      if (!accommodationByEstablishment[id]) {
        accommodationByEstablishment[id] = { months: {} };
      }
      const month = accommodationByEstablishment[id].months[key] || { rooms: 0, occupied: 0, guestNights: 0, reportCount: 0 };
      month.rooms += item.total_rooms || 0;
      month.occupied += item.total_occupied_rooms || 0;
      month.guestNights += item.total_guest_nights || 0;
      month.reportCount += 1;
      accommodationByEstablishment[id].months[key] = month;
    });

    const visitorMonthKeys = Array.from(new Set(visitors.map((item) => monthKey(item.report_date)))).sort();
    const latestMonth = visitorMonthKeys[visitorMonthKeys.length - 1] || "";
    const previousMonth = visitorMonthKeys[visitorMonthKeys.length - 2] || "";

    const aggregateOrigins = (rows: VisitorReport[]) => {
      const counts = new Map<string, { origin: string; scope: Exclude<OriginScope, "Unknown">; visitors: number }>();
      let total = 0;
      let unknown = 0;
      rows.forEach((item) => {
        const visitors = Number(getCanonicalVisitorTotal(item));
        total += visitors;
        const category = normalizeResidenceCategory(item);
        if (!category) {
          unknown += visitors;
          return;
        }
        const origin = getSpecificOriginLabel(item, category) || (category === "THIS_PROVINCE" ? "Batangas" : category === "OTHER_PROVINCE" ? "Other Province" : "Foreign Residence");
        const scope: Exclude<OriginScope, "Unknown"> = category === "FOREIGN" ? "International" : "Domestic";
        const key = `${scope}:${origin}`;
        const current = counts.get(key) || { origin, scope, visitors: 0 };
        current.visitors += visitors;
        counts.set(key, current);
      });
      return { counts, total, unknown };
    };
    const originVisitors = scopeRows((originVisitorResult.data || []) as unknown as VisitorReport[], originEstablishmentIds);
    const originComparisonVisitors = scopeRows((originComparisonResult.data || []) as unknown as VisitorReport[], originEstablishmentIds);
    const currentOrigins = aggregateOrigins(originVisitors);
    const previousOrigins = aggregateOrigins(originComparisonVisitors);
    const originKeys = new Set([...currentOrigins.counts.keys(), ...previousOrigins.counts.keys()]);
    const originMetrics = buildVisitorOriginMetrics([...originKeys].map((key) => {
      const current = currentOrigins.counts.get(key);
      const previous = previousOrigins.counts.get(key);
      return { origin: current?.origin || previous?.origin || key, scope: current?.scope || previous?.scope || "Domestic", currentVisitors: current?.visitors || 0, previousVisitors: previous?.visitors || 0 };
    }), {
      currentTotalVisitors: currentOrigins.total,
      previousTotalVisitors: previousOrigins.total,
      currentUnknownVisitors: currentOrigins.unknown,
      previousUnknownVisitors: previousOrigins.unknown,
    });
    const visitorOrigins = originMetrics.rows;
    const trendOrigins = aggregateOrigins(visitors);

    const peakKey = sortedMonthKeys.reduce(
      (best, key) => (monthlyData[key].visitors > (monthlyData[best]?.visitors || 0) ? key : best),
      sortedMonthKeys[0] || ""
    );
    const peakIndex = sortedMonthKeys.indexOf(peakKey);
    const beforePeakKey = peakIndex > 0 ? sortedMonthKeys[peakIndex - 1] : "";

    const [topLocation, topVisitors] = [...trendOrigins.counts.values()].map((item) => [item.origin, item.visitors] as const).sort((a, b) => b[1] - a[1])[0] || ["", 0];

    const feedbackSummaryRows = (feedbackSummaryResult.data || []) as CustomerFeedbackRow[];
    if (feedbackSummaryResult.error) console.error("Error fetching feedback summaries:", feedbackSummaryResult.error);
    const demoRatingRows = demoRatingResult.error
      ? []
      : ((demoRatingResult.data || []) as AnalyticsDemoRatingRow[]).filter((row) => row.is_simulated === true && row.simulation_label === "SIMULATED 2026 DEMONSTRATION");
    if (demoRatingResult.error && !String(demoRatingResult.error.message || "").includes("analytics_demo_ratings")) console.error("Error fetching private demo ratings:", demoRatingResult.error);
    const customerFeedback: CustomerFeedbackRow[] = feedbackSummaryRows;
    const periodRows: Array<{ establishment_id: string; period_start: string; customer_satisfaction_score?: number | null; rating_count?: number | null }> = [];
    const aggregatePeriodSatisfaction = (year: string) => {
      const grouped = new Map<string, { weighted: number; count: number }>();
      for (const row of periodRows) {
        if (!row.period_start.startsWith(`${year}-`) || row.customer_satisfaction_score == null) continue;
        const count = Number(row.rating_count || 0);
        const current = grouped.get(row.establishment_id) || { weighted: 0, count: 0 };
        current.weighted += Number(row.customer_satisfaction_score) * count;
        current.count += count;
        grouped.set(row.establishment_id, current);
      }
      return Object.fromEntries([...grouped.entries()].map(([id, value]) => [id, value.count ? Number((value.weighted / value.count).toFixed(2)) : null]));
    };
    const currentPeriodSatisfaction = aggregatePeriodSatisfaction(selectedYear);
    const feedbackPriorSatisfaction = aggregatePeriodSatisfaction(comparisonYear);

    const feedbackThemes: FeedbackTheme[] = [];
    const daysInRange = (startDate: string, endDate: string) => {
      if (!startDate || !endDate) return 0;
      const start = new Date(`${startDate}T00:00:00Z`).getTime();
      const end = new Date(`${endDate}T00:00:00Z`).getTime();
      return start <= end ? Math.floor((end - start) / 86400000) + 1 : 0;
    };
    const buildEvidence = <T extends { establishment_id: string; report_date: string }>(
      rows: T[],
      establishmentId: string,
      startDate: string,
      endDate: string,
      valueOf: (row: T) => number | null | undefined,
      service: "visitor" | "accommodation",
    ): PeriodEvidence => {
      const matchingRows = rows.filter((row) => row.establishment_id === establishmentId);
      const coverage = calculateCoverage({ establishments: establishments.filter((item) => item.id === establishmentId), reports: rows, startDate, endDate, service, asOfDate: todayInManila() });
      const submittedReports = coverage.submittedReports;
      const value = submittedReports > 0 ? matchingRows.reduce((sum, row) => sum + Number(valueOf(row) || 0), 0) : null;
      const eligible = coverage.eligibleEstablishmentIds.includes(establishmentId);
      return { startDate, endDate, value, submittedReports, expectedReports: eligible ? coverage.expectedReports : null, coveragePercent: eligible ? coverage.coveragePercent : null };
    };
    const analysisRows = establishments.map((establishment): AnalysisEstablishment => {
      const mode = getEstablishmentReportingMode(establishment);
      return {
        id: establishment.id,
        name: establishment.name,
        reportingMode: mode,
        current: {
          daytour: buildEvidence(visitors, establishment.id, selectedRange.startDate, selectedRange.endDate, (row) => getCanonicalVisitorTotal(row), "visitor"),
          overnight: buildEvidence(accommodations, establishment.id, selectedRange.startDate, selectedRange.endDate, (row) => row.total_check_ins, "accommodation"),
        },
        previous: {
          daytour: buildEvidence(comparisonVisitors, establishment.id, comparisonRange.startDate, comparisonRange.endDate, (row) => getCanonicalVisitorTotal(row), "visitor"),
          overnight: buildEvidence(comparisonAccommodations, establishment.id, comparisonRange.startDate, comparisonRange.endDate, (row) => row.total_check_ins, "accommodation"),
        },
      };
    });
    const analysisResult = buildAnalyticsAnalysis(analysisRows, {
      seasonalValues: {
        daytour: seasonalData.map((item) => item.visitors),
        overnight: seasonalData.map((item) => item.guestCheckIns),
      },
    });

    const activePerformanceKey = `${performanceRange.startDate}:${performanceRange.endDate}`;
    const activePerformanceRows = establishments.flatMap((establishment) => {
      const mode = getEstablishmentReportingMode(establishment);
      const rows: PerformanceInputWithMode[] = [];
      if (mode === "visitor" || mode === "both") {
        const hasReport = performanceVisitors.some((item) => item.establishment_id === establishment.id);
        rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "daytour", visitorCount: hasReport ? performanceVisitors.filter((item) => item.establishment_id === establishment.id).reduce((sum, item) => sum + Number(getCanonicalVisitorTotal(item)), 0) : null });
      }
      if (mode === "accommodation" || mode === "both") {
        const hasReport = performanceAccommodations.some((item) => item.establishment_id === establishment.id);
        rows.push({ id: establishment.id, name: establishment.name, serviceType: mode, category: "overnight", visitorCount: hasReport ? performanceAccommodations.filter((item) => item.establishment_id === establishment.id).reduce((sum, item) => sum + Number(item.total_check_ins || 0), 0) : null });
      }
      return rows;
    });
    performancePeriods[activePerformanceKey] = activePerformanceRows;
    const performanceScoreInputs = activePerformanceRows.map((row) => {
      const sourceRows = row.category === "daytour" ? performanceVisitors : performanceAccommodations;
      const comparisonRows = row.category === "daytour" ? performanceComparisonVisitors : performanceComparisonAccommodations;
      const currentRows = sourceRows.filter((item) => item.establishment_id === row.id);
      const priorRows = comparisonRows.filter((item) => item.establishment_id === row.id);
      const currentValue = currentRows.reduce((sum, item) => sum + Number(row.category === "daytour" ? getCanonicalVisitorTotal(item as VisitorReport) : Number((item as AccommodationReport).total_check_ins || 0)), 0);
      const priorValue = priorRows.reduce((sum, item) => sum + Number(row.category === "daytour" ? getCanonicalVisitorTotal(item as VisitorReport) : Number((item as AccommodationReport).total_check_ins || 0)), 0);
      const feedback = feedbackSummaryRows.find((item) => item.establishment_id === row.id);
      const demoRatings = demoRatingRows
        .filter((item) => item.establishment_id === row.id && item.service_category === row.category)
        .map((item) => Number(item.rating))
        .filter((rating) => rating >= 1 && rating <= 5);
      const genuineCount = Number(feedback?.rating_count || 0);
      const combinedCount = genuineCount + demoRatings.length;
      const combinedAverage = combinedCount > 0
        ? ((Number(feedback?.average_rating || 0) * genuineCount) + demoRatings.reduce((sum, rating) => sum + rating, 0)) / combinedCount
        : null;
      const coverage = calculateCoverage({ establishments: establishments.filter((item) => item.id === row.id), reports: currentRows, startDate: performanceRange.startDate, endDate: performanceRange.endDate, service: row.category === "daytour" ? "visitor" : "accommodation", asOfDate: todayInManila() });
      const expectedReports = coverage.eligibleEstablishmentIds.includes(row.id) ? coverage.expectedReports : null;
      const submittedReports = coverage.submittedReports;
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        currentVisitors: currentRows.length ? currentValue : null,
        previousVisitors: priorRows.length ? priorValue : null,
        averageRating: combinedAverage,
        ratingCount: combinedCount,
        feedbackEligible: combinedCount >= 5 && (feedback?.feedback_eligibility === "eligible" || demoRatings.length >= 5),
        submittedReports,
        expectedReports,
      };
    });
    const performanceScores = buildPerformanceScores(performanceScoreInputs);
    const comparisonExpectedReports = Math.max(0, daysInRange(performanceComparisonRange.startDate, performanceComparisonRange.endDate));
    const performanceComparisonEvidence: PerformanceComparisonEvidence[] = establishments.flatMap((establishment) => {
      const mode = getEstablishmentReportingMode(establishment);
      const rows: PerformanceComparisonEvidence[] = [];
      if (mode === "visitor" || mode === "both") {
        const source = performanceComparisonVisitors.filter((item) => item.establishment_id === establishment.id);
        rows.push({ id: establishment.id, name: establishment.name, category: "daytour", visitors: source.length ? source.reduce((sum, item) => sum + Number(getCanonicalVisitorTotal(item)), 0) : null, reportingCoverage: comparisonExpectedReports > 0 ? Math.min(100, (new Set(source.map((item) => item.report_date.slice(0, 10))).size / comparisonExpectedReports) * 100) : null });
      }
      if (mode === "accommodation" || mode === "both") {
        const source = performanceComparisonAccommodations.filter((item) => item.establishment_id === establishment.id);
        rows.push({ id: establishment.id, name: establishment.name, category: "overnight", visitors: source.length ? source.reduce((sum, item) => sum + Number(item.total_check_ins || 0), 0) : null, reportingCoverage: comparisonExpectedReports > 0 ? Math.min(100, (new Set(source.map((item) => item.report_date.slice(0, 10))).size / comparisonExpectedReports) * 100) : null });
      }
      return rows;
    });

    setData({
      seasonalData,
      seasonalSeries: scopedSeasonal.series,
      comparisonSeasonalSeries: scopedComparison.series,
      comparisonAvailable: comparisonVisitors.length > 0 || comparisonAccommodations.length > 0,
      visitorOrigins,
      originSummary: originMetrics,
      performancePeriods,
      performanceScores,
      performanceComparisonEvidence,
      peakSeason: {
        month: monthlyData[peakKey]?.label || "N/A",
        activity: monthlyData[peakKey]?.visitors || 0,
        visitors: monthlyData[peakKey]?.visitors || 0,
        guestCheckIns: monthlyData[peakKey]?.guestCheckIns || 0,
        growth: percentChange(
          monthlyData[peakKey]?.visitors || 0,
          monthlyData[beforePeakKey]?.visitors || 0
        ) ?? 0,
      },
      topOrigin: {
        location: topLocation,
        percentage: trendOrigins.total - trendOrigins.unknown > 0 ? Math.round((topVisitors / (trendOrigins.total - trendOrigins.unknown)) * 100) : 0,
      },
      growthRate: percentChange(
        monthlyData[latestMonth]?.visitors || 0,
        monthlyData[previousMonth]?.visitors || 0
      ),
      comparisonLabel: getComparisonLabel(analyticsPeriod, comparisonYear),
      elapsedYearComparison: elapsedYearSummary,
      originComparisonLabel: getComparisonLabel(originPeriod, String(originPeriod.year - 1)),
      comparisonRankings,
      customerFeedback,
      feedbackThemes,
      feedbackCurrentSatisfaction: currentPeriodSatisfaction,
      feedbackPriorSatisfaction,
      analysisRows,
      analysisFindings: analysisResult.findings,
      multipleDecline: analysisResult.multipleDecline,
    });

    hasLoadedRef.current = true;
    setLoading(false);
    setRefreshing(false);
    setBusySections({ trends: false, origins: false, performance: false });
  };

  const refreshAiInsights = async () => {
    if (selectedEstablishmentIds.length > 1) {
      setAiRefreshError("Refresh AI analysis supports one establishment or all establishments. Select one scope to generate new findings; the chart still compares your selected establishments.");
      return;
    }
    setRefreshingAi(true);
    setAiRefreshError(null);
    try {
      const selectedRange = getEffectiveSelectedRange(analyticsPeriod, Number(comparisonYear));
      const comparisonRange = getEffectiveComparisonRange(analyticsPeriod, Number(comparisonYear));
      await geminiService.refreshAllData({
        periodType: analyticsPeriod.type,
        periodLabel: getTrendPeriodLabel(analyticsPeriod),
        selectedStartDate: selectedRange.startDate,
        selectedEndDate: selectedRange.endDate,
        comparisonStartDate: comparisonRange.startDate,
        comparisonEndDate: comparisonRange.endDate,
        establishmentId: selectedEstablishmentId || undefined,
        label: `${selectedRange.startDate} to ${selectedRange.endDate} compared with ${comparisonRange.startDate} to ${comparisonRange.endDate}`,
      });
      await fetchAnalytics();
    } catch (error) {
      setAiRefreshError(error instanceof Error ? error.message : "Unable to refresh AI analysis right now.");
    } finally {
      setRefreshingAi(false);
    }
  };

  if (loading) {
    return <DataState state="loading" message="Retrieving analytics data..." />;
  }

  const analyticsYears = availableYears;
  const panelFilter = (label: string, section: "trends" | "origins" = "trends") => {
    const activeEstablishments = availableEstablishments.filter((establishment) => establishment.status === "active").sort((a, b) => a.name.localeCompare(b.name));
    const ids = section === "origins" ? originEstablishmentIds : selectedEstablishmentIds;
    const setIds = section === "origins" ? setOriginEstablishmentIds : setSelectedEstablishmentIds;
    const scopeLabel = ids.length === 0 ? "All establishments" : `${ids.length} establishment${ids.length === 1 ? "" : "s"} selected`;
    const sectionPeriod = section === "origins" ? originPeriod : analyticsPeriod;
    const setSectionPeriod = section === "origins" ? setOriginPeriod : setAnalyticsPeriod;
    const periodSelectionLabel = sectionPeriod.type === "year"
      ? "Year"
      : sectionPeriod.type === "month"
        ? "Month"
        : sectionPeriod.type === "quarter"
          ? "Year / quarter"
          : sectionPeriod.type === "week"
            ? "Year / week"
            : "Date range";
    return (
      <div className={`analytics-panel-filter ${section === "trends" ? "is-trends" : "is-origins"} flex w-full min-w-0 flex-col items-stretch gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-start sm:gap-2`}>
        <p className="shrink-0 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:text-right">Scope</p>
        {section === "origins" ? (
          <select value={originEstablishmentIds[0] || ""} onChange={(event) => { markSectionBusy("origins"); setOriginEstablishmentIds(event.target.value ? [event.target.value] : []); setOriginPage(0); }} aria-label="Filter visitor origins by establishment" className="analytics-origin-establishment min-h-10 w-full min-w-0 rounded-lg px-3 py-2 text-sm">
            <option value="">All establishments</option>
            {activeEstablishments.map((establishment) => <option key={establishment.id} value={establishment.id}>{establishment.name}</option>)}
          </select>
        ) : <details className="group relative w-full sm:w-64">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 shadow-sm [&::-webkit-details-marker]:hidden">
            <span className="truncate">{scopeLabel}</span><span aria-hidden="true" className="ml-2 text-slate-400 transition group-open:rotate-180">▾</span>
          </summary>
          <div className="absolute right-0 z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"><input type="checkbox" checked={ids.length === 0} onChange={() => { markSectionBusy("trends"); setIds([]); setSelectedFindingId(null); }} /> All establishments</label>
            {activeEstablishments.map((establishment) => <label key={establishment.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-slate-50"><input type="checkbox" checked={ids.includes(establishment.id)} onChange={(event) => { markSectionBusy("trends"); setIds(event.target.checked ? [...ids, establishment.id] : ids.filter((id) => id !== establishment.id)); setSelectedFindingId(null); }} /> <span className="truncate">{establishment.name}</span></label>)}
          </div>
        </details>}
        <p className="shrink-0 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 sm:text-right">{section === "origins" ? "Period" : label}</p>
        <p className="analytics-period-selection-label shrink-0 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{periodSelectionLabel}</p>
        <ReportPeriodFilter value={sectionPeriod} availableYears={analyticsYears.map(Number)} onChange={(next) => { markSectionBusy(section); setSectionPeriod(next); if (section === "trends") setSelectedFindingId(null); }} className={`analytics-period-filter period-${sectionPeriod.type} w-full sm:w-auto`} />
        {section === "trends" && <>
          <p className="analytics-compare-label shrink-0 text-left text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Compare with</p>
          <select value={comparisonYear} onChange={(event) => { markSectionBusy("trends"); setComparisonYear(event.target.value); setSelectedFindingId(null); }} aria-label="Select comparison year" className="analytics-compare-year min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm">
            {[...new Set([...analyticsYears.map(Number), analyticsPeriod.year - 1, Number(comparisonYear)])].sort((a, b) => b - a).map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </>}
      </div>
    );
  };

  const anomalyMarkers = aiAnomalies.slice(0, 4).map((anomaly) => ({
    anomaly,
    month: anomaly.input_snapshot?.current_month,
    value: Number(anomaly.input_snapshot?.current_value || 0),
    metric: anomaly.input_snapshot?.metric,
  })).filter((item) => typeof item.month === "string" && item.value >= 0);
  const seasonalPeak = data.seasonalData
    .filter((item) => item.visitors != null && item.guestCheckIns != null)
    .map((item, index) => ({ ...item, index, combinedActivity: item.visitors! + item.guestCheckIns! }))
    .filter((item) => item.combinedActivity > 0)
    .sort((a, b) => b.combinedActivity - a.combinedActivity)[0];
  const seasonalFindings: AnalyticsAiAnomaly[] = seasonalPeak ? [{
    id: `seasonality-peak-${selectedYear}`,
    anomaly_type: "Seasonal activity peak",
    severity: "low",
    description: `The selected year recorded its highest combined reported visitor and overnight check-in activity in ${seasonalPeak.month}, with ${(seasonalPeak.visitors ?? 0).toLocaleString()} visitors and ${(seasonalPeak.guestCheckIns ?? 0).toLocaleString()} overnight guest check-ins.`,
    recommendation: "",
    detected_at: new Date().toISOString(),
    is_resolved: false,
    input_snapshot: {
      metric: "seasonality",
      current_month: `${selectedYear}-${String(seasonalPeak.index + 1).padStart(2, "0")}`,
      current_value: seasonalPeak.combinedActivity,
      peak_month: seasonalPeak.month,
      visitor_value: seasonalPeak.visitors,
      overnight_check_in_value: seasonalPeak.guestCheckIns,
    },
  }] : [];
  const evidenceMonth = (() => {
    const endDate = getEffectivePeriodRange(analyticsPeriod).endDate;
    const today = todayInManila();
    return endDate > today && selectedYear === today.slice(0, 4) ? today.slice(0, 7) : endDate.slice(0, 7);
  })();
  const activeEvidenceRange = getEffectivePeriodRange(analyticsPeriod);
  const activeOriginRange = getEffectivePeriodRange(originPeriod);
  const activePerformanceRange = getEffectivePeriodRange(performancePeriod);
  const activeEvidenceLabel = analyticsPeriod.type === "year"
    ? `YTD ${selectedYear} (${activeEvidenceRange.startDate} to ${activeEvidenceRange.endDate})`
    : `${activeEvidenceRange.startDate} to ${activeEvidenceRange.endDate}`;
  const originPeak = data.visitorOrigins[0];
  const originFindings: AnalyticsAiAnomaly[] = originPeak ? [{
    id: `visitor-origins-${originPeriod.year}`,
    anomaly_type: "Visitor origin market pattern",
    severity: "low",
    description: `${originPeak.origin} is the largest reported known-origin market for ${activeOriginRange.startDate} to ${activeOriginRange.endDate} with ${originPeak.currentVisitors.toLocaleString()} visitors, ${originPeak.marketShare.toFixed(1)}% of known origins, and ${originPeak.growthRate === null ? "no comparable prior-origin baseline" : `${originPeak.growthRate >= 0 ? "growth" : "decline"} of ${Math.abs(originPeak.growthRate).toFixed(1)}%`}.`,
    recommendation: "",
    detected_at: new Date().toISOString(),
    is_resolved: false,
    input_snapshot: { metric: "visitorOrigins", ...(originPeriod.type === "month" ? { current_month: `${originPeriod.year}-${String(originPeriod.month + 1).padStart(2, "0")}` } : {}), period_label: `${activeOriginRange.startDate} to ${activeOriginRange.endDate}`, analysis_period: { type: originPeriod.type, selectedStartDate: activeOriginRange.startDate, selectedEndDate: activeOriginRange.endDate }, origin: originPeak.origin, current_value: originPeak.currentVisitors, previous_value: originPeak.previousVisitors, growth_percent: originPeak.growthRate, market_share: originPeak.marketShare, origin_coverage_percent: data.originSummary.currentOriginCoverage, unknown_origin_visitors: data.originSummary.currentUnknownVisitors, classification: originPeak.classification },
  }] : [];
  const activePerformanceKey = `${activePerformanceRange.startDate}:${activePerformanceRange.endDate}`;
  const performanceRows = data.performancePeriods[activePerformanceKey] || [];
  const establishmentNames = new Map(performanceRows.map((row) => [row.id, row.name]));
  const feedbackRows = [...data.customerFeedback]
    .map((row) => ({ ...row, establishmentName: establishmentNames.get(row.establishment_id) || row.establishment_id }))
    .sort((a, b) => {
      const value = (row: typeof a) => feedbackSort === "rating" ? (row.average_rating ?? -1) : feedbackSort === "positive" ? (row.positive_rating_percentage ?? -1) : feedbackSort === "count" ? row.rating_count : (row.customer_satisfaction_score ?? -1);
      return value(b) - value(a);
    });
  const performanceCounts = performanceRows.reduce<Record<string, number>>((counts, row) => {
    const key = `${row.category}-${row.visitorCount === null ? "INSUFFICIENT_DATA" : row.visitorCount > 0 ? "REPORTED" : "ZERO_REPORTED"}`;
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const performanceFindings: AnalyticsAiAnomaly[] = performanceRows.length > 0 ? [{
    id: `establishment-performance-${performancePeriod.year}`,
    anomaly_type: "Establishment visitor-volume distribution",
    severity: "low",
    description: `The active ${activePerformanceRange.startDate} to ${activePerformanceRange.endDate} contains ${performanceRows.length} establishment service records across day-tour and overnight categories. The distribution is based on reported volume, not quality or profitability.`,
    recommendation: "",
    detected_at: new Date().toISOString(),
    is_resolved: false,
    input_snapshot: { metric: "establishmentPerformance", ...(performancePeriod.type === "month" ? { current_month: `${performancePeriod.year}-${String(performancePeriod.month + 1).padStart(2, "0")}` } : {}), period_label: `${activePerformanceRange.startDate} to ${activePerformanceRange.endDate}`, analysis_period: { type: performancePeriod.type, selectedStartDate: activePerformanceRange.startDate, selectedEndDate: activePerformanceRange.endDate }, current_value: performanceRows.length, classification_counts: performanceCounts },
  }] : [];
  const feedbackDecisionSegments = classifyFeedbackDecisionSegments(feedbackRows.map((row) => {
    const performance = performanceRows.find((item) => item.id === row.establishment_id);
    return {
      establishmentId: row.establishment_id,
      establishmentName: establishmentNames.get(row.establishment_id) || row.establishment_id,
      visitorVolume: performance?.visitorCount ?? null,
      satisfaction: data.feedbackCurrentSatisfaction[row.establishment_id] ?? row.customer_satisfaction_score,
      priorSatisfaction: data.feedbackPriorSatisfaction[row.establishment_id] ?? null,
      ratingCount: row.rating_count,
      eligibility: row.feedback_eligibility,
    };
  }));
  const feedbackSegmentCounts = feedbackDecisionSegments.reduce<Record<string, number>>((counts, decision) => {
    counts[decision.segment] = (counts[decision.segment] || 0) + 1;
    return counts;
  }, {});
  const feedbackFindings: AnalyticsAiAnomaly[] = feedbackRows.length > 0 ? [{
    id: `customer-feedback-${selectedYear}`,
    anomaly_type: "Published verified customer feedback",
    severity: feedbackRows.some((row) => (row.customer_satisfaction_score ?? 100) < 70) ? "medium" : "low",
    description: `Customer feedback is available for ${feedbackRows.length} establishments. Results include only published, eligible reviews and are not proof of visitor volume or establishment cause.`,
    recommendation: "",
    detected_at: new Date().toISOString(),
    is_resolved: false,
    input_snapshot: { metric: "customerFeedback", current_month: `${selectedYear}-FULL_YEAR`, current_value: feedbackRows.length, feedback_count: feedbackRows.reduce((sum, row) => sum + row.rating_count, 0), low_satisfaction_count: feedbackRows.filter((row) => (row.customer_satisfaction_score ?? 100) < 70).length, segment_counts: feedbackSegmentCounts },
  }] : [];
  const hasAiAnalysis = aiAnomalies.length > 0 || aiInsights.length > 0;
  const allAiFindings = hasAiAnalysis ? [...aiAnomalies, ...seasonalFindings] : [];
  const recommendationAssignments = assignRecommendationsToAnomalies(
    allAiFindings.map((anomaly) => ({
      id: anomaly.id,
      metric: anomaly.input_snapshot?.metric,
      currentMonth: anomaly.input_snapshot?.current_month,
    })),
    aiInsights,
  );

  const evidenceAwareFallbackDecisionSupport = (anomaly: AnalyticsAiAnomaly): AiDecisionSupport | null => {
    const evidence = anomaly.input_snapshot || {};
    const selected = selectTourismRecommendationStrategies(evidence, {
      scope: selectedEstablishmentId ? "establishment" : "municipality",
      establishmentId: selectedEstablishmentId || undefined,
      establishmentName: availableEstablishments.find((item) => item.id === selectedEstablishmentId)?.name || undefined,
      metric: String(evidence.metric || ""),
      periodLabel: String(evidence.current_month || "the selected reporting period"),
    });
    if (!selected.actions.length) return null;
    return {
      insight_category: selected.actions[0].action_category,
      data_confidence: Number.isFinite(Number(evidence.current_coverage_percent)) ? coverageConfidence(Number(evidence.current_coverage_percent)) || "Not calculated" : undefined,
      data_limitations: ["This deterministic strategy is based only on verified evidence and remains advisory; it does not establish a cause", ...(selected.dataLimitations || [])],
      decision_implication: selected.decisionImplication,
      recommended_actions: selected.actions.slice(0, 2),
      validation_required: selected.actions.slice(0, 2).some((action) => action.validation_required),
    };
  };

  const fallbackDecisionSupport = (anomaly: AnalyticsAiAnomaly): AiDecisionSupport | null => {
    const evidence = anomaly.input_snapshot || {};
    const metric = String(evidence.metric || "");
    const month = String(evidence.current_month || "the selected period");
    const monthLabel = month.length === 7 ? new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : month;
    const missingReports = Number(evidence.current_missing_reports);
    const coverage = Number(evidence.current_coverage_percent);
    const confidence = Number.isFinite(coverage) ? coverageConfidence(coverage) || "Not calculated" : undefined;
    let action;
    let limitation = "This action is generated from the verified chart evidence and remains subject to officer review.";

    if (metric === "dayTourVisitors" || metric === "overnightGuestCheckIns") {
      const metricLabel = metric === "overnightGuestCheckIns" ? "overnight guest check-in" : "day-tour visitor";
      const dropPercent = Number(evidence.drop_percent);
      if (Number.isFinite(missingReports) && missingReports > 0) {
        action = {
          action_title: `Follow up on ${missingReports} missing reports`,
          action_description: `Assign reporting follow-up for the ${missingReports} missing ${metricLabel} reports for ${monthLabel}.`,
          action_priority: "Medium",
          action_category: "Reporting Compliance",
          responsible_entity: "Tourism Operations Assistant",
          suggested_timeframe: "Within 7 days",
          success_indicators: [`All ${missingReports} missing ${metricLabel} reports are submitted or documented as unavailable.`],
          validation_required: true,
        };
      } else if (Number.isFinite(dropPercent) && dropPercent >= 30 && Number.isFinite(coverage) && coverage >= 80) {
        action = {
          action_title: "Run a measured visitor-recovery response",
          action_description: `Coordinate one approved visitor-recovery intervention for the ${monthLabel} decline and compare the next reporting period with the ${evidence.current_value} ${metricLabel} baseline.`,
          action_priority: "High",
          action_category: "Tourism Planning",
          responsible_entity: "Municipal Tourism Officer",
          suggested_timeframe: "Within 30 days",
          success_indicators: [`The next reporting period is compared with the ${evidence.current_value} ${metricLabel} baseline and the intervention result is recorded.`],
          validation_required: false,
        };
        limitation = "Reporting coverage is sufficiently complete for a diagnostic intervention, but the data does not establish the decline's cause.";
      } else {
        action = {
          action_title: `Assess reported ${metricLabel} decline`,
          action_description: `Schedule a diagnostic assessment of reported ${metricLabel} volume for ${monthLabel} against ${String(evidence.previous_month || "the previous month")}.`,
          action_priority: "Medium",
          action_category: "Diagnostic Assessment",
          responsible_entity: "Municipal Tourism Officer",
          suggested_timeframe: "Within 14 days",
          success_indicators: [`A written comparison of the verified ${metricLabel} values is recorded for the selected period.`],
          validation_required: true,
        };
      }
    } else if (metric === "visitorOrigins") {
      const origin = String(evidence.origin || "the leading origin category");
      const growth = Number(evidence.growth_percent);
      const hasGrowth = Number.isFinite(growth) && growth > 0;
      action = {
        action_title: hasGrowth ? `Target the ${origin} visitor segment` : "Balance visitor-origin outreach",
        action_description: hasGrowth
          ? `Prioritize one documented outreach or program-planning response for the growing ${origin} segment, then compare its next-period visitor volume.`
          : `Design one outreach response for the reported visitor-origin mix and compare next-period origin volumes before expanding it.`,
        action_priority: "Medium",
        action_category: "Tourism Promotion",
        responsible_entity: "Municipal Tourism Officer",
        suggested_timeframe: "Within 30 days",
        success_indicators: [`The response is documented and next-period visitor-origin volumes are compared with the selected-period baseline.`],
        validation_required: true,
      };
      limitation = "The chart shows reported origin distribution; it does not establish visitor motivation or cause.";
    } else if (metric === "establishmentPerformance") {
      action = {
        action_title: "Prioritize establishment support by volume",
        action_description: `Group establishments by reported visitor-volume category for ${selectedYear} and assign one support follow-up to each low-volume group.`,
        action_priority: "Medium",
        action_category: "Resource Allocation",
        responsible_entity: "Municipal Tourism Officer",
        suggested_timeframe: "Within 30 days",
        success_indicators: ["Volume groups and assigned support follow-ups are recorded for the selected year."],
        validation_required: true,
      };
      limitation = "The distribution is based on reported volume and does not establish quality, profitability, or cause.";
    } else if (metric === "seasonality") {
      const peak = String(evidence.peak_month || monthLabel);
      action = {
        action_title: `Prepare monitoring for ${peak}`,
        action_description: `Prepare a monitoring checklist for the verified ${peak} activity peak during the next reporting period.`,
        action_priority: "Medium",
        action_category: "Tourism Planning",
        responsible_entity: "Municipal Tourism Officer",
        suggested_timeframe: "Before the anticipated peak season",
        success_indicators: [`The ${peak} monitoring checklist is approved and used during the next corresponding reporting period.`],
        validation_required: true,
      };
    } else if (metric === "customerFeedback") {
      const reviewCount = Number(evidence.feedback_count);
      const segmentCounts = (evidence.segment_counts || {}) as Record<string, number>;
      const segment = Object.entries(segmentCounts).find(([, count]) => Number(count) > 0)?.[0] || "insufficient_feedback";
      const actionBySegment = {
        high_volume_low_satisfaction: { action_title: "Coordinate service-improvement review", action_description: "Review recurring published feedback themes with the establishment operator and document an approved service-improvement assessment for high-volume, low-satisfaction establishments.", action_priority: "High", action_category: "Customer Experience", responsible_entity: "Municipal Tourism Officer", suggested_timeframe: "Within 30 days", success_indicators: ["The feedback themes, operator consultation, and agreed service-improvement assessment are documented."], validation_required: true },
        low_volume_high_satisfaction: { action_title: "Assess promotional exposure", action_description: "Assess whether a high-satisfaction, low-volume establishment should receive additional public-portal or municipal tourism campaign exposure.", action_priority: "Medium", action_category: "Tourism Promotion", responsible_entity: "Municipal Tourism Officer", suggested_timeframe: "Within 45 days", success_indicators: ["A promotion decision and next-period visitor comparison are documented without promising a specific outcome."], validation_required: true },
        declining_satisfaction: { action_title: "Compare satisfaction periods", action_description: "Compare eligible feedback across equivalent periods, review recurring themes, and document an appropriate service-improvement assessment.", action_priority: "High", action_category: "Customer Experience", responsible_entity: "Municipal Tourism Officer", suggested_timeframe: "Within 30 days", success_indicators: ["Equivalent-period satisfaction values and recurring themes are documented with a reviewable follow-up."], validation_required: true },
        consistently_positive: { action_title: "Share positive service practices", action_description: "Consider the establishment for tourism knowledge-sharing and document which published feedback themes support the consideration.", action_priority: "Low", action_category: "Tourism Knowledge Sharing", responsible_entity: "Municipal Tourism Officer", suggested_timeframe: "During the next tourism planning cycle", success_indicators: ["Any knowledge-sharing activity identifies the supporting aggregate feedback evidence."], validation_required: true },
        insufficient_feedback: { action_title: "Encourage unbiased visitor feedback", action_description: "Encourage voluntary and unbiased feedback collection without requiring positive ratings or offering incentives only for favorable reviews.", action_priority: "Low", action_category: "Customer Feedback", responsible_entity: "Municipal Tourism Officer", suggested_timeframe: "During the next public-engagement cycle", success_indicators: [`The establishment remains marked as insufficient until the approved review threshold is reached; current eligible review count is ${reviewCount}.`], validation_required: true },
      };
      action = actionBySegment[segment as keyof typeof actionBySegment] || actionBySegment.insufficient_feedback;
      limitation = "Verified account status does not prove that a reviewer visited the establishment; feedback is advisory and must not be treated as proof of cause.";
    }
    if (!action) return null;
    return {
      insight_category: action.action_category,
      data_confidence: confidence,
      data_limitations: [limitation],
      decision_implication: "A defined follow-up converts the verified chart finding into a reviewable municipal action without assuming an unsupported cause.",
      recommended_actions: [action],
      validation_required: true,
    };
  };

  const renderRelatedAiFindings = (metrics: string[]) => {
    const related = allAiFindings.filter((anomaly) => metrics.includes(String(anomaly.input_snapshot?.metric || "")));
    const standalone = deduplicateStandaloneRecommendations(
      aiInsights.filter((candidate) => {
        const metric = String(candidate.input_snapshot?.metric || "");
        return metrics.includes(metric)
          && recommendationSupportsMetric(candidate, metric as any)
          && recommendationSupportsPeriod(candidate)
          && aiRecommendationMatchesPeriod(candidate, analyticsPeriod, Number(comparisonYear))
          && isEvidenceBoundRecommendation(candidate.recommended_action, metric as any);
      }),
      recommendationAssignments.usedCandidateIds,
      recommendationAssignments.usedActionKeys,
    );
    const evidenceHref = metrics.includes("visitorOrigins")
      ? "#analytics-origins"
      : metrics.includes("establishmentPerformance")
        ? "#analytics-performance"
        : "#analytics-trends";
    const visibleRelated = selectedFindingId ? related.filter((anomaly) => anomaly.id === selectedFindingId) : related;
    const visibleStandalone = selectedFindingId || related.length > 0 ? [] : standalone.slice(0, 2);
    const totalFindings = visibleRelated.length + visibleStandalone.length;
    return (
      <aside className="analytics-ai-panel analytics-neumorphic-section mt-5 border-t border-slate-200 pt-5" aria-label="AI findings related to this chart">
        <div className="analytics-ai-sticky-header mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">Related AI findings and recommendations</h4>
          </div>
          <div className="flex items-center gap-2">
            {selectedFindingId && <button type="button" onClick={() => setSelectedFindingId(null)} className="rounded-full border border-[#BED9FB] px-3 py-2 text-xs font-semibold text-[#193364]">× Exit details</button>}
            <button type="button" onClick={refreshAiInsights} disabled={refreshingAi || selectedEstablishmentIds.length > 1} title={selectedEstablishmentIds.length > 1 ? "Select one establishment or all establishments to refresh AI findings" : undefined} className="inline-flex items-center gap-2 rounded-xl bg-[#193364] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0E5A72] disabled:cursor-not-allowed disabled:opacity-60">
              <RefreshCw className={`size-4 ${refreshingAi ? "animate-spin" : ""}`} aria-hidden="true" />
              {refreshingAi ? "Refreshing…" : "Refresh AI analysis"}
            </button>
          </div>
        </div>
        <div className="analytics-ai-scroll-body analytics-loading-anchor" aria-busy={busySections.trends}>
        {busySections.trends && <AnalyticsSkeleton label="Related AI findings" />}
        {aiRefreshError && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{aiRefreshError}</p>}
        {totalFindings === 0 && !aiRefreshError && <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">No evidence-matched finding is available for this chart yet. Refresh AI analysis to generate current metric-specific guidance.</p>}
        {totalFindings > 0 && (
          <>
            <div className="grid grid-cols-1 gap-3">
              {visibleRelated.map((anomaly) => {
                const matchingInsight = recommendationAssignments.assignments.get(anomaly.id);
                const fallback = evidenceAwareFallbackDecisionSupport(anomaly);
                const trustedCachedInsight = matchingInsight && isEvidenceBoundRecommendation(matchingInsight.recommended_action, String(anomaly.input_snapshot?.metric || "") as any) ? matchingInsight : null;
                return <AiAnomalyCard key={anomaly.id} {...anomaly} onSelect={() => setSelectedFindingId(anomaly.id)} selected={selectedFindingId === anomaly.id} aiRecommendation={fallback?.recommended_actions?.[0]?.action_description || trustedCachedInsight?.recommended_action || null} decisionSupport={fallback || (trustedCachedInsight?.input_snapshot?.decision_support as AiDecisionSupport | undefined)} showRecommendationUnavailable={!fallback && !trustedCachedInsight} evidenceHref={evidenceHref} evidenceLabel="chart evidence" />;
              })}
              {visibleStandalone.map((insight) => <AiRecommendationCard key={insight.id} {...insight} evidenceHref={evidenceHref} evidenceLabel="chart evidence" />)}
            </div>
          </>
        )}
        </div>
      </aside>
    );
  };

  const patternOptions: Array<{ value: AnalyticsPattern; label: string }> = [
    { value: "all", label: "All patterns" },
    { value: "unusual-decline", label: "Unusual visitor decline" },
    { value: "seasonal-peak", label: "Seasonal pattern" },
  ];
  // Pattern selection changes annotations, never deletes otherwise valid months from a line.
  const chartData = data.seasonalData;
  const multiEstablishmentChart = selectedEstablishmentIds.length > 1;
  const scopedLineColors = ["#193364", "#0E5A72", "#8A5A18", "#4D745D", "#965346", "#385B8D"];
  const scopedPeakDots = multiEstablishmentChart && analysisPattern !== "unusual-decline"
    ? data.seasonalSeries.map((series, index) => {
      const peak = chartData.reduce<{ month: string; value: number } | null>((best, row) => {
        const value = row[series.key];
        return typeof value === "number" && (!best || value > best.value) ? { month: row.month, value } : best;
      }, null);
      return peak ? { key: series.key, ...peak, color: scopedLineColors[index % scopedLineColors.length] } : null;
    }).filter((item): item is { key: string; month: string; value: number; color: string } => item !== null)
    : [];
  const filteredOriginRows = data.visitorOrigins.filter((row) => originScopeFilter === "ALL" || row.scope === originScopeFilter);
  const originPageSize = 7;
  const originPageCount = Math.max(1, Math.ceil(filteredOriginRows.length / originPageSize));
  const safeOriginPage = Math.min(originPage, originPageCount - 1);
  const visibleOriginRows = filteredOriginRows.slice(safeOriginPage * originPageSize, safeOriginPage * originPageSize + originPageSize);

  return (
    <div className="analytics-page space-y-6">
      {refreshing && (
        <div className="analytics-refresh-status flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800" role="status" aria-live="polite">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Updating analytics for the selected scope…
        </div>
      )}

      <header className="analytics-page-hero">
        <p>Tourism Intelligence</p>
        <h1>Analytics Dashboard</h1>
        <span>Data-driven tourism analytics and decision support. Trends, visitor origins, and establishment performance each use their own reporting filters.</span>
      </header>

      <section className="analytics-overview-kpis" aria-label="Analytics overview">
        <article className="analytics-overview-kpi is-peak">
          <div className="analytics-overview-kpi-heading"><span>Peak Visitor Month</span><CalendarDays aria-hidden="true" /></div>
          <strong>{data.peakSeason.month || "N/A"}</strong>
          <p>{data.peakSeason.visitors.toLocaleString()} day-tour visitors</p>
          <small>{data.peakSeason.visitors.toLocaleString()} day-tour visitors · {data.peakSeason.guestCheckIns.toLocaleString()} guest check-ins</small>
        </article>
        <article className="analytics-overview-kpi is-origin">
          <div className="analytics-overview-kpi-heading"><span>Top Origin</span><MapPin aria-hidden="true" /></div>
          <strong>{data.topOrigin.location || "N/A"}</strong>
          <p>{data.topOrigin.percentage.toFixed(1)}% of known-origin visitors</p>
        </article>
        <article className={`analytics-overview-kpi is-growth ${data.growthRate !== null && data.growthRate >= 0 ? "is-positive" : "is-negative"}`}>
          <div className="analytics-overview-kpi-heading"><span>Latest Growth</span>{data.growthRate !== null && data.growthRate >= 0 ? <TrendingUp aria-hidden="true" /> : <TrendingDown aria-hidden="true" />}</div>
          <strong>{data.growthRate === null ? "N/A" : `${data.growthRate >= 0 ? "+" : ""}${data.growthRate.toFixed(1)}%`}</strong>
          <p>Month over month</p>
        </article>
      </section>

      <div className="analytics-trends-layout">
      <div id="analytics-trends" className="analytics-viewport-section analytics-neumorphic-section rounded-[2rem] p-4 sm:p-5 lg:p-6">
        <div className="analytics-section-header flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="analytics-title-icon"><TrendingUp aria-hidden="true" /></span>
            <div>
              <h3 className="text-base font-semibold text-gray-900 sm:text-lg">Tourism Trends and Seasonal Patterns ({getTrendPeriodLabel(analyticsPeriod)})</h3>
            </div>
          </div>
        </div>
        <div className="analytics-trends-grid mt-4">
        <div className="analytics-chart-column min-w-0">
        <div className="analytics-chart-controls" aria-label="Tourism pattern chart filter">
          <div className="analytics-trend-filter-box">
            {panelFilter("Period")}
          </div>
          <ElapsedYearComparisonPanel summary={data.elapsedYearComparison} />
          <div className="analytics-pattern-heading mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Show pattern on this chart</p>
            <button type="button" onClick={() => setAnalysisPattern("all")} className="text-xs font-semibold text-[#193364] underline underline-offset-2">Reset chart filter</button>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tourism pattern filter">
            {patternOptions.map((option) => <button key={option.value} type="button" aria-pressed={analysisPattern === option.value} onClick={() => { setAnalysisPattern(option.value); setSelectedFindingId(null); }} className={`analytics-pattern-button rounded-full px-3 py-2 text-xs font-semibold transition ${analysisPattern === option.value ? "is-active" : ""}`}>{option.label}</button>)}
          </div>
        </div>
        {(multiEstablishmentChart ? data.seasonalSeries.length > 0 || data.comparisonSeasonalSeries.length > 0 : chartData.length > 0) ? (
          <div className="analytics-chart-frame analytics-loading-anchor -mx-2 sm:mx-0" aria-busy={busySections.trends}>
            {busySections.trends && <AnalyticsSkeleton label="Tourism trends chart" variant="chart" />}
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 44, right: 12, left: 4, bottom: 6 }}>
                <defs>
                  <linearGradient id="analyticsVisitorFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#193364" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#193364" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={true} horizontal={true} />
                <XAxis dataKey="month" interval={0} tickFormatter={(value, index) => analyticsPeriod.type === "year" ? seasonalTickLabel(String(value), index) : String(value)} height={32} tickMargin={8} padding={{ left: 0, right: 0 }} />
                <YAxis width={52} />
              <Tooltip />
              <Legend />
              {!multiEstablishmentChart && <Area
                type="monotone"
                dataKey="visitors"
                stroke="#193364"
                fill="url(#analyticsVisitorFill)"
                fillOpacity={0.28}
                dot={{ r: 3, strokeWidth: 1, fill: "#193364" }}
                activeDot={{ r: 5 }}
                name="Visitors"
              />}
              {!multiEstablishmentChart && data.comparisonAvailable && <Area
                type="monotone"
                dataKey="comparisonVisitors"
                stroke="#3D4852"
                strokeDasharray="6 4"
                fill="none"
                dot={false}
                activeDot={{ r: 4 }}
                name={`Visitors (${comparisonYear})`}
              />}
              {multiEstablishmentChart && data.seasonalSeries.map((series, index) => <Area key={series.key} type="monotone" dataKey={series.key} connectNulls={false} stroke={scopedLineColors[index % scopedLineColors.length]} strokeWidth={2} fill="none" dot={{ r: 3, fill: scopedLineColors[index % scopedLineColors.length] }} activeDot={{ r: 5 }} name={series.label} />)}
              {multiEstablishmentChart && data.comparisonSeasonalSeries.map((series, index) => <Area key={`comparison:${series.key}`} type="monotone" dataKey={`comparison:${series.key}`} connectNulls={false} stroke={scopedLineColors[index % scopedLineColors.length]} strokeDasharray="6 4" fill="none" dot={false} activeDot={{ r: 4 }} name={`${series.label} (${comparisonYear})`} />)}
              {(analysisPattern === "all" || analysisPattern === "unusual-decline") && anomalyMarkers.filter((item) => item.metric === "dayTourVisitors").map((item) => (
                <ReferenceDot key={`day-tour-${item.anomaly.id}`} x={monthLabel(`${String(item.month)}-01`)} y={item.value} r={7} fill="#B52A3B" stroke="#fff" strokeWidth={2} isFront label={<ChartCallout title="Drop" color="#9F182D" align={Number(String(item.month).slice(5, 7)) >= 10 ? "end" : "center"} />} />
              ))}
              {!multiEstablishmentChart && <Area
                type="monotone"
                dataKey="guestCheckIns"
                stroke="#38B2AC"
                fill="#38B2AC"
                fillOpacity={0.16}
                dot={{ r: 3, strokeWidth: 1, fill: "#38B2AC" }}
                activeDot={{ r: 5 }}
                name="Guest check-ins"
              />}
              {!multiEstablishmentChart && data.comparisonAvailable && <Area
                type="monotone"
                dataKey="comparisonGuestCheckIns"
                stroke="#E7A93B"
                strokeDasharray="6 4"
                fill="none"
                dot={false}
                activeDot={{ r: 4 }}
                name={`Guest check-ins (${comparisonYear})`}
              />}
              {(analysisPattern === "all" || analysisPattern === "unusual-decline") && anomalyMarkers.filter((item) => item.metric === "overnightGuestCheckIns").map((item) => (
                <ReferenceDot key={`overnight-${item.anomaly.id}`} x={monthLabel(`${String(item.month)}-01`)} y={item.value} r={7} fill="#B52A3B" stroke="#fff" strokeWidth={2} isFront label={<ChartCallout title="Drop" color="#9F182D" align={Number(String(item.month).slice(5, 7)) >= 10 ? "end" : "center"} />} />
              ))}
              {!multiEstablishmentChart && seasonalPeak && (analysisPattern === "all" || analysisPattern === "seasonal-peak") && <>
                <ReferenceDot x={seasonalPeak.month} y={seasonalPeak.visitors ?? 0} r={7} fill="#A66910" stroke="#fff" strokeWidth={2} isFront label={<ChartCallout title="Peak" color="#925400" />} />
                <ReferenceDot x={seasonalPeak.month} y={seasonalPeak.guestCheckIns ?? 0} r={7} fill="#A66910" stroke="#fff" strokeWidth={2} isFront />
              </>}
              {scopedPeakDots.map((peak) => <ReferenceDot key={peak.key} x={peak.month} y={peak.value} r={6} fill={peak.color} stroke="#fff" strokeWidth={2} isFront />)}
            </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="analytics-chart-frame analytics-loading-anchor text-center py-12 text-gray-500" aria-busy={busySections.trends}>{busySections.trends && <AnalyticsSkeleton label="Tourism trends chart" variant="chart" />}No seasonal data available</div>
        )}
        </div>
        </div>
      </div>
      {renderRelatedAiFindings(analysisPattern === "seasonal-peak" ? ["seasonality"] : analysisPattern === "unusual-decline" ? ["dayTourVisitors", "overnightGuestCheckIns"] : ["dayTourVisitors", "overnightGuestCheckIns", "seasonality"])}
      </div>

      <div id="analytics-origins" className="analytics-viewport-section analytics-origins-section analytics-neumorphic-section rounded-[2rem] p-4 sm:p-5 lg:p-6">
        <div className="border-b border-gray-200 pb-3">
          <div className="flex items-start gap-3">
            <span className="analytics-title-icon"><Globe2 aria-hidden="true" /></span>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Visitor Origins & Actual Growth</h3>
              <p className="mt-1 text-xs text-gray-500">Known-origin share excludes unknown origins; growth compares the selected period with its configured comparable period.</p>
            </div>
          </div>
          <div className={`analytics-origins-filterbar period-${originPeriod.type} mt-3`} role="group" aria-label="Visitor origins filters">
            {panelFilter("Visitor origins filters", "origins")}
            <label htmlFor="analytics-origin-type" className="analytics-origin-type-label">Origin type</label>
            <select id="analytics-origin-type" value={originScopeFilter} onChange={(event) => { setOriginScopeFilter(event.target.value as OriginScope | "ALL"); setOriginPage(0); }} className="analytics-origin-type-select min-h-10 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
              <option value="ALL">Domestic & international</option><option value="Domestic">Domestic</option><option value="International">International</option>
            </select>
            <button type="button" onClick={() => { setOriginScopeFilter("ALL"); setOriginPage(0); }} className="analytics-origin-reset min-h-10 rounded-lg px-3 py-2 text-xs font-semibold text-[#193364] underline underline-offset-2" aria-label="Reset origin type filter"><RefreshCw aria-hidden="true" size={14} /> Reset filter</button>
          </div>
        </div>
        <div className="analytics-origin-kpis analytics-loading-anchor mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-busy={busySections.origins}>
          {busySections.origins && <AnalyticsSkeleton label="Visitor origin totals" variant="compact" />}
          <div className="analytics-mini-card"><span className="analytics-kpi-icon"><Users aria-hidden="true" /></span><div><p>Total visitors (current)</p><strong>{data.originSummary.currentTotalVisitors.toLocaleString()}</strong><span>Selected period</span></div></div>
          <div className="analytics-mini-card is-positive"><span className="analytics-kpi-icon"><TrendingUp aria-hidden="true" /></span><div><p>Visitor change (absolute)</p><strong className={data.originSummary.currentTotalVisitors - data.originSummary.previousTotalVisitors >= 0 ? "text-emerald-700" : "text-red-700"}>{data.originSummary.currentTotalVisitors - data.originSummary.previousTotalVisitors >= 0 ? "+" : ""}{(data.originSummary.currentTotalVisitors - data.originSummary.previousTotalVisitors).toLocaleString()}</strong><span>Compared with {data.originComparisonLabel}</span></div></div>
          <div className="analytics-mini-card"><span className="analytics-kpi-icon"><Globe2 aria-hidden="true" /></span><div><p>Top origin</p><strong>{filteredOriginRows[0]?.origin || "N/A"}</strong><span>{filteredOriginRows[0] ? `${filteredOriginRows[0].marketShare.toFixed(1)}% share` : "No origin data"}</span></div></div>
          <div className="analytics-mini-card is-international"><span className="analytics-kpi-icon"><Plane aria-hidden="true" /></span><div><p>International share</p><strong>{data.originSummary.currentKnownVisitors > 0 ? `${((filteredOriginRows.filter((row) => row.scope === "International").reduce((sum, row) => sum + row.currentVisitors, 0) / data.originSummary.currentKnownVisitors) * 100).toFixed(1)}%` : "N/A"}</strong><span>Known-origin visitors</span></div></div>
        </div>
        <div ref={originsTableRef} className="analytics-table-shell analytics-loading-anchor mt-4 max-h-[24rem] overflow-auto overscroll-contain touch-pan-x [-webkit-overflow-scrolling:touch]" aria-label="Visitor origins table" aria-busy={busySections.origins}>
          {busySections.origins && <AnalyticsSkeleton label="Visitor origins table" />}
          <table className="w-full min-w-[56rem] table-fixed">
            <colgroup><col span={7} style={{ width: "calc(100% / 7)" }} /></colgroup>
            <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200"><tr>
              {['Rank', 'Origin', 'Scope', 'Current', 'Prior', 'Change', 'Share'].map((label) => <th key={label} className="px-2 py-2 text-left text-[9px] font-semibold uppercase tracking-wider text-gray-700 sm:px-3 sm:py-3 sm:text-xs">{label}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-gray-200">
              {visibleOriginRows.length > 0 ? visibleOriginRows.map((origin, index) => <tr key={`${origin.scope}-${origin.origin}`} className="hover:bg-gray-50">
                <td className="px-2 py-2 text-xs font-semibold text-gray-500 sm:px-3 sm:py-2"><span className="analytics-origin-rank">{safeOriginPage * originPageSize + index + 1}</span></td>
                <td className="px-2 py-2 text-xs font-medium text-gray-900 sm:px-3 sm:py-2">{origin.origin}</td>
                <td className="px-2 py-2 text-xs text-gray-600 sm:px-3 sm:py-2">{origin.scope}</td>
                <td className="px-2 py-2 text-xs text-gray-900 sm:px-3 sm:py-2">{origin.currentVisitors.toLocaleString()}</td>
                <td className="px-2 py-2 text-xs text-gray-600 sm:px-3 sm:py-2">{origin.previousVisitors.toLocaleString()}</td>
                <td className="px-2 py-2 text-xs font-medium sm:px-3 sm:py-2"><span className={`analytics-origin-change ${origin.absoluteChange >= 0 ? "is-positive" : "is-negative"}`}>{origin.absoluteChange >= 0 ? "+" : ""}{origin.absoluteChange.toLocaleString()}</span></td>
                <td className="px-2 py-2 text-xs text-gray-900 sm:px-3 sm:py-2"><div className="flex items-center gap-2"><span className="shrink-0 tabular-nums">{origin.marketShare.toFixed(1)}%</span><div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[#D5DCE5]" aria-hidden="true"><span className="block h-full rounded-full bg-[#193364]" style={{ width: `${Math.min(100, Math.max(0, origin.marketShare))}%` }} /></div></div></td>
              </tr>) : <tr><td colSpan={7} className="px-6 py-8 text-center text-gray-500">No visitor-origin data matches the selected filter.</td></tr>}
            </tbody>
          </table>
        </div>
        {filteredOriginRows.length > originPageSize && <div className="mt-3 flex items-center justify-between text-xs text-gray-600">
          <span>Showing {safeOriginPage * originPageSize + 1}-{Math.min((safeOriginPage + 1) * originPageSize, filteredOriginRows.length)} of {filteredOriginRows.length} origins</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setOriginPage((page) => Math.max(0, page - 1))} disabled={safeOriginPage === 0} className="rounded-lg px-2 py-1 font-semibold text-[#193364] disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
            <span>Page {safeOriginPage + 1} of {originPageCount}</span>
            <button type="button" onClick={() => setOriginPage((page) => Math.min(originPageCount - 1, page + 1))} disabled={safeOriginPage >= originPageCount - 1} className="rounded-lg px-2 py-1 font-semibold text-[#193364] disabled:cursor-not-allowed disabled:opacity-40">Next</button>
          </div>
        </div>}
      </div>

      <div className="analytics-viewport-section analytics-performance-viewport">
        <EstablishmentPerformanceDashboard periods={data.performancePeriods} activePeriodKey={activePerformanceKey} activePeriodLabel={`${activePerformanceRange.startDate} to ${activePerformanceRange.endDate}`} comparisonLabel={getComparisonLabel(performancePeriod, String(performancePeriod.year - 1))} performanceScores={data.performanceScores} comparisonEvidence={data.performanceComparisonEvidence} establishments={availableEstablishments} period={performancePeriod} availableYears={availableYears} loading={busySections.performance} onPeriodChange={(next) => { markSectionBusy("performance"); setPerformancePeriod(next); }} />
      </div>

    </div>
  );
}
