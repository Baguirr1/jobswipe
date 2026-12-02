import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getApplicantCounts, getMyJobs } from '@/lib/api';
import type { Job } from '@/lib/types';

export interface RecruiterHiring {
  /** The company the recruiter posts for most, or null before their first job. */
  company: string | null;
  /** All of the recruiter's listings, open or paused. */
  totalJobs: number;
  openJobs: Job[];
  /** Everyone who swiped right on one of the recruiter's open jobs. */
  applicants: number;
  applicantsByJob: Record<string, number>;
}

/** What a recruiter is hiring for, refreshed whenever the screen comes into focus. */
export function useRecruiterHiring(recruiterId: string | undefined, enabled: boolean) {
  const [hiring, setHiring] = useState<RecruiterHiring | null>(null);
  const [error, setError] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!enabled || !recruiterId) return;
      let cancelled = false;
      (async () => {
        try {
          const jobs = await getMyJobs(recruiterId);
          const openJobs = jobs.filter((job) => job.is_active);
          const applicantsByJob = await getApplicantCounts(openJobs.map((job) => job.id));
          if (cancelled) return;
          setHiring({
            company: mostCommon(jobs.map((job) => job.company_name.trim()).filter(Boolean)),
            totalJobs: jobs.length,
            openJobs,
            applicants: Object.values(applicantsByJob).reduce((sum, n) => sum + n, 0),
            applicantsByJob,
          });
          setError(false);
        } catch {
          // Don't keep showing numbers we couldn't refresh (e.g. a job closed since).
          if (!cancelled) {
            setHiring(null);
            setError(true);
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [enabled, recruiterId]),
  );

  return { hiring, error };
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>();
  let best: string | null = null;
  for (const value of values) {
    const n = (counts.get(value) ?? 0) + 1;
    counts.set(value, n);
    if (!best || n > (counts.get(best) ?? 0)) best = value;
  }
  return best;
}
