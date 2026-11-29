export type ScopedSeasonalSeries = { key: string; label: string; kind: "visitors" | "checkIns" };
export type ScopedSeasonalRow = { month: string; [seriesKey: string]: string | number };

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
): { rows: ScopedSeasonalRow[]; series: ScopedSeasonalSeries[] } {
  const names = new Map(establishments.map((establishment) => [establishment.id, establishment.name]));
  const monthSet = new Set(months);
  const totals = new Map<string, number>();
  const accumulate = (rows: Report[], kind: ScopedSeasonalSeries["kind"], valueOf: (row: Report) => number | null) => {
    for (const row of rows) {
      const month = row.report_date.slice(0, 7);
      const value = valueOf(row);
      if (!names.has(row.establishment_id) || !monthSet.has(month) || value == null || !Number.isFinite(value)) continue;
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
