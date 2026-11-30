import { useEffect, useMemo, useState, type ReactNode } from "react";
import { BarChart3, BedDouble, Calendar, Moon, PieChart, RefreshCw, TrendingUp, UsersRound } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, PieChart as RechartsPieChart, Pie as RechartsPie, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "../../../lib/supabase";
import { canSubmitAccommodationReport, canSubmitVisitorReport, getEstablishmentReportingMode } from "../../../lib/establishmentReportForms";
import { currentYear, buildAccommodationHistoricalSeries, buildAccommodationMonthlySeries, buildVisitorHistoricalSeries, buildVisitorMonthlySeries, isOfficialReport, residenceTotals, toNumber, type AccommodationReport, type VisitorReport } from "../../../lib/staffAnalytics";
import { LoadingState, PageHero } from "../../components/vista/PolishedShell";
import { Card, CardContent } from "../../components/ui/card";
import DataState from "../../components/DataState";
import { AiAnomalyCard, AiRecommendationCard } from "../../components/vista/AiInsightsDesign";
import { MAX_AI_ITEMS } from "../../../lib/aiInsights";
import { geminiService } from "../../../services/geminiService";
import { selectTourismRecommendationStrategies } from "../../../lib/tourismRecommendationStrategies.js";
import ReportPeriodFilter from "../../components/ReportPeriodFilter";
import { getReportPeriodRange, getReportWeekLabel, monthNames, type ReportPeriodSelection } from "../../../lib/reportPeriod";

const AI_RULE_VERSION = "decision-support-v13";

const chartClass = "rounded-[2rem] border border-[#c9d3dc]/55 bg-[#E0E5EC] p-4 shadow-[9px_9px_16px_rgba(163,177,198,0.6),-9px_-9px_16px_rgba(255,255,255,0.55)] sm:p-5 lg:p-6";
const trendsRowClass = "grid grid-cols-1 gap-4 min-[900px]:mx-4 min-[900px]:h-[min(43rem,calc(100dvh-8rem))] min-[900px]:grid-cols-[minmax(0,1.9fr)_minmax(20rem,1fr)] min-[900px]:items-stretch";
const primaryChartClass = `${chartClass} min-w-0 min-[900px]:flex min-[900px]:h-full min-[900px]:min-h-0 min-[900px]:flex-col`;
const filterSelectClass = "min-h-10 min-w-0 rounded-2xl border border-[#D2D8E0] bg-[#E8EDF2] px-3 py-2.5 text-sm font-semibold text-[#3D4852] shadow-[inset_3px_3px_7px_rgba(163,177,198,0.35),inset_-3px_-3px_7px_rgba(255,255,255,0.7)] outline-none focus:ring-2 focus:ring-[#8FC9DC]/50";
type TrendPattern = "all" | "unusual-decline" | "seasonal-peak";
type TrendRow = { month: string; monthKey: string; visitors: number; checkIns: number; guestNights: number; comparisonVisitors: number; comparisonCheckIns: number; comparisonGuestNights: number };
type TrendMode = "visitor" | "accommodation" | "both";

const todayInManila = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const trendMonthLabel = (value: string) => new Date(`${value}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const sameDateInYear = (date: string, year: number) => {
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
};
const initialChartPeriod = (): ReportPeriodSelection => ({ type: "year", year: currentYear(), month: new Date().getMonth(), quarter: Math.floor(new Date().getMonth() / 3) + 1, week: 1 });
const periodLabel = (selection: ReportPeriodSelection) => selection.type === "year" ? String(selection.year)
  : selection.type === "quarter" ? `Q${selection.quarter} ${selection.year}`
  : selection.type === "month" ? `${monthNames[selection.month]} ${selection.year}`
  : selection.type === "week" ? getReportWeekLabel(selection.year, selection.week)
  : `${selection.startDate || "Start date"} to ${selection.endDate || "End date"}`;
const reportsForChart = <T extends VisitorReport | AccommodationReport>(reports: T[], selection: ReportPeriodSelection): T[] => {
  const range = getReportPeriodRange(selection);
  const endDate = range.endDate > todayInManila() ? todayInManila() : range.endDate;
  if (!range.startDate || !endDate || range.startDate > endDate) return [];
  return reports.filter((report) => {
    const date = (report.report_date || report.created_at || "").slice(0, 10);
    return date >= range.startDate && date <= endDate;
  });
};

function ScopedVisitorTrendsChart({ rows, comparisonYear, mode, pattern, anomalies }: {
  rows: TrendRow[]; comparisonYear: number; mode: TrendMode; pattern: TrendPattern; anomalies: any[];
}) {
  const showVisitors = mode !== "accommodation";
  const showCheckIns = mode !== "visitor";
  const peakValue = (row: TrendRow) => mode === "accommodation" ? row.checkIns : row.visitors + (showCheckIns ? row.checkIns : 0);
  const peak = rows.filter((row) => peakValue(row) > 0)
    .reduce<TrendRow | null>((best, row) => !best || peakValue(row) > peakValue(best) ? row : best, null);
  return (
    <div className="analytics-chart-frame min-h-[20rem] min-w-0 flex-1 max-[899px]:h-[20rem] min-[900px]:min-h-0">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 44, right: 12, left: 4, bottom: 6 }}>
          <defs><linearGradient id="staffAnalyticsVisitorFill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#193364" stopOpacity={0.34} /><stop offset="95%" stopColor="#193364" stopOpacity={0.03} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" vertical={true} horizontal={true} />
          <XAxis dataKey="month" interval={0} tickFormatter={(value: string, index: number) => rows.length <= 4 || index % 2 !== 0 ? value.split(" ")[0] : ""} height={32} tickMargin={8} />
          <YAxis width={52} allowDecimals={false} /><Tooltip /><Legend />
          {showVisitors && <Area type="monotone" dataKey="visitors" name="Visitors" stroke="#193364" fill="url(#staffAnalyticsVisitorFill)" fillOpacity={0.28} dot={{ r: 3, strokeWidth: 1, fill: "#193364" }} activeDot={{ r: 5 }} />}
          {showVisitors && <Area type="monotone" dataKey="comparisonVisitors" name={`Visitors (${comparisonYear})`} stroke="#3D4852" strokeDasharray="6 4" fill="none" dot={false} activeDot={{ r: 4 }} />}
          {showCheckIns && <Area type="monotone" dataKey="checkIns" name="Guest check-ins" stroke={showVisitors ? "#38B2AC" : "#193364"} fill={showVisitors ? "#38B2AC" : "url(#staffAnalyticsVisitorFill)"} fillOpacity={0.16} dot={{ r: 3, strokeWidth: 1, fill: "#193364" }} activeDot={{ r: 5 }} />}
          {showCheckIns && <Area type="monotone" dataKey="comparisonCheckIns" name={`Guest check-ins (${comparisonYear})`} stroke="#E7A93B" strokeDasharray="6 4" fill="none" dot={false} activeDot={{ r: 4 }} />}
          {mode === "accommodation" && <Area type="monotone" dataKey="guestNights" name="Guest nights" stroke="#D69A3A" fill="#D69A3A" fillOpacity={0.12} dot={{ r: 3, strokeWidth: 1, fill: "#D69A3A" }} activeDot={{ r: 5 }} />}
          {mode === "accommodation" && <Area type="monotone" dataKey="comparisonGuestNights" name={`Guest nights (${comparisonYear})`} stroke="#6C9772" strokeDasharray="6 4" fill="none" dot={false} activeDot={{ r: 4 }} />}
          {(pattern === "all" || pattern === "unusual-decline") && anomalies.filter((anomaly) => (showVisitors && anomaly.input_snapshot?.metric === "dayTourVisitors") || (showCheckIns && anomaly.input_snapshot?.metric === "overnightGuestCheckIns")).map((anomaly) => {
            const month = String(anomaly.input_snapshot?.current_month || "");
            const row = rows.find((item) => item.monthKey === month);
            if (!row) return null;
            const checkIns = anomaly.input_snapshot?.metric === "overnightGuestCheckIns";
            return <ReferenceDot key={anomaly.id} x={row.month} y={checkIns ? row.checkIns : row.visitors} r={7} fill="#B52A3B" stroke="#fff" strokeWidth={2} isFront label={{ value: "Drop", position: "top", fill: "#9F182D", fontSize: 10, fontWeight: 800 }} />;
          })}
          {peak && (pattern === "all" || pattern === "seasonal-peak") && <>
            <ReferenceDot x={peak.month} y={showVisitors ? peak.visitors : peak.checkIns} r={7} fill="#A66910" stroke="#fff" strokeWidth={2} isFront label={{ value: "Peak", position: "top", fill: "#925400", fontSize: 10, fontWeight: 800 }} />
            {showVisitors && showCheckIns && <ReferenceDot x={peak.month} y={peak.checkIns} r={7} fill="#A66910" stroke="#fff" strokeWidth={2} isFront />}
          </>}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

type AnalyticsMetric = { label: string; value: ReactNode; helper: string; icon: typeof UsersRound; tone: string };

const MetricGrid = ({ metrics }: { metrics: AnalyticsMetric[] }) => {
  const alignValues = metrics.length >= 6;
  const compactCombined = metrics.length >= 7;
  const desktopColumns = metrics.length >= 7 ? "lg:grid-cols-7" : metrics.length === 6 ? "lg:grid-cols-6" : metrics.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4";

  return (
    <div className={`grid grid-cols-2 gap-3 ${desktopColumns}`}>
      {metrics.map((metric) => <Card key={metric.label} className="tourism-card h-full gap-0 rounded-3xl bg-[#f8fbf8] p-0 shadow-none transition duration-200 hover:-translate-y-0.5 hover:shadow-tourism-hover">
        <CardContent className={`h-full p-3 sm:p-4 ${compactCombined ? "lg:p-3" : "lg:p-5"}`}>
          <div className="relative flex h-full items-start gap-3 sm:gap-4">
            <div className="flex min-w-0 flex-1 flex-col">
              <p className={`font-medium leading-4 text-[#5D6F73] ${alignValues ? `min-h-16 text-[11px] sm:text-xs ${compactCombined ? "lg:min-h-10" : ""}` : "min-h-8 text-[11px] sm:text-sm"}`}>{metric.label}</p>
              <p className={`mt-2 flex items-start break-words font-semibold leading-tight tracking-[-0.035em] text-[#0B2530] tabular-nums ${alignValues ? `h-14 text-xl sm:h-16 sm:text-2xl ${compactCombined ? "lg:h-10" : ""}` : "h-16 text-2xl sm:text-3xl"}`}>{metric.value}</p>
              <p className="mt-1 text-[10px] leading-5 text-[#5D6F73] sm:text-xs">{metric.helper}</p>
            </div>
          </div>
        </CardContent>
      </Card>)}
    </div>
  );
};

const ChartTitle = ({ icon: Icon, children }: { icon: typeof BarChart3; children: ReactNode }) => (
  <div className="mb-4 flex items-center gap-2"><Icon className="h-5 w-5 text-[#193364]" /><h3 className="text-lg font-semibold text-[#0B2530]">{children}</h3></div>
);

const FilteredChartPanel = ({ title, icon, selection, onChange, years, hasReports, children }: {
  title: string; icon: typeof BarChart3; selection: ReportPeriodSelection; onChange: (value: ReportPeriodSelection) => void;
  years: number[]; hasReports: boolean; children: ReactNode;
}) => (
  <section className={`${chartClass} min-w-0`} aria-label={title}>
    <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 [&>div]:mb-0"><ChartTitle icon={icon}>{title} ({periodLabel(selection)})</ChartTitle></div>
      <div className="min-w-0 max-w-full [&_select]:!min-h-10 [&_select]:!py-2.5 [&_select]:!text-sm" role="group" aria-label={`${title} period filters`}>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Period · {selection.type === "year" ? "Year" : selection.type === "quarter" ? "Year / quarter" : selection.type === "week" ? "Year / week" : selection.type === "month" ? "Month" : "Date range"}</p>
        <ReportPeriodFilter value={selection} availableYears={years} onChange={onChange} className="max-w-full" />
      </div>
    </div>
    {hasReports ? children : <p role="status" className="py-12 text-sm text-slate-600">No submitted report data for {periodLabel(selection)}.</p>}
  </section>
);

const residenceChartColors = ["#193364", "#D69A3A", "#6C9772", "#E9C98A", "#6C63FF", "#E65355", "#8B7AA8", "#C08A5A"];

const ResidencePieChart = ({ data }: { data: { residence: string; visitors: number }[] }) => (
  <ResponsiveContainer width="100%" height={340}>
    <RechartsPieChart>
      <Tooltip />
      <Legend />
      <RechartsPie
        data={data}
        dataKey="visitors"
        isAnimationActive={false}
        nameKey="residence"
        cx="50%"
        cy="45%"
        outerRadius="68%"
        paddingAngle={2}
      >
        {data.map((entry, index) => <Cell key={`${entry.residence}-${index}`} fill={residenceChartColors[index % residenceChartColors.length]} />)}
      </RechartsPie>
    </RechartsPieChart>
  </ResponsiveContainer>
);

export default function Analytics() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ kind: "error" | "session-expired"; message: string } | null>(null);
  const [establishment, setEstablishment] = useState<any>(null);
  const [visitorReports, setVisitorReports] = useState<VisitorReport[]>([]);
  const [accommodationReports, setAccommodationReports] = useState<AccommodationReport[]>([]);
  const [selectedYear, setSelectedYear] = useState(currentYear());
  const [residencePeriod, setResidencePeriod] = useState<ReportPeriodSelection>(() => ({ type: "year", year: currentYear(), month: new Date().getMonth(), quarter: Math.floor(new Date().getMonth() / 3) + 1, week: 1 }));
  const [trendPeriod, setTrendPeriod] = useState<ReportPeriodSelection>(() => ({ type: "year", year: currentYear(), month: new Date().getMonth(), quarter: Math.floor(new Date().getMonth() / 3) + 1, week: 1 }));
  const [demographicsPeriod, setDemographicsPeriod] = useState<ReportPeriodSelection>(initialChartPeriod);
  const [performancePeriod, setPerformancePeriod] = useState<ReportPeriodSelection>(initialChartPeriod);
  const [occupancyPeriod, setOccupancyPeriod] = useState<ReportPeriodSelection>(initialChartPeriod);
  const [comparisonYear, setComparisonYear] = useState(currentYear() - 1);
  const [trendPattern, setTrendPattern] = useState<TrendPattern>("all");
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [aiAnomalies, setAiAnomalies] = useState<any[]>([]);
  const [aiRecommendations, setAiRecommendations] = useState<any[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const loadAiFindings = async (establishmentId: string, allowStaleRefresh = true) => {
    setAiLoading(true);
    setAiError(null);
    const [{ data: anomalyData, error: anomalyError }, { data: recommendationData, error: recommendationError }] = await Promise.all([
      supabase.from("ai_anomalies_cache").select("*").eq("establishment_id", establishmentId).eq("status", "active").eq("is_resolved", false).order("detected_at", { ascending: false }).limit(MAX_AI_ITEMS),
      supabase.from("ai_recommendations").select("*").eq("establishment_id", establishmentId).eq("status", "active").order("created_at", { ascending: false }).limit(MAX_AI_ITEMS),
    ]);
    if (!anomalyError && !recommendationError && allowStaleRefresh && ((anomalyData || []).length > 0 || (recommendationData || []).length > 0)) {
      const hasCurrentRule = [...(anomalyData || []), ...(recommendationData || [])].some((row: any) => row.input_snapshot?.rule_version === AI_RULE_VERSION);
      if (!hasCurrentRule) {
        try {
          await geminiService.generateForEstablishment({
            selectedStartDate: `${selectedYear}-01-01`,
            selectedEndDate: `${selectedYear}-12-31`,
            label: `Year ${selectedYear}`,
          });
          return loadAiFindings(establishmentId, false);
        } catch (error) {
          console.error("Error refreshing stale establishment AI findings:", error);
          setAiAnomalies([]);
          setAiRecommendations([]);
          setAiError("Saved AI findings are outdated and could not be refreshed. Retry the analysis.");
          setAiLoading(false);
          return;
        }
      }
    }
    if (anomalyError || recommendationError) {
      console.error("Error loading establishment AI findings:", anomalyError || recommendationError);
      setAiError("AI findings could not be loaded. Retry from this Analytics page.");
    } else {
      const visibleAnomalies = (anomalyData || []).filter((row: any) => {
        const month = String(row.input_snapshot?.current_month || "");
        return !month || month.startsWith(String(selectedYear));
      });
      const visibleRecommendations = (recommendationData || []).filter((row: any) => {
        const snapshot = row.input_snapshot || {};
        const sameFinding = visibleAnomalies.some((anomaly: any) => String(anomaly.input_snapshot?.metric || "") === String(snapshot.metric || "") && String(anomaly.input_snapshot?.current_month || "") === String(snapshot.current_month || ""));
        const title = String(row.title || "").toLowerCase();
        return !sameFinding && !/complete reporting compliance maintained|reporting compliance maintained/.test(title);
      });
      setAiAnomalies(visibleAnomalies);
      setAiRecommendations(visibleRecommendations);
    }
    setAiLoading(false);
  };

  const refreshAiFindings = async () => {
    if (!establishment?.id) return;
    const range = getReportPeriodRange(trendPeriod);
    if (!range.startDate || !range.endDate || range.startDate > range.endDate) return;
    setAiLoading(true);
    setAiError(null);
    try {
      await geminiService.generateForEstablishment({
        selectedStartDate: range.startDate,
        selectedEndDate: range.endDate > todayInManila() ? todayInManila() : range.endDate,
        label: trendPeriod.type === "year" ? `Year ${trendPeriod.year}` : `${range.startDate} to ${range.endDate}`,
      });
      await loadAiFindings(establishment.id);
    } catch (error) {
      console.error("Error refreshing establishment AI findings:", error);
      setAiError("AI refresh failed. The saved findings remain available.");
      setAiLoading(false);
    }
  };

  const evidenceBoundDecisionSupport = (anomaly: any) => {
    const evidence = anomaly.input_snapshot || {};
    const selected = selectTourismRecommendationStrategies(evidence, {
      scope: "establishment",
      establishmentId: establishment?.id,
      establishmentName: establishment?.name,
      metric: String(evidence.metric || ""),
      periodLabel: String(evidence.current_month || "the selected reporting period"),
    });
    const firstAction = selected.actions[0];
    if (!firstAction) return null;
    return {
      insight_category: firstAction.action_category,
      data_limitations: ["This action uses verified report evidence and does not establish a cause", ...(selected.dataLimitations || [])],
      decision_implication: selected.decisionImplication,
      recommended_actions: selected.actions.slice(0, 2),
      validation_required: selected.actions.slice(0, 2).some((action) => action.validation_required),
    };
  };

  useEffect(() => { loadAnalytics(); }, []);
  useEffect(() => {
    if (establishment?.id) loadAiFindings(establishment.id, false);
  }, [selectedYear, establishment?.id]);

  const loadAnalytics = async () => {
    setLoading(true);
    setLoadError(null);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      setLoadError({ kind: "session-expired", message: "Your staff session has expired. Sign in again to continue." });
      setLoading(false);
      return;
    }
    const { data: profile, error: profileError } = await supabase.from("profiles").select("id, establishment_id").eq("id", user.id).maybeSingle();
    if (profileError) {
      console.error("Error fetching analytics profile:", profileError);
      setLoadError({ kind: "error", message: "The analytics service returned an error. Please retry." });
      setLoading(false);
      return;
    }
    if (!profile?.establishment_id) { setLoading(false); return; }

    const { data: establishmentData, error: establishmentError } = await supabase.from("establishments").select("id,name,type,total_rooms,reporting_mode").eq("id", profile.establishment_id).maybeSingle();
    if (establishmentError) {
      console.error("Error fetching analytics establishment:", establishmentError);
      setLoadError({ kind: "error", message: "The analytics service returned an error. Please retry." });
      setLoading(false);
      return;
    }
    const [visitorResult, accommodationResult] = await Promise.all([
      supabase.from("visitor_reports").select("id, report_date, created_at, total_guests, total_male, total_female, residence_type, status").eq("establishment_id", profile.establishment_id).order("report_date", { ascending: true }),
      supabase.from("accommodation_reports").select("id, report_date, created_at, total_rooms, total_occupied_rooms, total_check_ins, total_guest_nights, status").eq("establishment_id", profile.establishment_id).order("report_date", { ascending: true }),
    ]);
    if (visitorResult.error || accommodationResult.error) {
      console.error("Error fetching analytics reports:", visitorResult.error || accommodationResult.error);
      setLoadError({ kind: "error", message: "The analytics service returned an error. Please retry." });
      setLoading(false);
      return;
    }
    setEstablishment(establishmentData);
    setVisitorReports(((visitorResult.data || []) as VisitorReport[]).filter(isOfficialReport));
    setAccommodationReports(((accommodationResult.data || []) as AccommodationReport[]).filter(isOfficialReport));
    await loadAiFindings(profile.establishment_id);
    setLoading(false);
  };

  const mode = getEstablishmentReportingMode(establishment);
  const showVisitorAnalytics = canSubmitVisitorReport(establishment);
  const showAccommodationAnalytics = canSubmitAccommodationReport(establishment);
  const yearOptions = useMemo(() => {
    const years = [...visitorReports, ...accommodationReports]
      .map((report) => Number((report.report_date || report.created_at || "").slice(0, 4)))
      .filter((value) => Number.isFinite(value) && value > 2000);
    return Array.from(new Set([currentYear(), ...years])).sort((a, b) => b - a);
  }, [visitorReports, accommodationReports]);
  const selectedTrendRange = getReportPeriodRange(trendPeriod);
  const validTrendRange = Boolean(selectedTrendRange.startDate && selectedTrendRange.endDate && selectedTrendRange.startDate <= selectedTrendRange.endDate && selectedTrendRange.startDate <= todayInManila());
  const trendEnd = validTrendRange && selectedTrendRange.endDate > todayInManila() ? todayInManila() : selectedTrendRange.endDate;
  const trendRange = { startDate: selectedTrendRange.startDate, endDate: trendEnd };
  const comparisonOffset = comparisonYear - Number(selectedTrendRange.startDate.slice(0, 4));
  const comparisonRange = validTrendRange ? {
    startDate: sameDateInYear(selectedTrendRange.startDate, comparisonYear),
    endDate: sameDateInYear(trendEnd, Number(trendEnd.slice(0, 4)) + comparisonOffset),
  } : { startDate: "", endDate: "" };
  const reportInRange = (report: VisitorReport | AccommodationReport, range: { startDate: string; endDate: string }) => {
    const date = (report.report_date || report.created_at || "").slice(0, 10);
    return Boolean(range.startDate && range.endDate && date >= range.startDate && date <= range.endDate);
  };
  const scopedTrendVisitors = visitorReports.filter((report) => reportInRange(report, trendRange));
  const scopedTrendAccommodations = accommodationReports.filter((report) => reportInRange(report, trendRange));
  const scopedComparisonVisitors = visitorReports.filter((report) => reportInRange(report, comparisonRange));
  const scopedComparisonAccommodations = accommodationReports.filter((report) => reportInRange(report, comparisonRange));
  const trendMonthKeys = validTrendRange
    ? Array.from({ length: (Number(trendRange.endDate.slice(0, 4)) - Number(trendRange.startDate.slice(0, 4))) * 12 + Number(trendRange.endDate.slice(5, 7)) - Number(trendRange.startDate.slice(5, 7)) + 1 }, (_, index) => {
      const date = new Date(Date.UTC(Number(trendRange.startDate.slice(0, 4)), Number(trendRange.startDate.slice(5, 7)) - 1 + index, 1));
      return date.toISOString().slice(0, 7);
    })
    : [];
  const sumVisitors = (reports: VisitorReport[], key: string) => reports.reduce((sum, report) => sum + ((report.report_date || report.created_at || "").startsWith(key) ? toNumber(report.total_guests) : 0), 0);
  const sumCheckIns = (reports: AccommodationReport[], key: string) => reports.reduce((sum, report) => sum + ((report.report_date || report.created_at || "").startsWith(key) ? toNumber(report.total_check_ins) : 0), 0);
  const sumGuestNights = (reports: AccommodationReport[], key: string) => reports.reduce((sum, report) => sum + ((report.report_date || report.created_at || "").startsWith(key) ? toNumber(report.total_guest_nights) : 0), 0);
  const trendRows: TrendRow[] = trendMonthKeys.map((key) => {
    const comparisonKey = `${Number(key.slice(0, 4)) + comparisonOffset}-${key.slice(5, 7)}`;
    return {
      month: trendMonthLabel(key), monthKey: key,
      visitors: sumVisitors(scopedTrendVisitors, key),
      checkIns: sumCheckIns(scopedTrendAccommodations, key),
      guestNights: sumGuestNights(scopedTrendAccommodations, key),
      comparisonVisitors: sumVisitors(scopedComparisonVisitors, comparisonKey),
      comparisonCheckIns: sumCheckIns(scopedComparisonAccommodations, comparisonKey),
      comparisonGuestNights: sumGuestNights(scopedComparisonAccommodations, comparisonKey),
    };
  });
  const trendAnomalies = aiAnomalies.filter((anomaly) => {
    const month = String(anomaly.input_snapshot?.current_month || "");
    return /^\d{4}-\d{2}$/.test(month) && validTrendRange && month >= trendRange.startDate.slice(0, 7) && month <= trendRange.endDate.slice(0, 7);
  });
  const trendRecommendations = aiRecommendations.filter((recommendation) => {
    const month = String(recommendation.input_snapshot?.current_month || "");
    if (/^\d{4}-\d{2}$/.test(month)) return validTrendRange && month >= trendRange.startDate.slice(0, 7) && month <= trendRange.endDate.slice(0, 7);
    const saved = recommendation.input_snapshot?.analysis_period;
    return validTrendRange && saved && String(saved.selectedEndDate || saved.queryEnd || "") >= trendRange.startDate && String(saved.selectedStartDate || saved.queryStart || "") <= trendRange.endDate;
  });
  const modeMetrics = mode === "visitor" ? ["dayTourVisitors"] : mode === "accommodation" ? ["overnightGuestCheckIns"] : ["dayTourVisitors", "overnightGuestCheckIns"];
  const relatedMetrics = trendPattern === "seasonal-peak" ? ["seasonality"] : trendPattern === "unusual-decline" ? modeMetrics : [...modeMetrics, "seasonality"];
  const visibleAnomalies = trendAnomalies.filter((anomaly) => relatedMetrics.includes(String(anomaly.input_snapshot?.metric || "")));
  const visibleRecommendations = trendRecommendations.filter((recommendation) => relatedMetrics.includes(String(recommendation.input_snapshot?.metric || "")));
  const displayedAnomalies = selectedFindingId ? visibleAnomalies.filter((anomaly) => anomaly.id === selectedFindingId) : visibleAnomalies;
  const year = selectedYear;
  const visitorYearReports = visitorReports.filter((report) => (report.report_date || report.created_at || "").startsWith(String(year)));
  const accommodationYearReports = accommodationReports.filter((report) => (report.report_date || report.created_at || "").startsWith(String(year)));
  const visitorMonths = useMemo(() => buildVisitorMonthlySeries(visitorYearReports, year), [visitorYearReports, year]);
  const accommodationMonths = useMemo(() => buildAccommodationMonthlySeries(accommodationYearReports, year), [accommodationYearReports, year]);
  const residenceRange = getReportPeriodRange(residencePeriod);
  const residenceReports = visitorReports.filter((report) => {
    const date = (report.report_date || report.created_at || "").slice(0, 10);
    return date >= residenceRange.startDate && date <= residenceRange.endDate;
  });
  const currentResidenceData = useMemo(() => residenceTotals(residenceReports), [residenceReports]);
  const currentYearMale = visitorYearReports.reduce((sum, report) => sum + toNumber(report.total_male), 0);
  const currentYearFemale = visitorYearReports.reduce((sum, report) => sum + toNumber(report.total_female), 0);
  const demographicsReports = reportsForChart(visitorReports, demographicsPeriod);
  const demographicsMale = demographicsReports.reduce((sum, report) => sum + toNumber(report.total_male), 0);
  const demographicsFemale = demographicsReports.reduce((sum, report) => sum + toNumber(report.total_female), 0);
  const occupancyReports = reportsForChart(accommodationReports, occupancyPeriod);
  const occupancySeries = buildAccommodationHistoricalSeries(occupancyReports);
  const performanceVisitors = buildVisitorHistoricalSeries(reportsForChart(visitorReports, performancePeriod));
  const performanceAccommodations = buildAccommodationHistoricalSeries(reportsForChart(accommodationReports, performancePeriod));
  const performanceMonths = [...new Set([...performanceVisitors.map((month) => month.monthKey), ...performanceAccommodations.map((month) => month.monthKey)])].sort();
  const combinedPerformanceSeries = performanceMonths.map((key) => {
    const visitors = performanceVisitors.find((month) => month.monthKey === key);
    const accommodation = performanceAccommodations.find((month) => month.monthKey === key);
    return { month: trendMonthLabel(key), dayTour: visitors?.visitors ?? null, checkIns: accommodation?.checkIns ?? null, guestNights: accommodation?.guestNights ?? null };
  });
  const visitorBestMonth = visitorMonths.reduce((best, month) => month.visitors > best.visitors ? month : best, visitorMonths[0]);
  // A calendar month with no submitted report is missing, not a measured zero.
  const reportedVisitorMonths = visitorMonths.filter((month) => month.reportCount > 0 && month.monthKey <= todayInManila().slice(0, 7));
  const latestVisitorMonth = reportedVisitorMonths[reportedVisitorMonths.length - 1];
  const visitorKpiMonthLabel = latestVisitorMonth ? `${latestVisitorMonth.month} ${year}` : `No submitted reports in ${year}`;
  const reportedAccommodationMonths = accommodationMonths.filter((month) => month.reportCount > 0 && month.monthKey <= todayInManila().slice(0, 7));
  const latestAccommodationMonth = reportedAccommodationMonths[reportedAccommodationMonths.length - 1];
  const accommodationKpiMonthLabel = latestAccommodationMonth ? `${latestAccommodationMonth.month} ${year}` : `No submitted reports in ${year}`;
  const latestCommonVisitorMonth = reportedVisitorMonths.filter((month) => accommodationMonths.some((accommodation) => accommodation.monthKey === month.monthKey && accommodation.reportCount > 0)).pop();
  const latestCommonAccommodationMonth = accommodationMonths.find((month) => month.monthKey === latestCommonVisitorMonth?.monthKey);
  const combinedKpiMonthLabel = latestCommonVisitorMonth ? `${latestCommonVisitorMonth.month} ${year}` : `No month with both report types in ${year}`;
  const accommodationBestMonth = accommodationMonths.reduce((best, month) => month.checkIns > best.checkIns ? month : best, accommodationMonths[0]);
  const visitorTotal = visitorYearReports.reduce((sum, report) => sum + toNumber(report.total_guests), 0);
  const currentYearDemographicTotal = currentYearMale + currentYearFemale;
  const demographicValue: ReactNode = latestVisitorMonth && latestVisitorMonth.male + latestVisitorMonth.female > 0
    ? <span aria-label={`${latestVisitorMonth.male.toLocaleString()} Male / ${latestVisitorMonth.female.toLocaleString()} Female`} className="block whitespace-normal text-sm leading-tight sm:text-base lg:text-[clamp(0.75rem,1vw,1rem)]">{latestVisitorMonth.male.toLocaleString()} M / {latestVisitorMonth.female.toLocaleString()} F</span>
    : "No data";
  const combinedAverage = latestCommonVisitorMonth && latestCommonAccommodationMonth
    ? (latestCommonVisitorMonth.visitors + latestCommonAccommodationMonth.checkIns) / (latestCommonVisitorMonth.reportCount + latestCommonAccommodationMonth.reportCount)
    : null;

  if (loading) return <LoadingState label="Loading establishment analytics" />;
  if (loadError) return <DataState state={loadError.kind} message={loadError.message} onRetry={loadAnalytics} />;
  if (!establishment) return <DataState state="empty" message="No active establishment profile is assigned to this account." />;

  const visitorMetrics: AnalyticsMetric[] = [
    { label: "Monthly Day-tour Count", value: latestVisitorMonth ? latestVisitorMonth.visitors.toLocaleString() : "No data", helper: `${visitorKpiMonthLabel} · visitors`, icon: UsersRound, tone: "bg-emerald-50 text-emerald-700 ring-emerald-100" },
    { label: "Monthly Male Visitors", value: latestVisitorMonth ? latestVisitorMonth.male.toLocaleString() : "No data", helper: visitorKpiMonthLabel, icon: UsersRound, tone: "bg-sky-50 text-sky-700 ring-sky-100" },
    { label: "Monthly Female Visitors", value: latestVisitorMonth ? latestVisitorMonth.female.toLocaleString() : "No data", helper: visitorKpiMonthLabel, icon: UsersRound, tone: "bg-rose-50 text-rose-700 ring-rose-100" },
    { label: "Best Performing Month", value: visitorYearReports.length ? visitorBestMonth?.month || "No data" : "No data", helper: visitorYearReports.length ? `${(visitorBestMonth?.visitors || 0).toLocaleString()} visitors · ${year}` : `No submitted reports in ${year}`, icon: TrendingUp, tone: "bg-violet-50 text-violet-700 ring-violet-100" },
  ];
  const accommodationMetrics: AnalyticsMetric[] = [
    { label: "Monthly Average Occupied Rooms", value: latestAccommodationMonth ? latestAccommodationMonth.averageOccupiedRooms.toFixed(2) : "No data", helper: `${accommodationKpiMonthLabel} · occupied rooms per report`, icon: BedDouble, tone: "bg-violet-50 text-violet-700 ring-violet-100" },
    { label: "Monthly Average Guest Per Room", value: latestAccommodationMonth ? latestAccommodationMonth.guestsPerRoom.toFixed(2) : "No data", helper: accommodationKpiMonthLabel, icon: UsersRound, tone: "bg-emerald-50 text-emerald-700 ring-emerald-100" },
    { label: "Monthly Total Check-ins", value: latestAccommodationMonth ? latestAccommodationMonth.checkIns.toLocaleString() : "No data", helper: accommodationKpiMonthLabel, icon: UsersRound, tone: "bg-sky-50 text-sky-700 ring-sky-100" },
    { label: "Monthly Average Guest Night", value: latestAccommodationMonth ? latestAccommodationMonth.guestNightAverage.toFixed(2) : "No data", helper: `${accommodationKpiMonthLabel} · nights per check-in`, icon: Moon, tone: "bg-amber-50 text-amber-700 ring-amber-100" },
    { label: "Best Performing Month", value: accommodationYearReports.length ? accommodationBestMonth?.month || "No data" : "No data", helper: accommodationYearReports.length ? `${(accommodationBestMonth?.checkIns || 0).toLocaleString()} check-ins · ${(accommodationBestMonth?.guestNights || 0).toLocaleString()} guest nights` : `No submitted reports in ${year}`, icon: TrendingUp, tone: "bg-violet-50 text-violet-700 ring-violet-100" },
  ];
  const combinedMetrics: AnalyticsMetric[] = [
    { label: "Monthly Day-tour Arrivals", value: latestVisitorMonth ? latestVisitorMonth.visitors.toLocaleString() : "No data", helper: visitorKpiMonthLabel, icon: UsersRound, tone: "bg-emerald-50 text-emerald-700 ring-emerald-100" },
    { label: "Monthly Total Check-ins", value: latestAccommodationMonth ? latestAccommodationMonth.checkIns.toLocaleString() : "No data", helper: accommodationKpiMonthLabel, icon: UsersRound, tone: "bg-sky-50 text-sky-700 ring-sky-100" },
    { label: "Monthly Average Arrivals", value: combinedAverage !== null ? combinedAverage.toFixed(2) : "No data", helper: `${combinedKpiMonthLabel} · day-tour + check-ins/report`, icon: Calendar, tone: "bg-cyan-50 text-cyan-700 ring-cyan-100" },
    { label: "Monthly Demographics", value: demographicValue, helper: visitorKpiMonthLabel, icon: PieChart, tone: "bg-violet-50 text-violet-700 ring-violet-100" },
    { label: "Monthly Average Occupied Rooms", value: latestAccommodationMonth ? latestAccommodationMonth.averageOccupiedRooms.toFixed(2) : "No data", helper: `${accommodationKpiMonthLabel} · occupied rooms per report`, icon: BedDouble, tone: "bg-purple-50 text-purple-700 ring-purple-100" },
    { label: "Monthly Average Guests per Room", value: latestAccommodationMonth ? latestAccommodationMonth.guestsPerRoom.toFixed(2) : "No data", helper: accommodationKpiMonthLabel, icon: UsersRound, tone: "bg-rose-50 text-rose-700 ring-rose-100" },
    { label: "Best Performing Month", value: accommodationYearReports.length ? accommodationBestMonth?.month || "No data" : "No data", helper: accommodationYearReports.length ? `${(accommodationBestMonth?.checkIns || 0).toLocaleString()} check-ins · ${(accommodationBestMonth?.guestNights || 0).toLocaleString()} guest nights` : `No submitted reports in ${year}`, icon: TrendingUp, tone: "bg-violet-50 text-violet-700 ring-violet-100" },
  ];

  const changeTrendPeriod = (next: ReportPeriodSelection) => {
    const customYear = next.type === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(next.startDate || "") ? Number(next.startDate!.slice(0, 4)) : next.year;
    setTrendPeriod({ ...next, year: customYear });
    setSelectedYear(customYear);
    if (customYear !== trendPeriod.year && comparisonYear === customYear) setComparisonYear(customYear - 1);
    setSelectedFindingId(null);
  };
  const trendPanel = (title: string, trendMode: TrendMode) => (
    <section id="analytics-trends" className="analytics-viewport-section analytics-neumorphic-section min-w-0 rounded-[2rem] p-4 sm:p-5 lg:p-6" aria-label={title}>
      <div className="analytics-section-header flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="analytics-title-icon"><TrendingUp aria-hidden="true" /></span>
          <h3 className="text-base font-semibold text-gray-900 sm:text-lg">{title} ({trendPeriod.year})</h3>
        </div>
      </div>
      <div className="analytics-trends-grid mt-4 min-h-0 flex-1">
        <div className="analytics-chart-column min-w-0">
          <div className="analytics-chart-controls" aria-label="Tourism pattern chart filter">
            <div className="analytics-trend-filter-box [&_select]:!min-h-10 [&_select]:!py-2.5 [&_select]:!text-sm">
              <div className="flex w-full min-w-0 flex-wrap items-end gap-3">
                <div className="min-w-0 max-w-full">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Period · {trendPeriod.type === "year" ? "Year" : trendPeriod.type === "quarter" ? "Year / quarter" : trendPeriod.type === "week" ? "Year / week" : trendPeriod.type === "month" ? "Month" : "Date range"}</p>
                  <ReportPeriodFilter value={trendPeriod} availableYears={yearOptions} onChange={changeTrendPeriod} className="w-full max-w-full sm:w-auto" />
                </div>
                <div className="w-28 min-w-0">
                  <label htmlFor="staff-trends-comparison-year" className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Compare with</label>
                  <select id="staff-trends-comparison-year" value={comparisonYear} onChange={(event) => { setComparisonYear(Number(event.target.value)); setSelectedFindingId(null); }} aria-label="Select comparison year" className={`${filterSelectClass} w-full`}>
                    {[...new Set([...yearOptions, trendPeriod.year - 1, comparisonYear])].sort((a, b) => b - a).map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div className="analytics-pattern-heading mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Show pattern on this chart</p>
              <button type="button" onClick={() => { setTrendPattern("all"); setSelectedFindingId(null); }} className="text-xs font-semibold text-[#193364] underline underline-offset-2">Reset chart filter</button>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Tourism pattern filter">
              {([{ value: "all", label: "All patterns" }, { value: "unusual-decline", label: trendMode === "accommodation" ? "Unusual check-in decline" : "Unusual visitor decline" }, { value: "seasonal-peak", label: "Seasonal pattern" }] as const).map((option) => <button key={option.value} type="button" aria-pressed={trendPattern === option.value} onClick={() => { setTrendPattern(option.value); setSelectedFindingId(null); }} className={`analytics-pattern-button rounded-full px-3 py-2 text-xs font-semibold transition ${trendPattern === option.value ? "is-active" : ""}`}>{option.label}</button>)}
            </div>
          </div>
          {validTrendRange ? <ScopedVisitorTrendsChart rows={trendRows} comparisonYear={comparisonYear} mode={trendMode} pattern={trendPattern} anomalies={trendAnomalies} /> : <p role="status" className="mt-6 text-sm text-slate-600">Select a valid date range to view this chart.</p>}
        </div>
      </div>
    </section>
  );

  const aiPanel = (
    <aside className="analytics-ai-panel analytics-neumorphic-section min-w-0" aria-labelledby="staff-analytics-ai-heading">
      <div className="analytics-ai-sticky-header mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 id="staff-analytics-ai-heading" className="text-sm font-semibold text-slate-900">Related AI findings and recommendations</h4>
        <div className="flex items-center gap-2">
          {selectedFindingId && <button type="button" onClick={() => setSelectedFindingId(null)} className="rounded-full border border-[#BED9FB] px-3 py-2 text-xs font-semibold text-[#193364]">× Exit details</button>}
          <button type="button" onClick={refreshAiFindings} disabled={aiLoading || !validTrendRange} className="inline-flex items-center gap-2 rounded-xl bg-[#193364] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0E5A72] disabled:cursor-not-allowed disabled:opacity-60">
            <RefreshCw className={`size-4 ${aiLoading ? "animate-spin" : ""}`} aria-hidden="true" />
            {aiLoading ? "Refreshing…" : "Refresh AI analysis"}
          </button>
        </div>
      </div>
      <div className="analytics-ai-scroll-body min-h-0 min-[900px]:flex-1 min-[900px]:overflow-y-auto min-[900px]:overscroll-contain" aria-busy={aiLoading}>
        {aiError && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{aiError}</p>}
        {aiLoading && <p role="status" className="mb-3 text-xs text-slate-600">Loading related AI findings…</p>}
        {!aiError && !aiLoading && displayedAnomalies.length === 0 && visibleRecommendations.length === 0 && <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">No evidence-matched finding is available for this chart yet. Refresh AI analysis to generate current metric-specific guidance.</p>}
        <div className="grid grid-cols-1 gap-3">
          {displayedAnomalies.map((anomaly) => {
            const decisionSupport = evidenceBoundDecisionSupport(anomaly);
            return <AiAnomalyCard key={anomaly.id} {...anomaly} className="[&_.analytics-ai-finding-body>div:first-of-type]:![font-size:inherit] [&_.analytics-ai-finding-body>div:first-of-type]:!leading-[inherit]" establishments={{ name: establishment.name || "This establishment" }} onSelect={() => setSelectedFindingId(anomaly.id)} selected={selectedFindingId === anomaly.id} decisionSupport={decisionSupport} aiRecommendation={decisionSupport?.recommended_actions?.[0]?.action_description || null} showRecommendationUnavailable={!decisionSupport} evidenceHref="#staff-analytics-charts" evidenceLabel="analytics charts" />;
          })}
          {!selectedFindingId && displayedAnomalies.length === 0 && visibleRecommendations.slice(0, 2).map((recommendation) => <AiRecommendationCard key={recommendation.id} {...recommendation} evidenceHref="#staff-analytics-charts" evidenceLabel="analytics charts" />)}
        </div>
      </div>
    </aside>
  );

  const residencePeriodLabel = residencePeriod.type === "year" ? String(residencePeriod.year)
    : residencePeriod.type === "quarter" ? `Q${residencePeriod.quarter} ${residencePeriod.year}`
    : residencePeriod.type === "week" ? `Week ${residencePeriod.week} ${residencePeriod.year}`
    : `${monthNames[residencePeriod.month]} ${residencePeriod.year}`;
  const residenceSelectionValue = residencePeriod.type === "year" ? String(residencePeriod.year)
    : `${residencePeriod.year}-${residencePeriod.type === "quarter" ? residencePeriod.quarter : residencePeriod.type === "week" ? residencePeriod.week : residencePeriod.month}`;
  const residenceSelectionOptions = residencePeriod.type === "year"
    ? yearOptions.map((option) => ({ value: String(option), label: String(option) }))
    : yearOptions.flatMap((option) => Array.from({ length: residencePeriod.type === "quarter" ? 4 : residencePeriod.type === "week" ? 53 : 12 }, (_, index) => ({
        value: `${option}-${residencePeriod.type === "month" ? index : index + 1}`,
        label: residencePeriod.type === "quarter" ? `Q${index + 1} · ${option}` : residencePeriod.type === "week" ? `Week ${index + 1} · ${option}` : `${monthNames[index]} ${option}`,
      })));
  const residencePanel = (
    <section className={chartClass} aria-label="Visitor Demographics by Residence">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="[&>div]:mb-0"><ChartTitle icon={BarChart3}>Visitor Demographics by Residence ({residencePeriodLabel})</ChartTitle></div>
        <div className="flex min-w-0 flex-wrap items-end gap-3" role="group" aria-label="Residence demographics period filters">
          <div className="flex flex-col gap-1">
            <label htmlFor="staff-residence-period" className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Period</label>
            <select id="staff-residence-period" value={residencePeriod.type} onChange={(event) => setResidencePeriod({ ...residencePeriod, type: event.target.value as "year" | "quarter" | "week" | "month" })} aria-label="Select residence demographics period" className={`${filterSelectClass} w-28`}>
              <option value="year">Year</option><option value="quarter">Quarter</option><option value="week">Week</option><option value="month">Month</option>
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor="staff-residence-selection" className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{residencePeriod.type === "year" ? "Year" : residencePeriod.type === "quarter" ? "Quarter" : residencePeriod.type === "week" ? "Week" : "Month"}</label>
            <select id="staff-residence-selection" value={residenceSelectionValue} onChange={(event) => {
              const [nextYear, nextValue] = event.target.value.split("-").map(Number);
              setResidencePeriod({ ...residencePeriod, year: nextYear, ...(residencePeriod.type === "quarter" ? { quarter: nextValue } : residencePeriod.type === "week" ? { week: nextValue } : residencePeriod.type === "month" ? { month: nextValue } : {}) });
            }} aria-label="Select residence demographics reporting period" title={residencePeriod.type === "week" ? getReportWeekLabel(residencePeriod.year, residencePeriod.week) : undefined} className={`${filterSelectClass} w-40 max-w-full`}>
              {residenceSelectionOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </div>
      </div>
      {currentResidenceData.some((entry) => entry.visitors > 0) ? <ResidencePieChart data={currentResidenceData} /> : <p role="status" className="py-10 text-sm text-slate-600">{residenceReports.length ? `No residence visitor counts recorded for ${residencePeriodLabel}.` : `No submitted visitor residence data for ${residencePeriodLabel}.`}</p>}
    </section>
  );

  const occupancyPanel = (
    <FilteredChartPanel title="Occupancy Rate and Guests per Room Trend" icon={TrendingUp} selection={occupancyPeriod} onChange={setOccupancyPeriod} years={yearOptions} hasReports={occupancyReports.length > 0}>
      <ResponsiveContainer width="100%" height={340}><AreaChart data={occupancySeries}><CartesianGrid strokeDasharray="3 3" vertical={true} horizontal={true} /><XAxis dataKey="month" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Area type="monotone" dataKey="occupancyRate" stroke="#193364" fill="#193364" fillOpacity={0.2} dot={{ r: 3, strokeWidth: 1, fill: "#193364" }} activeDot={{ r: 5 }} strokeWidth={2} name="Occupancy Rate %" /><Area type="monotone" dataKey="guestsPerRoom" stroke="#D69A3A" fill="#D69A3A" fillOpacity={0.2} dot={{ r: 3, strokeWidth: 1, fill: "#D69A3A" }} activeDot={{ r: 5 }} strokeWidth={2} name="Guests per Room" /></AreaChart></ResponsiveContainer>
    </FilteredChartPanel>
  );
  const demographicsPanel = (
    <FilteredChartPanel title="Visitor Demographics" icon={PieChart} selection={demographicsPeriod} onChange={setDemographicsPeriod} years={yearOptions} hasReports={demographicsReports.length > 0}>
      <ResponsiveContainer width="100%" height={300}><BarChart data={[{ group: "Visitors", male: demographicsMale, female: demographicsFemale }]}><CartesianGrid strokeDasharray="3 3" vertical={true} horizontal={true} /><XAxis dataKey="group" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="male" fill="#193364" name="Male" /><Bar dataKey="female" fill="#D69A3A" name="Female" /></BarChart></ResponsiveContainer>
    </FilteredChartPanel>
  );
  const performancePanel = (
    <FilteredChartPanel title="Monthly Performance Overview" icon={BarChart3} selection={performancePeriod} onChange={setPerformancePeriod} years={yearOptions} hasReports={performanceMonths.length > 0}>
      <ResponsiveContainer width="100%" height={340}><BarChart data={combinedPerformanceSeries}><CartesianGrid strokeDasharray="3 3" vertical={true} horizontal={true} /><XAxis dataKey="month" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="dayTour" fill="#193364" name="Day-tour Visitors" /><Bar dataKey="checkIns" fill="#D69A3A" name="Guest Check-ins" /><Bar dataKey="guestNights" fill="#6C9772" name="Guest Nights" /></BarChart></ResponsiveContainer>
    </FilteredChartPanel>
  );

  return (
    <div className="analytics-page space-y-6" data-staff-analytics-mode={mode}>
      <PageHero
        eyebrow="Establishment portal"
        title="Establishment Analytics"
        description={`Yearly and monthly performance for ${establishment.name || "your establishment"}.`}
        compact
      />

      <div id="staff-analytics-charts" className="space-y-6">

      {mode === "visitor" && showVisitorAnalytics && <>
        <MetricGrid metrics={visitorMetrics} />
        <div className={`${trendsRowClass} analytics-trends-layout`}>
          {trendPanel("Visitor Count Trends", "visitor")}
          {aiPanel}
        </div>
        {residencePanel}
      </>}

      {mode === "accommodation" && showAccommodationAnalytics && <>
        <MetricGrid metrics={accommodationMetrics} />
        <div className={`${trendsRowClass} analytics-trends-layout`}>
          {trendPanel("Monthly Performance Overview", "accommodation")}
          {aiPanel}
        </div>
        {occupancyPanel}
      </>}

      {mode === "both" && showVisitorAnalytics && showAccommodationAnalytics && <>
        <MetricGrid metrics={combinedMetrics} />
        <div className={`${trendsRowClass} analytics-trends-layout`}>
          {trendPanel("Arrival & Visitor Trends", "both")}
          {aiPanel}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {demographicsPanel}
          {residencePanel}
        </div>
        {performancePanel}
        {occupancyPanel}
      </>}
      </div>
    </div>
  );
}