// Scores (profile, job) pairs with a person's own swipe-fit model, on the device.
//
// The nightly Modal run (ml/build_pipeline.py --per-user) trains one logistic
// regression per job seeker and per recruiter and exports it as plain numbers.
// This file recomputes the same features as ml/pipeline_def.py (JobFitFeatures)
// and the same score as the sklearn pipeline:
//     score = intercept + sum_i coef_i * (x_i - mean_i) / scale_i
// tests/swipe-fit.test.mjs checks both against values produced by Python.
// No runtime imports, so Node can run that test directly.

/** One candidate profile / job pair, in the shape the Python model was trained on. */
export interface FitPair {
  target_title: string | null;
  candidate_skills: string[];
  target_salary_min: number | null;
  target_salary_max: number | null;
  job_title: string | null;
  job_skills: string[];
  is_remote: boolean;
  job_salary_min: number | null;
  job_salary_max: number | null;
  /** gte-small cosine similarity, or null when either side has no embedding. */
  embedding_similarity: number | null;
}

export type FeatureName =
  | 'skill_coverage'
  | 'skills_matched'
  | 'has_job_skills'
  | 'title_overlap'
  | 'log_salary_ratio'
  | 'salary_known'
  | 'embedding_similarity'
  | 'similarity_missing'
  | 'is_remote';

/** A fitted per-user model as exported by build_pipeline.export_params(). */
export interface ModelParams {
  feature_names: FeatureName[];
  similarity_fill: number;
  mean: number[];
  scale: number[];
  coef: number[];
  intercept: number;
}

// Same as _TITLE_STOPWORDS in ml/pipeline_def.py.
const TITLE_STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'for', 'to', 'in', 'at', 'with', 'or',
  'senior', 'sr', 'junior', 'jr', 'lead', 'principal', 'staff', 'head',
  'i', 'ii', 'iii', 'iv', 'intern', 'internship', 'remote', 'hybrid',
]);

const normSkill = (s: string) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

function titleTokens(title: string | null): Set<string> {
  if (typeof title !== 'string') return new Set();
  return new Set((title.toLowerCase().match(/[a-z0-9+#]+/g) ?? []).filter((w) => !TITLE_STOPWORDS.has(w)));
}

/** A finite number, or null (Python's _number). */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** All nine JobFitFeatures values for one pair. */
export function jobFitFeatures(
  p: FitPair,
  similarityFill: number,
  salaryClip = 1.0,
): Record<FeatureName, number> {
  const mine = new Set((p.candidate_skills ?? []).map(normSkill));
  const required = new Set((p.job_skills ?? []).map(normSkill));
  let matched = 0;
  for (const s of required) if (mine.has(s)) matched++;
  const coverage = required.size ? matched / required.size : 0;

  const tCand = titleTokens(p.target_title);
  const tJob = titleTokens(p.job_title);
  const union = new Set([...tCand, ...tJob]);
  let shared = 0;
  for (const w of tCand) if (tJob.has(w)) shared++;
  const titleOverlap = union.size ? shared / union.size : 0;

  // Same rule as the app's salaryFit(): job's top pay vs. candidate's floor.
  // `||` matches Python's `or`: a 0 counts as missing.
  const jobTop = num(p.job_salary_max) || num(p.job_salary_min);
  const floor = num(p.target_salary_min) || num(p.target_salary_max);
  let ratio = 0;
  let salaryKnown = 0;
  if (jobTop && floor) {
    ratio = Math.max(-salaryClip, Math.min(salaryClip, Math.log(jobTop / floor)));
    salaryKnown = 1;
  }

  const sim = num(p.embedding_similarity);
  return {
    skill_coverage: coverage,
    skills_matched: matched,
    has_job_skills: required.size ? 1 : 0,
    title_overlap: titleOverlap,
    log_salary_ratio: ratio,
    salary_known: salaryKnown,
    embedding_similarity: sim ?? similarityFill,
    similarity_missing: sim === null ? 1 : 0,
    is_remote: p.is_remote ? 1 : 0,
  };
}

/** The model's decision score for one pair (higher = more likely a right swipe). */
export function scorePair(params: ModelParams, pair: FitPair): number {
  const x = jobFitFeatures(pair, params.similarity_fill);
  let s = params.intercept;
  params.feature_names.forEach((name, i) => {
    s += (params.coef[i] * (x[name] - params.mean[i])) / params.scale[i];
  });
  return s;
}

/** P(right swipe), from the score. */
export const probability = (score: number) => 1 / (1 + Math.exp(-score));

/**
 * Inverse of SQL match_pct(): cosine 0.80-0.96 was mapped onto 0-100%.
 * Exact inside that band; 0% and 100% are clipped values.
 */
export function similarityFromPct(pct: number | string | null | undefined): number | null {
  const p = num(pct);
  if (p === null) return null;
  return 0.8 + (Math.max(0, Math.min(100, p)) / 100) * 0.16;
}

/** Items sorted by the model, best first; ties keep their incoming (gte-small) order. */
export function rankByModel<T>(items: T[], toPair: (item: T) => FitPair, params: ModelParams): T[] {
  return items
    .map((item, i) => ({ item, i, s: scorePair(params, toPair(item)) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((r) => r.item);
}
