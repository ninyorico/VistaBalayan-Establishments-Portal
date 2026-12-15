export type ScopedSeasonalSeries = { key: string; label: string; kind: "visitors" | "checkIns" };
export type ScopedSeasonalRow = { month: string; [seriesKey: string]: string | number };

export type TrendPeriod = {
  type: "year" | "quarter" | "month" | "week" | "custom";
  year: number;
  month: number;
  quarter: number;
  week: number;
};

export type TrendBucket = {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
};

const toDate = (value: string) => new Date(`${value}T00:00:00Z`);
const formatDate = (value: Date) => value.toISOString().slice(0, 10);
const addDays = (value: Date, amount: number) => {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
};

const monthLabel = (month: number) => new Date(Date.UTC(2000, month, 1)).toLocaleString("default", { month: "short", timeZone: "UTC" });

/** Build the visible X-axis at the same granularity as the selected period. */
export function buildTrendBuckets(period: TrendPeriod, range: { startDate: string; endDate: string }): TrendBucket[] {
  if (period.type === "year") {
    return Array.from({ length: 12 }, (_, index) => {
      const start = new Date(Date.UTC(period.year, index, 1));
      const end = new Date(Date.UTC(period.year, index + 1, 0));
      return { key: `${period.year}-${String(index + 1).padStart(2, "0")}`, label: monthLabel(index), startDate: formatDate(start), endDate: formatDate(end) };
    });
  }

  if (period.type === "quarter") {
    const firstMonth = (period.quarter - 1) * 3;
    return Array.from({ length: 3 }, (_, index) => {
      const month = firstMonth + index;
      const start = new Date(Date.UTC(period.year, month, 1));
      const end = new Date(Date.UTC(period.year, month + 1, 0));
      return { key: `${period.year}-${String(month + 1).padStart(2, "0")}`, label: monthLabel(month), startDate: formatDate(start), endDate: formatDate(end) };
    });
  }

  const start = toDate(range.startDate);
  const end = toDate(range.endDate);
  if (period.type === "month") {
    const days = end.getUTCDate();
    return Array.from({ length: Math.ceil(days / 7) }, (_, index) => {
      const bucketStart = addDays(start, index * 7);
      const bucketEnd = new Date(Math.min(addDays(bucketStart, 6).getTime(), end.getTime()));
      return { key: `${period.year}-${String(period.month + 1).padStart(2, "0")}-W${index + 1}`, label: `Week ${index + 1}`, startDate: formatDate(bucketStart), endDate: formatDate(bucketEnd) };
    });
  }

  const dayCount = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
  if (period.type === "week" || dayCount <= 31) {
    return Array.from({ length: dayCount }, (_, index) => {
      const day = addDays(start, index);
      const label = day.toLocaleString("default", { weekday: "short", day: "numeric", timeZone: "UTC" });
      return { key: formatDate(day), label, startDate: formatDate(day), endDate: formatDate(day) };
    });
  }

  const buckets: TrendBucket[] = [];
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor <= end) {
    const monthEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0));
    const bucketStart = cursor < start ? start : cursor;
    const bucketEnd = monthEnd > end ? end : monthEnd;
    buckets.push({ key: `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`, label: monthLabel(cursor.getUTCMonth()), startDate: formatDate(bucketStart), endDate: formatDate(bucketEnd) });
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return buckets;
}

export const getTrendBucketKey = (date: string, buckets: TrendBucket[]) => {
  const match = buckets.find((bucket) => date >= bucket.startDate && date <= bucket.endDate);
  return match?.key || null;
};

type Establishment = { id: string; name: string };
type Report = { establishment_id: string; report_date: string };
type VisitorReport = Report & { total_guests: number | null };
type AccommodationReport = Report & { total_check_ins: number | null };

/** Preserve one line per selected establishment and service, not a merged cohort. */
export function buildScopedSeasonalSeries(
  months: string[],
  establishments: Establishment[],
  visitors: VisitorReport[],
  accommodations: AccommodationReport[],
  bucketForDate: (date: string) => string | null = (date) => date.slice(0, 7),
): { rows: ScopedSeasonalRow[]; series: ScopedSeasonalSeries[] } {
  const names = new Map(establishments.map((establishment) => [establishment.id, establishment.name]));
  const monthSet = new Set(months);
  const totals = new Map<string, number>();
  const accumulate = (rows: Report[], kind: ScopedSeasonalSeries["kind"], valueOf: (row: Report) => number | null) => {
    for (const row of rows) {
      const month = bucketForDate(row.report_date);
      const value = valueOf(row);
      if (!month || !names.has(row.establishment_id) || !monthSet.has(month) || value == null || !Number.isFinite(value)) continue;
      const key = `${month}:${kind}:${row.establishment_id}`;
      totals.set(key, (totals.get(key) || 0) + value);
    }
  };
  accumulate(visitors, "visitors", (row) => (row as VisitorReport).total_guests);
  accumulate(accommodations, "checkIns", (row) => (row as AccommodationReport).total_check_ins);
  const series: ScopedSeasonalSeries[] = [];
  for (const kind of ["visitors", "checkIns"] as const) {
    for (const establishment of establishments) {
      if (months.some((month) => totals.has(`${month}:${kind}:${establishment.id}`))) {
        series.push({
          key: `${kind}:${establishment.id}`,
          label: `${establishment.name} ${kind === "visitors" ? "visitors" : "guest check-ins"}`,
          kind,
        });
      }
    }
  }
  const rows = months.map((month) => {
    const row: ScopedSeasonalRow = { month };
    for (const item of series) {
      const value = totals.get(`${month}:${item.key}`);
      if (value !== undefined) row[item.key] = value;
    }
    return row;
  });
  return { rows, series };
}
