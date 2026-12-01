-- Privacy consent + delete_my_account(): self-only, and it removes everything.
begin;
select plan(14);
select tests.seed_fixtures();

-- Signed-out clients can call neither RPC.
select tests.as_anon();
select throws_ok($$ select public.delete_my_account() $$, '42501', null,
  'anon cannot call delete_my_account');
select throws_ok($$ select public.accept_privacy_statement() $$, '42501', null,
  'anon cannot call accept_privacy_statement');

-- Privacy consent.
select tests.authenticate_as('c1000000-0000-4000-8000-000000000001');
select is((select privacy_accepted_at from public.profiles where id = 'c1000000-0000-4000-8000-000000000001'),
  null, 'a new profile has not accepted the privacy statement');
select isnt(public.accept_privacy_statement(), null, 'accept_privacy_statement returns a timestamp');
select isnt((select privacy_accepted_at from public.profiles where id = 'c1000000-0000-4000-8000-000000000001'),
  null, 'acceptance is stored on the caller''s profile');

-- Candidate c1 (swiped, matched with r1, has a message thread) deletes their account.
select lives_ok($$ select public.delete_my_account() $$, 'a candidate can delete their own account');
reset role;
select is((select count(*)::int from auth.users where id = 'c1000000-0000-4000-8000-000000000001'), 0,
  'the auth user is gone');
select is((select count(*)::int from public.profiles where id = 'c1000000-0000-4000-8000-000000000001'), 0,
  'the profile (resume, skills, salary) is gone');
select is((select count(*)::int from public.swipes where candidate_id = 'c1000000-0000-4000-8000-000000000001')
        + (select count(*)::int from public.swipe_events where candidate_id = 'c1000000-0000-4000-8000-000000000001')
        + (select count(*)::int from public.recruiter_swipes where candidate_id = 'c1000000-0000-4000-8000-000000000001'),
  0, 'their swipes and swipe events are gone');
select is((select count(*)::int from public.matches where candidate_id = 'c1000000-0000-4000-8000-000000000001')
        + (select count(*)::int from public.messages where match_id = 'd0000000-0000-4000-8000-000000000001'),
  0, 'their matches and messages are gone');
select is((select count(*)::int from public.profiles where id = 'c2000000-0000-4000-8000-000000000002'), 1,
  'other users are untouched');

-- Recruiter r1 deletes their account: their job listings go with it.
select tests.authenticate_as('a1000000-0000-4000-8000-000000000001');
select lives_ok($$ select public.delete_my_account() $$, 'a recruiter can delete their own account');
reset role;
select is((select count(*)::int from public.jobs where recruiter_id = 'a1000000-0000-4000-8000-000000000001'), 0,
  'the recruiter''s job listings are gone');
select is((select count(*)::int from public.jobs where id = 'b0000000-0000-4000-8000-00000000000c'), 1,
  'other recruiters'' jobs are untouched');

select * from finish();
rollback;
