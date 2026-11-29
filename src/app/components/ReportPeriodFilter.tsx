import type { ReportPeriodSelection, ReportPeriodType } from "../../lib/reportPeriod";
import { monthNames, periodToMonthValue, getReportWeekLabel } from "../../lib/reportPeriod";

interface Props {
  value: ReportPeriodSelection;
  availableYears: number[];
  onChange: (value: ReportPeriodSelection) => void;
  className?: string;
  /** Opt-in comparison mode for Trends; other period filters stay independent. */
  comparison?: { enabled: boolean; year: number; period: ReportPeriodSelection; onToggle: (enabled: boolean) => void; onYearChange: (year: number) => void; onPeriodChange: (value: ReportPeriodSelection) => void; yearExternallyControlled?: boolean };
}

const periodOptions: Array<{ value: ReportPeriodType; label: string }> = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "week", label: "Week" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom range" },
];

const selectClass = "min-w-0 rounded-2xl border border-[#D2D8E0] bg-[#E8EDF2] px-3 py-2.5 text-sm text-[#3D4852] shadow-[inset_3px_3px_7px_rgba(163,177,198,0.35),inset_-3px_-3px_7px_rgba(255,255,255,0.7)] outline-none transition focus:border-[#8FC9DC] focus:ring-2 focus:ring-[#8FC9DC]/50 sm:px-4";

export default function ReportPeriodFilter({ value, availableYears, onChange, className = "", comparison }: Props) {
  const years = comparison ? [...new Set([...availableYears, value.year, value.year - 1, comparison.year])].sort((a, b) => a - b) : availableYears.length > 0 ? availableYears : [value.year];
  const monthValue = periodToMonthValue(value);

  const layoutClass = comparison?.enabled ? "grid grid-cols-[116px_minmax(0,1fr)] gap-2" : value.type === "custom"
    ? "grid grid-cols-1 gap-2 sm:grid-cols-[116px_minmax(0,1fr)_minmax(0,1fr)]"
    : value.type === "month"
    ? "grid grid-cols-[116px_minmax(0,1fr)] gap-2 sm:grid-cols-[116px_190px] lg:grid-cols-[116px_minmax(190px,1fr)]"
    : value.type === "quarter"
      ? "grid grid-cols-[116px_96px_76px] gap-2"
      : value.type === "week"
        ? "grid grid-cols-[116px_96px_minmax(0,1fr)] gap-2 sm:grid-cols-[116px_96px_310px] lg:grid-cols-[116px_96px_minmax(0,1fr)]"
        : "grid grid-cols-[116px_96px] gap-2";

  return (
    <div className={`min-w-0 ${layoutClass} ${className}`}>
      <select
        value={comparison?.enabled ? "compare" : value.type}
        onChange={(event) => {
          if (event.target.value === "compare") comparison?.onToggle(true);
          else {
            comparison?.onToggle(false);
            onChange({ ...value, type: event.target.value as ReportPeriodType });
          }
        }}
        className={`${selectClass} w-full min-w-0`}
        aria-label="Select reporting period type"
      >
        {periodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        {comparison && <option value="compare">Compare with</option>}
      </select>

      {comparison?.enabled ? (
        <div className="analytics-comparison-controls min-w-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <span className="sr-only">{value.type === "year" ? `Year ${value.year}` : `${value.type} ${value.year}`} vs</span>
          <select value={comparison.period.type} onChange={(event) => comparison.onPeriodChange({ ...comparison.period, type: event.target.value as ReportPeriodType })} className={`${selectClass} w-full min-w-0`} aria-label="Select comparison period">
            {periodOptions.filter((option) => option.value !== "custom").map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {!comparison.yearExternallyControlled && <select value={comparison.year} onChange={(event) => comparison.onYearChange(Number(event.target.value))} className={`${selectClass} w-full min-w-0`} aria-label="Select comparison year">
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>}
          {comparison.period.type === "month" && <select value={comparison.period.month} onChange={(event) => comparison.onPeriodChange({ ...comparison.period, month: Number(event.target.value) })} className={`${selectClass} w-full min-w-0`} aria-label="Select comparison month">
            {monthNames.map((month, index) => <option key={month} value={index}>{month}</option>)}
          </select>}
          {comparison.period.type === "quarter" && <select value={comparison.period.quarter} onChange={(event) => comparison.onPeriodChange({ ...comparison.period, quarter: Number(event.target.value) })} className={`${selectClass} w-full min-w-0`} aria-label="Select comparison quarter">
            {[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>Q{quarter}</option>)}
          </select>}
          {comparison.period.type === "week" && <select value={comparison.period.week} onChange={(event) => comparison.onPeriodChange({ ...comparison.period, week: Number(event.target.value) })} className={`${selectClass} w-full min-w-0`} aria-label="Select comparison week">
            {Array.from({ length: 53 }, (_, index) => index + 1).map((week) => <option key={week} value={week}>{getReportWeekLabel(comparison.year, week)}</option>)}
          </select>}
        </div>
      ) : value.type === "month" ? (
        <select
          value={monthValue}
          onChange={(event) => {
            const [year, month] = event.target.value.split("-").map(Number);
            onChange({ ...value, year, month: month - 1 });
          }}
          className={`${selectClass} w-full min-w-0`}
          aria-label="Select reporting month"
        >
          {years.flatMap((year) => monthNames.map((month, index) => (
            <option key={`${year}-${index + 1}`} value={`${year}-${String(index + 1).padStart(2, "0")}`}>
              {month} {year}
            </option>
          )))}
        </select>
      ) : value.type === "week" ? (
        <>
          <select
            value={value.year}
            onChange={(event) => onChange({ ...value, year: Number(event.target.value) })}
            className={`${selectClass} w-full min-w-0`}
            aria-label="Select reporting year"
          >
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          <select
            value={value.week}
            onChange={(event) => onChange({ ...value, week: Number(event.target.value) })}
            className={`${selectClass} w-full min-w-0`}
            aria-label="Select reporting week"
          >
            {Array.from({ length: 53 }, (_, index) => index + 1).map((week) => (
              <option key={week} value={week}>{getReportWeekLabel(value.year, week)}</option>
            ))}
          </select>
        </>
      ) : value.type === "custom" ? (
        <>
          <input type="date" value={value.startDate || ""} onChange={(event) => onChange({ ...value, startDate: event.target.value })} className={selectClass} aria-label="Custom range start date" />
          <input type="date" value={value.endDate || ""} onChange={(event) => onChange({ ...value, endDate: event.target.value })} className={selectClass} aria-label="Custom range end date" />
        </>
      ) : (
        <>
          <select
            value={value.year}
            onChange={(event) => onChange({ ...value, year: Number(event.target.value) })}
            className={`${selectClass} w-full min-w-0`}
            aria-label="Select reporting year"
          >
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          {value.type === "quarter" && (
            <select
              value={value.quarter}
              onChange={(event) => onChange({ ...value, quarter: Number(event.target.value) })}
              className={`${selectClass} w-[76px] shrink-0`}
              aria-label="Select reporting quarter"
            >
              {[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>Q{quarter}</option>)}
            </select>
          )}
        </>
      )}
    </div>
  );
}
