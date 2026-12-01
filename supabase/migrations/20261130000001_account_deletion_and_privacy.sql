-- =============================================================================
-- Privacy statement consent + self-service account deletion.
-- =============================================================================

-- 1. Privacy statement consent.
--    New users see the privacy statement right after sign-up and must accept it
--    before onboarding. Existing users are asked once on their next launch.
--    The app compares this timestamp with the statement's effective date, so
--    publishing a revised statement asks everyone to accept it again.
alter table public.profiles add column privacy_accepted_at timestamptz;

create or replace function public.accept_privacy_statement()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.profiles
     set privacy_accepted_at = now()
   where id = v_uid
  returning privacy_accepted_at into v_at;
  return v_at;
end $$;

revoke execute on function public.accept_privacy_statement() from public, anon;
grant execute on function public.accept_privacy_statement() to authenticated;

-- 2. Delete my account.
--    Deleting the auth.users row cascades to everything the user owns:
--      profiles -> jobs (recruiters' listings) -> swipes, recruiter_swipes,
--      matches -> messages, swipe_events, saved_job_tracking
--    and, inside the auth schema, identities, sessions and refresh tokens.
--    The app stores no files in Supabase Storage, so there is nothing else to
--    remove. Only the caller's own account can be deleted.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = v_uid;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
