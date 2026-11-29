type Props = { label: string; variant?: "chart" | "rows" | "compact" };

/** Overlay only the data well that owns this indicator, never its controls. */
export default function AnalyticsSkeleton({ label, variant = "rows" }: Props) {
  return <div className={`analytics-module-skeleton is-${variant}`} role="status" aria-live="polite" aria-label={`${label} loading`}>
    <span className="sr-only">Loading {label} for the selected filters…</span>
    {variant === "chart" ? <div className="analytics-skeleton-line is-chart" aria-hidden="true" />
      : variant === "compact" ? <div className="analytics-skeleton-line is-row" aria-hidden="true" />
        : <><div className="analytics-skeleton-line is-row" aria-hidden="true" /><div className="analytics-skeleton-line is-row" aria-hidden="true" /><div className="analytics-skeleton-line is-row" aria-hidden="true" /></>}
  </div>;
}
