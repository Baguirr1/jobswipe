-- How actively a candidate is looking, chosen from the badge on their Profile
-- tab and shown to recruiters on the candidate card.
-- Keep the values in sync with JOB_SEARCH_STATUSES in src/lib/jobSearchStatus.ts.

alter table public.profiles
  add column job_search_status text not null default 'open'
  constraint profiles_job_search_status_check
    check (job_search_status in ('actively_looking', 'open', 'browsing'));

-- Return the status to recruiters. The return type changes, so the function
-- has to be dropped and recreated rather than replaced.
drop function public.get_candidates_for_job(uuid, int);

create function public.get_candidates_for_job(
  p_job_id uuid,
  p_limit int default 20
)
returns table (
  id uuid,
  full_name text,
  avatar_url text,
  bio text,
  target_title text,
  skills text[],
  target_salary_min integer,
  target_salary_max integer,
  resume_text text,
  job_search_status text,
  applied_at timestamptz,
  match_score_percentage numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_embedding extensions.vector(384);
begin
  select j.embedding into v_embedding
  from public.jobs j where j.id = p_job_id and j.recruiter_id = auth.uid();
  if not found then
    raise exception 'not the owner of this job' using errcode = '42501';
  end if;

  return query
  select
    p.id, p.full_name, p.avatar_url, p.bio, p.target_title, p.skills,
    p.target_salary_min, p.target_salary_max, p.resume_text,
    p.job_search_status,
    s.created_at as applied_at,
    public.match_pct(p.embedding operator(extensions.<=>) v_embedding)
  from public.swipes s
  join public.profiles p on p.id = s.candidate_id
  where s.job_id = p_job_id
    and s.direction = 'right'
    and not exists (
      select 1 from public.recruiter_swipes rs
      where rs.job_id = p_job_id and rs.candidate_id = s.candidate_id
    )
  order by
    case when v_embedding is null or p.embedding is null then 1 else 0 end,
    p.embedding operator(extensions.<=>) v_embedding,
    s.created_at
  limit greatest(1, least(p_limit, 100));
end $$;

revoke execute on function public.get_candidates_for_job(uuid, int) from public, anon;
grant execute on function public.get_candidates_for_job(uuid, int) to authenticated;
