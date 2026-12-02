import type { ProfileField } from '@/lib/profileFields';
import type { Profile } from '@/lib/types';

export interface CompletenessItem {
  key: ProfileField;
  done: boolean;
  /** Short call to action, e.g. "Add your resume". */
  label: string;
  /** Why it's worth doing, shown for the next missing item. */
  benefit: string;
}

/** Profile items in the order we suggest filling them in (biggest payoff first). */
export function profileCompleteness(profile: Profile): { percent: number; items: CompletenessItem[]; next: CompletenessItem | null } {
  const has = (value: string | null | undefined) => !!value?.trim();
  const items: CompletenessItem[] = profile.role === 'candidate'
    ? [
      { key: 'resume', done: has(profile.resume_text), label: 'Add your resume', benefit: 'It’s the biggest help in ranking jobs that fit you.' },
      { key: 'skills', done: profile.skills.length > 0, label: 'Add your skills', benefit: 'Recruiters scan skills first.' },
      { key: 'title', done: has(profile.target_title), label: 'Add your target role', benefit: 'So we know which jobs to show you.' },
      { key: 'photo', done: has(profile.avatar_url), label: 'Add a photo', benefit: 'Recruiters see it on your card.' },
      { key: 'bio', done: has(profile.bio), label: 'Add a bio', benefit: 'A few lines in your own words go a long way.' },
      { key: 'salary', done: profile.target_salary_min != null || profile.target_salary_max != null, label: 'Add your desired salary', benefit: 'So recruiters know what you’re after.' },
      { key: 'home', done: has(profile.home_state), label: 'Add where you live', benefit: 'To compare each job’s pay with prices near you.' },
      { key: 'name', done: has(profile.full_name), label: 'Add your name', benefit: 'So recruiters know who you are.' },
    ]
    : [
      { key: 'name', done: has(profile.full_name), label: 'Add your name', benefit: 'So candidates know who they’re talking to.' },
      { key: 'photo', done: has(profile.avatar_url), label: 'Add a photo', benefit: 'Candidates see it when you match.' },
      { key: 'bio', done: has(profile.bio), label: 'Add a bio', benefit: 'Tell candidates about you and your team.' },
    ];
  const done = items.filter((item) => item.done).length;
  return {
    percent: Math.round((done / items.length) * 100),
    items,
    next: items.find((item) => !item.done) ?? null,
  };
}
