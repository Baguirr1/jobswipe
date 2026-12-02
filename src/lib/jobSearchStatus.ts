/** Keep in sync with profiles_job_search_status_check in supabase/migrations. */
export const JOB_SEARCH_STATUSES = ['actively_looking', 'open', 'browsing'] as const;

export type JobSearchStatus = (typeof JOB_SEARCH_STATUSES)[number];

export const JOB_SEARCH_STATUS_INFO: Record<JobSearchStatus, { label: string; description: string; dot: string }> = {
  actively_looking: {
    label: 'Actively looking',
    description: 'I’m applying now and can start soon.',
    dot: 'bg-green-500',
  },
  open: {
    label: 'Open to offers',
    description: 'Not in a rush, but happy to hear about good roles.',
    dot: 'bg-amber-400',
  },
  browsing: {
    label: 'Just browsing',
    description: 'Seeing what’s out there for now.',
    dot: 'bg-gray-400',
  },
};

/** Falls back to "open" for rows saved before the column existed. */
export function jobSearchStatusInfo(status: JobSearchStatus | null | undefined) {
  return JOB_SEARCH_STATUS_INFO[status ?? 'open'] ?? JOB_SEARCH_STATUS_INFO.open;
}
