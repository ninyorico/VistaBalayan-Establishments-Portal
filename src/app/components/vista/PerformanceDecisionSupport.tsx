import { useMemo, useState } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import type { PerformanceScoreRow } from '../../../lib/establishmentPerformanceScores';
import { geminiService } from '../../../services/geminiService';

type Category = 'daytour' | 'overnight';
export type PerformanceComparisonEvidence = {
  id: string;
  name: string;
  category: Category;
  visitors: number | null;
  reportingCoverage: number | null;
};

type AiResult = {
  headline: string;
  summary: string;
  drivers: string[];
  recommendations: string[];
  limitations: string[];
  generatedBy?: string;
};

type Props = {
  scores: PerformanceScoreRow[];
  comparisonEvidence: PerformanceComparisonEvidence[];
  periodLabel: string;
  comparisonLabel: string;
  category: Category;
};

const labels = { daytour: 'Day Tour', overnight: 'Accommodation' } as const;
const scoreValue = (value: number | null | undefined) => value == null ? null : Number(value.toFixed(1));

const buildFallback = (scores: PerformanceScoreRow[], comparison: PerformanceComparisonEvidence[], category: Category, periodLabel: string, comparisonLabel: string): AiResult => {
  const cohort = scores.filter((row) => row.category === category);
  const eligible = cohort.filter((row) => row.eligible && row.score !== null).sort((a, b) => (b.score || 0) - (a.score || 0));
  const currentTop = eligible[0];
  const comparisonTop = comparison.filter((row) => row.category === category && row.visitors != null).sort((a, b) => (b.visitors || 0) - (a.visitors || 0))[0];
  if (!currentTop) return {
    headline: `${labels[category]} performance evidence is incomplete`,
    summary: `No establishment has all four score indicators for ${periodLabel}. The system will not infer a top performer from incomplete evidence.`,
    drivers: [],
    recommendations: ['Complete comparable visitor and reporting evidence before using the ranking for resource decisions.'],
    limitations: ['Customer-service impact is not directly measured by this dashboard.'],
  };
  const score = currentTop;
  const drivers = [
    score.volumeScore != null ? `Visitor volume contributed ${scoreValue(score.volumeScore)} / 100 before weighting.` : null,
    score.growthScore != null ? `Comparable growth contributed ${scoreValue(score.growthScore)} / 100 before weighting.` : null,
    score.satisfactionScore != null ? `Rating evidence contributed ${scoreValue(score.satisfactionScore)} / 100 before weighting from ${score.ratingCount} eligible ratings.` : null,
    score.completenessScore != null ? `Reporting completeness contributed ${scoreValue(score.completenessScore)} / 100 before weighting.` : null,
  ].filter(Boolean) as string[];
  return {
    headline: `${score.name} leads the ${labels[category]} cohort for ${periodLabel}`,
    summary: `${score.name} has the highest eligible composite score (${score.score?.toFixed(2)}). The result is based on the four displayed indicators, not an inferred customer-service cause. ${comparisonTop ? `${comparisonTop.name} led ${comparisonLabel} by reported visitor volume (${comparisonTop.visitors?.toLocaleString()}).` : `A comparable ${comparisonLabel} leader is unavailable from the evidence loaded.`}`,
    drivers,
    recommendations: [`Use ${score.name}'s measurable strengths as a peer-review reference for establishments with lower scores.`, 'Prioritize establishments with missing or weak indicators for data completion and targeted operational review.'],
    limitations: ['Customer-service impact cannot be determined because direct customer-service measures are not included.', 'Rating evidence may include clearly labeled simulated demonstration ratings and must not be treated as genuine public feedback.'],
  };
};

export default function PerformanceDecisionSupport({ scores, comparisonEvidence, periodLabel, comparisonLabel, category }: Props) {
  const [result, setResult] = useState<AiResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fallback = useMemo(() => buildFallback(scores, comparisonEvidence, category, periodLabel, comparisonLabel), [scores, comparisonEvidence, category, periodLabel, comparisonLabel]);
  const displayed = result || fallback;
  const categoryScores = scores.filter((row) => row.category === category);

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await geminiService.generatePerformanceInsights({
        category: labels[category],
        period: periodLabel,
        comparison_period: comparisonLabel,
        score_weights: { visitor_volume: 30, comparable_growth: 20, rating_evidence: 35, reporting_completeness: 15 },
        current_rows: categoryScores.map((row) => ({
          name: row.name,
          score: scoreValue(row.score),
          eligible: row.eligible,
          rank: row.rank,
          visitor_volume_score: scoreValue(row.volumeScore),
          growth_score: scoreValue(row.growthScore),
          rating_score: scoreValue(row.satisfactionScore),
          reporting_score: scoreValue(row.completenessScore),
          rating_count: row.ratingCount,
          rating_evidence_note: 'May include clearly labeled simulated 2026 demonstration ratings; do not treat simulated rows as genuine public feedback.',
          eligibility_reason: row.eligibilityReason,
        })),
        comparison_rows: comparisonEvidence.filter((row) => row.category === category),
        evidence_limitations: ['Customer-service outcomes are not directly measured.', 'No causal claim may be made from ranking metrics.', 'Any simulated rating evidence must remain labeled as simulated.'],
      });
      setResult(response);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Performance AI is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  return <section className="rounded-xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-sky-50 p-4 shadow-sm" aria-labelledby="performance-ai-title">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div><div className="flex items-center gap-2 text-violet-800"><Sparkles className="h-4 w-4" /><p className="text-xs font-semibold uppercase tracking-[0.16em]">AI-assisted, evidence-bound</p></div><h4 id="performance-ai-title" className="mt-1 text-lg font-semibold text-[#183153]">Decision support for {labels[category]}</h4><p className="mt-1 text-xs text-[#64748B]">{periodLabel} compared with {comparisonLabel}. This panel explains measurable drivers; it does not infer customer service or causation.</p></div>
      <button type="button" onClick={generate} disabled={loading} className="rounded-md bg-violet-700 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-800 disabled:cursor-wait disabled:opacity-60">{loading ? 'Generating…' : 'Generate AI insight'}</button>
    </div>
    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(15rem,0.8fr)]">
      <div className="rounded-lg border border-violet-100 bg-white/80 p-4"><p className="text-sm font-semibold text-[#183153]">{displayed.headline}</p><p className="mt-2 text-sm leading-6 text-[#334155]">{displayed.summary}</p>{displayed.drivers.length > 0 && <><p className="mt-4 text-xs font-semibold uppercase tracking-wide text-violet-800">Evidence drivers</p><ul className="mt-2 space-y-1 text-sm text-[#475569]">{displayed.drivers.map((item) => <li key={item}>• {item}</li>)}</ul></>}</div>
      <div className="space-y-3"><div className="rounded-lg border border-violet-100 bg-white/80 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-violet-800">Recommended action</p><ul className="mt-2 space-y-2 text-sm text-[#475569]">{displayed.recommendations.map((item) => <li key={item}>• {item}</li>)}</ul></div><div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><div className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /><div><p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Evidence limitations</p><ul className="mt-2 space-y-1 text-xs leading-5 text-amber-900">{displayed.limitations.map((item) => <li key={item}>• {item}</li>)}</ul></div></div></div></div>
    </div>
    {error && <p className="mt-3 text-xs font-medium text-rose-700">{error} Showing the deterministic evidence summary instead.</p>}
    {result?.generatedBy && <p className="mt-3 text-right text-[10px] font-semibold uppercase tracking-wide text-violet-700">{result.generatedBy}</p>}
  </section>;
}
