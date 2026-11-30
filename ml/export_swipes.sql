-- Training data for the swipe-fit models. Read-only; run with:
--   npx supabase db query --remote --read-only -f ml/export_swipes.sql > ml/data/swipes_raw.json
-- The nightly Modal job (modal_serve.py) runs this same file over DATABASE_URL.
-- Only fit-related fields leave the database: no names, emails, bios or resume text.
-- User ids are replaced by a short hash, so rows can be grouped by user
-- without identifying anyone.
--
-- side = 'seeker':    a job seeker's swipe on a job (label: applied/saved vs passed).
--   source = 'event':  point-in-time snapshot from swipe_events (captured when the
--                      swipe happened; trustworthy features).
--   source = 'legacy': swipes from before migration 20261116000000, joined to the
--                      CURRENT profile/job. Features may postdate the label. Kept
--                      only so the model can be trained until enough events exist;
--                      drop them with `python ml/build_pipeline.py --events-only`.
-- side = 'recruiter': a recruiter's swipe on an applicant (label: yes vs no), with
--                      the same fit features for that (candidate profile, job) pair,
--                      joined to the CURRENT profile/job (source = 'recruiter').
--
-- candidate_key: the job seeker in the pair. user_key: whoever swiped, i.e. the
-- person a per-user model belongs to (the seeker, or the recruiter).
select
  left(md5(e.candidate_id::text), 8) as candidate_key,
  e.target_title, e.candidate_skills, e.target_salary_min, e.target_salary_max,
  e.job_title, e.job_skills, e.is_remote, e.job_salary_min, e.job_salary_max,
  e.embedding_similarity,
  (e.direction = 'right')::int as swiped_right,
  e.created_at,
  'event' as source,
  'seeker' as side,
  left(md5(e.candidate_id::text), 8) as user_key
from public.swipe_events e

union all

select
  left(md5(s.candidate_id::text), 8),
  p.target_title, p.skills, p.target_salary_min, p.target_salary_max,
  j.title, j.required_skills, j.is_remote, j.salary_min, j.salary_max,
  case when p.embedding is null or j.embedding is null then null
       else 1 - (j.embedding operator(extensions.<=>) p.embedding) end,
  (s.direction = 'right')::int,
  s.created_at,
  'legacy',
  'seeker',
  left(md5(s.candidate_id::text), 8)
from public.swipes s
join public.profiles p on p.id = s.candidate_id
join public.jobs j on j.id = s.job_id
where not exists (
  select 1 from public.swipe_events e
  where e.candidate_id = s.candidate_id and e.job_id = s.job_id
)

union all

select
  left(md5(rs.candidate_id::text), 8),
  p.target_title, p.skills, p.target_salary_min, p.target_salary_max,
  j.title, j.required_skills, j.is_remote, j.salary_min, j.salary_max,
  case when p.embedding is null or j.embedding is null then null
       else 1 - (j.embedding operator(extensions.<=>) p.embedding) end,
  (rs.direction = 'right')::int,
  rs.created_at,
  'recruiter',
  'recruiter',
  left(md5(rs.recruiter_id::text), 8)
from public.recruiter_swipes rs
join public.profiles p on p.id = rs.candidate_id
join public.jobs j on j.id = rs.job_id

order by created_at;
