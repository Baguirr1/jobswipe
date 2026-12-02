import { clearCachedUserModels } from '@/hooks/useUserModel';

import { supabase } from './supabase';
import type {
  ApplicationStage,
  CandidateForJob,
  Job,
  JobFilters,
  JobInsights,
  MatchWithDetails,
  Message,
  Profile,
  RecommendedJob,
  SavedJob,
  SwipeDirection,
} from './types';

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

// ---------- Account ----------

/** Records that the signed-in user accepted the privacy statement. */
export async function acceptPrivacyStatement(): Promise<void> {
  unwrap(await supabase.rpc('accept_privacy_statement'));
}

/**
 * Permanently deletes the signed-in user's account and everything tied to it
 * (profile, resume, swipes, saved jobs, matches, messages, posted jobs), then
 * clears the session on this device.
 */
export async function deleteMyAccount(): Promise<void> {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (!user) throw error ?? new Error('Sign in to delete your account.');
  const avatars = supabase.storage.from('avatars');
  // Storage files must be removed through the Storage API before deleting the user.
  const pageSize = 100;
  while (true) {
    const files = unwrap(await avatars.list(user.id, { limit: pageSize }));
    const paths = files.filter((file) => file.id).map((file) => `${user.id}/${file.name}`);
    if (!paths.length) break;
    unwrap(await avatars.remove(paths));
    if (files.length < pageSize) break;
  }
  unwrap(await supabase.rpc('delete_my_account'));
  // The user no longer exists, so the server-side logout may fail; the local
  // session (and cached ranking model) is cleared either way.
  await clearCachedUserModels();
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
}

// ---------- Profiles ----------

export async function getProfile(userId: string): Promise<Profile> {
  return unwrap(await supabase.from('profiles').select('*').eq('id', userId).single());
}

export type ProfileUpdate = Partial<
  Pick<
    Profile,
    | 'full_name'
    | 'avatar_url'
    | 'bio'
    | 'target_title'
    | 'resume_text'
    | 'skills'
    | 'target_salary_min'
    | 'target_salary_max'
    | 'home_state'
    | 'job_search_status'
    | 'onboarded'
  >
>;

export async function updateProfile(userId: string, patch: ProfileUpdate): Promise<Profile> {
  return unwrap(
    await supabase.from('profiles').update(patch).eq('id', userId).select('*').single(),
  );
}

/**
 * The object path of a photo this app uploaded to the user's own avatars folder,
 * or null for anything else (another project, another bucket, an external URL).
 */
function ownAvatarPath(userId: string, url: string | null | undefined): string | null {
  const folder = `${userId}/`;
  const prefix = supabase.storage.from('avatars').getPublicUrl(folder).data.publicUrl;
  if (!url?.startsWith(prefix)) return null;
  // uploadAvatar names files <timestamp>.<ext>, so anything else isn't ours to delete.
  const name = url.slice(prefix.length).split('?')[0] ?? '';
  return /^\d+\.[a-z]+$/.test(name) ? folder + name : null;
}

export async function uploadAvatar(
  userId: string,
  bytes: ArrayBuffer,
  contentType: string,
  extension: string,
  previousUrl?: string | null,
): Promise<Profile> {
  const avatars = supabase.storage.from('avatars');
  const path = `${userId}/${Date.now()}.${extension}`;
  unwrap(await avatars.upload(path, bytes, { contentType }));
  const { data: { publicUrl } } = avatars.getPublicUrl(path);
  let saved: Profile;
  try {
    saved = await updateProfile(userId, { avatar_url: publicUrl });
  } catch (error) {
    await avatars.remove([path]).catch(() => undefined);
    throw error;
  }
  // The new photo is saved; tidy up the one it replaced. A failure here only leaves a stray file.
  const previousPath = ownAvatarPath(userId, previousUrl);
  if (previousPath && previousPath !== path) await avatars.remove([previousPath]).catch(() => undefined);
  return saved;
}

// ---------- Candidate feed ----------

export const MATCH_COUNT_CAP = 100;

function recommendedJobsParams(candidateId: string, limit: number, filters?: JobFilters) {
  return {
    p_candidate_id: candidateId,
    p_limit: limit,
    p_employment_types: filters?.employmentTypes.length ? filters.employmentTypes : null,
    p_workplace_types: filters?.workplaceTypes.length ? filters.workplaceTypes : null,
    p_job_functions: filters?.jobFunctions.length ? filters.jobFunctions : null,
    p_company: filters?.company.trim() || null,
    p_sponsorship: filters?.sponsorship ?? null,
    p_include_estimates: filters?.includeEstimates ?? false,
    p_min_salary: filters?.minSalary ?? null,
    p_location: filters?.location.trim() || null,
    p_keyword: filters?.keyword?.trim() || null,
    p_posted_within_days: filters?.postedWithinDays ?? null,
    p_level: filters?.level ?? null,
    p_quick_apply_only: filters?.quickApplyOnly ?? false,
    p_salary_listed: filters?.salaryListed ?? false,
    p_skills_match: filters?.skillsMatch ?? false,
    p_min_match: filters?.minMatch ?? null,
    p_sort: filters?.sort ?? 'match',
  };
}

export async function getRecommendedJobs(
  candidateId: string,
  limit = 20,
  filters?: JobFilters,
): Promise<RecommendedJob[]> {
  return unwrap(
    await supabase.rpc(
      'get_recommended_jobs_for_candidate',
      recommendedJobsParams(candidateId, limit, filters),
    ),
  );
}

/** A count of MATCH_COUNT_CAP represents that many matches or more. */
export async function countMatchingJobs(candidateId: string, filters: JobFilters): Promise<number> {
  const jobs = await getRecommendedJobs(candidateId, MATCH_COUNT_CAP, filters);
  return jobs.length;
}

/** Undo a recent swipe (refused by the server once it produced a match). */
export async function undoSwipe(jobId: string): Promise<void> {
  unwrap(await supabase.rpc('undo_swipe', { p_job_id: jobId }));
}

/** Records a swipe. Returns the match id if this swipe completed a match. */
export async function swipeJob(jobId: string, direction: SwipeDirection): Promise<string | null> {
  return unwrap(
    await supabase.rpc('swipe_job', { p_job_id: jobId, p_direction: direction }),
  );
}

/** Imported jobs the candidate swiped right on; they apply on the source site. */
export async function getSavedJobs(candidateId: string): Promise<SavedJob[]> {
  const [rows, tracking] = await Promise.all([
    supabase
      .from('swipes')
      .select(
        'created_at, applied_at, job:jobs!inner ( id, title, company_name, company_logo, location, is_remote, source, apply_url, description, required_skills, salary_min, salary_max, hourly_min, hourly_max, est_pay_min, est_pay_max, est_pay_period, est_pay_source )',
      )
      .eq('candidate_id', candidateId)
      .eq('direction', 'right')
      .neq('job.source', 'jobswipe')
      .order('created_at', { ascending: false })
      .returns<Omit<SavedJob, 'stage' | 'note' | 'tracked_at'>[]>(),
    supabase
      .from('saved_job_tracking')
      .select('job_id, stage, note, updated_at')
      .eq('candidate_id', candidateId)
      .returns<{ job_id: string; stage: ApplicationStage; note: string; updated_at: string }[]>(),
  ]);
  const byJob = new Map(unwrap(tracking).map((t) => [t.job_id, t]));
  return unwrap(rows).map((row) => {
    const t = byJob.get(row.job.id);
    return {
      ...row,
      // Saves marked applied before stages existed have no tracking row.
      stage: t?.stage ?? (row.applied_at ? 'applied' : 'saved'),
      note: t?.note ?? '',
      tracked_at: t?.updated_at ?? null,
    };
  });
}

/** Move a saved job to a stage; keeps swipes.applied_at in sync. */
export async function setSavedJobStage(jobId: string, stage: ApplicationStage): Promise<void> {
  unwrap(await supabase.rpc('set_saved_job_stage', { p_job_id: jobId, p_stage: stage }));
}

/** Private note on a saved job (max 1000 chars; empty clears it). */
export async function setSavedJobNote(jobId: string, note: string): Promise<void> {
  unwrap(await supabase.rpc('set_saved_job_note', { p_job_id: jobId, p_note: note }));
}

/** Drop a saved job; it's recorded as a pass so it doesn't return to the feed. */
export async function removeSavedJob(jobId: string): Promise<void> {
  unwrap(await supabase.rpc('remove_saved_job', { p_job_id: jobId }));
}

// ---------- Recruiter ----------

export async function getJobInsights(jobId: string): Promise<JobInsights> {
  return unwrap(await supabase.rpc('get_job_insights', { p_job_id: jobId }));
}

export async function getMyJobs(recruiterId: string): Promise<Job[]> {
  return unwrap(
    await supabase
      .from('jobs')
      .select(
        'id, recruiter_id, title, company_name, company_logo, description, location, is_remote, salary_min, salary_max, hourly_min, hourly_max, est_pay_min, est_pay_max, est_pay_period, est_pay_source, required_skills, is_active, created_at, source, apply_url, employment_type, workplace_type, job_function, sponsors_visa',
      )
      .eq('recruiter_id', recruiterId)
      .order('created_at', { ascending: false }),
  );
}

export async function getJob(jobId: string): Promise<Job> {
  return unwrap(
    await supabase
      .from('jobs')
      .select(
        'id, recruiter_id, title, company_name, company_logo, description, location, is_remote, salary_min, salary_max, hourly_min, hourly_max, est_pay_min, est_pay_max, est_pay_period, est_pay_source, required_skills, is_active, created_at, source, apply_url, employment_type, workplace_type, job_function, sponsors_visa',
      )
      .eq('id', jobId)
      .single(),
  );
}

export type JobInput = Pick<
  Job,
  | 'title'
  | 'company_name'
  | 'company_logo'
  | 'description'
  | 'location'
  | 'is_remote'
  | 'employment_type'
  | 'workplace_type'
  | 'salary_min'
  | 'salary_max'
  | 'required_skills'
  | 'is_active'
>;

export async function upsertJob(recruiterId: string, input: JobInput, jobId?: string) {
  const query = jobId
    ? supabase.from('jobs').update(input).eq('id', jobId)
    : supabase.from('jobs').insert({ ...input, recruiter_id: recruiterId });
  return unwrap<{ id: string }>(await query.select('id').single());
}

export async function setJobActive(jobId: string, isActive: boolean) {
  unwrap(await supabase.from('jobs').update({ is_active: isActive }).eq('id', jobId).select('id'));
}

export async function getApplicantCounts(jobIds: string[]): Promise<Record<string, number>> {
  if (!jobIds.length) return {};
  const rows = unwrap<{ job_id: string }[]>(
    await supabase.from('swipes').select('job_id').in('job_id', jobIds).eq('direction', 'right'),
  );
  return rows.reduce<Record<string, number>>((acc, r) => {
    acc[r.job_id] = (acc[r.job_id] ?? 0) + 1;
    return acc;
  }, {});
}

export async function getCandidatesForJob(jobId: string, limit = 20): Promise<CandidateForJob[]> {
  return unwrap(
    await supabase.rpc('get_candidates_for_job', { p_job_id: jobId, p_limit: limit }),
  );
}

export async function swipeCandidate(
  jobId: string,
  candidateId: string,
  direction: SwipeDirection,
): Promise<string | null> {
  return unwrap(
    await supabase.rpc('swipe_candidate', {
      p_job_id: jobId,
      p_candidate_id: candidateId,
      p_direction: direction,
    }),
  );
}

// ---------- Matches & chat ----------

// Other people's profiles aren't readable directly (they hold resume text and
// salary); names and avatars come from get_profile_cards(), which only returns
// those columns and only for match counterparts.
const MATCH_SELECT = `
  id, candidate_id, job_id, recruiter_id, created_at,
  job:jobs!inner ( id, title, company_name, company_logo )
`;

type MatchRow = Omit<MatchWithDetails, 'candidate' | 'recruiter'>;
type ProfileCard = MatchWithDetails['candidate'];

async function withProfileCards(matches: MatchRow[]): Promise<MatchWithDetails[]> {
  const ids = [...new Set(matches.flatMap((m) => [m.candidate_id, m.recruiter_id]))];
  const cards = ids.length
    ? unwrap<ProfileCard[]>(await supabase.rpc('get_profile_cards', { p_ids: ids }))
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const card = (id: string): ProfileCard => byId.get(id) ?? { id, full_name: null, avatar_url: null };
  return matches.map((m) => ({ ...m, candidate: card(m.candidate_id), recruiter: card(m.recruiter_id) }));
}

export async function getMatches(): Promise<MatchWithDetails[]> {
  // RLS limits rows to matches the current user participates in.
  const rows = unwrap(
    await supabase
      .from('matches')
      .select(MATCH_SELECT)
      .order('created_at', { ascending: false })
      .returns<MatchRow[]>(),
  );
  return withProfileCards(rows);
}

export async function getMatch(matchId: string): Promise<MatchWithDetails> {
  const row = unwrap<MatchRow>(
    await supabase
      .from('matches')
      .select(MATCH_SELECT)
      .eq('id', matchId)
      .returns<MatchRow>()
      .single(),
  );
  const [match] = await withProfileCards([row]);
  return match;
}

export async function getMessages(matchId: string, limit = 100): Promise<Message[]> {
  const rows = unwrap<Message[]>(
    await supabase
      .from('messages')
      .select('*')
      .eq('match_id', matchId)
      .order('created_at', { ascending: false })
      .limit(limit),
  );
  return rows.reverse();
}

export async function sendMessage(matchId: string, senderId: string, content: string) {
  return unwrap<Message>(
    await supabase
      .from('messages')
      .insert({ match_id: matchId, sender_id: senderId, content })
      .select('*')
      .single(),
  );
}
