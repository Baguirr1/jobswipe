-- Where the candidate lives (US state or DC), so the Saved tab can compare a
-- job's pay to what it would buy at home. Profiles are readable by self only,
-- and get_candidates_for_job() / get_profile_cards() list their columns
-- explicitly, so recruiters don't see it.
-- Keep the codes in sync with STATE_RPP in src/lib/costOfLiving.ts.

alter table public.profiles
  add column home_state text
  constraint profiles_home_state_check check (home_state in (
    'AK', 'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DC', 'DE', 'FL', 'GA', 'HI', 'IA',
    'ID', 'IL', 'IN', 'KS', 'KY', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MO', 'MS',
    'MT', 'NC', 'ND', 'NE', 'NH', 'NJ', 'NM', 'NV', 'NY', 'OH', 'OK', 'OR', 'PA',
    'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY'
  ));
