import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Heart, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CandidateCardBack, CandidateCardFront } from '@/components/CandidateCard';
import { EmptyFeed } from '@/components/EmptyFeed';
import { MatchModal } from '@/components/MatchModal';
import { RankingNote } from '@/components/RankingNote';
import { SwipeDeck, type SwipeDeckHandle } from '@/components/SwipeDeck';
import { useSwipeQueue } from '@/hooks/useSwipeQueue';
import { activeParams, useUserModel } from '@/hooks/useUserModel';
import { getCandidatesForJob, getJob, swipeCandidate } from '@/lib/api';
import { rankByModel, similarityFromPct, type FitPair } from '@/lib/swipeFit';
import type { CandidateForJob, Job, SwipeDirection } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

const getKey = (c: CandidateForJob) => c.id;
// With the recruiter's own model on, pull a wider pool for it to reorder.
const MODEL_POOL = 50;

/** The (candidate, job) pair the recruiter's own model scores. */
const applicantPair = (c: CandidateForJob, job: Job): FitPair => ({
  target_title: c.target_title,
  candidate_skills: c.skills ?? [],
  target_salary_min: c.target_salary_min,
  target_salary_max: c.target_salary_max,
  job_title: job.title,
  job_skills: job.required_skills ?? [],
  is_remote: job.is_remote,
  job_salary_min: job.salary_min,
  job_salary_max: job.salary_max,
  embedding_similarity: similarityFromPct(c.match_score_percentage),
});

export default function ReviewApplicantsScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const deck = useRef<SwipeDeckHandle>(null);

  useEffect(() => {
    getJob(jobId).then(setJob).catch((e) => console.warn(e));
  }, [jobId]);

  // Applicants come ranked by gte-small similarity to the job. If this recruiter's
  // own swipe model beat gte-small in the nightly run, it reorders them instead.
  const { profile } = useAuth();
  const modelState = useUserModel('recruiter', profile?.id);
  const params = activeParams(modelState);
  // Only a model needs the job's details; without one, the job arriving must not reload the deck.
  const modelJob = params ? job : null;
  const fetchBatch = useCallback(async () => {
    if (!params || !modelJob) return getCandidatesForJob(jobId);
    const pool = await getCandidatesForJob(jobId, MODEL_POOL);
    return rankByModel(pool, (c) => applicantPair(c, modelJob), params);
  }, [jobId, params, modelJob]);
  const persist = useCallback(
    (c: CandidateForJob, direction: SwipeDirection) => swipeCandidate(jobId, c.id, direction),
    [jobId],
  );
  const queue = useSwipeQueue({
    fetchBatch,
    persist,
    getKey,
    // The model needs the job's details, so wait for both before the first load.
    enabled: modelState.state !== 'loading' && (!params || !!job),
  });

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={['bottom']}>
      <Stack.Screen options={{ title: job?.title ?? 'Applicants' }} />

      <View className="pt-3">
        <RankingNote status={modelState} usingModel={!!params && !!job} side="recruiter" />
      </View>

      {queue.error ? (
        <Pressable onPress={queue.clearError} className="mx-4 mt-3 rounded-xl bg-red-50 px-4 py-3">
          <Text className="text-sm text-red-700">{queue.error}</Text>
        </Pressable>
      ) : null}

      <View className="flex-1 px-4 pt-4">
        {queue.loading && queue.items.length === 0 ? (
          <ActivityIndicator className="mt-20" size="large" color="#6C47FF" />
        ) : (
          <SwipeDeck
            ref={deck}
            data={queue.items}
            keyExtractor={getKey}
            likeLabel="YES"
            nopeLabel="NO"
            renderFront={(c) => <CandidateCardFront candidate={c} requiredSkills={job?.required_skills} />}
            renderBack={(c) => <CandidateCardBack candidate={c} />}
            onSwipe={queue.swipe}
            emptyComponent={
              <EmptyFeed
                title="You're all caught up"
                subtitle="New applicants will show up here as candidates swipe right on this job."
                onRefresh={queue.refresh}
              />
            }
          />
        )}
      </View>

      {queue.items.length > 0 && (
        <View className="flex-row justify-center gap-8 py-4">
          <Pressable
            onPress={() => deck.current?.swipe('left')}
            accessibilityLabel="Reject"
            className="h-16 w-16 items-center justify-center rounded-full bg-white shadow-md"
          >
            <X size={32} color="#EF4444" strokeWidth={3} />
          </Pressable>
          <Pressable
            onPress={() => deck.current?.swipe('right')}
            accessibilityLabel="Match"
            className="h-16 w-16 items-center justify-center rounded-full bg-white shadow-md"
          >
            <Heart size={30} color="#22C55E" fill="#22C55E" />
          </Pressable>
        </View>
      )}

      <MatchModal
        visible={!!queue.match}
        title={queue.match ? `You matched with ${queue.match.item.full_name ?? 'this candidate'}.` : ''}
        subtitle={job?.title ?? ''}
        onClose={queue.clearMatch}
        onChat={() => {
          const id = queue.match?.id;
          queue.clearMatch();
          if (id) router.push({ pathname: '/chat/[matchId]', params: { matchId: id } });
        }}
      />
    </SafeAreaView>
  );
}
