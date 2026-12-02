const PROFILE_FIELDS = ['photo', 'name', 'title', 'skills', 'salary', 'home', 'bio', 'resume'] as const;

export type ProfileField = (typeof PROFILE_FIELDS)[number];

export function isProfileField(value: unknown): value is ProfileField {
  return PROFILE_FIELDS.some((field) => field === value);
}
