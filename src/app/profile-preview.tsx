import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CandidateCardBack, CandidateCardFront } from '@/components/CandidateCard';
import { Button } from '@/components/ui';
import type { CandidateForJob, Profile } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

/** The applicant card recruiters swipe on, built from the job seeker's own profile. */
function toCandidate(profile: Profile): CandidateForJob {
  return {
    id: profile.id,
    full_name: profile.full_name,
    avatar_url: profile.avatar_url,
    bio: profile.bio,
    target_title: profile.target_title,
    skills: profile.skills ?? [],
    target_salary_min: profile.target_salary_min,
    target_salary_max: profile.target_salary_max,
    resume_text: profile.resume_text,
    job_search_status: profile.job_search_status,
    applied_at: new Date().toISOString(),
    // The score depends on the job, so the preview shows none (MatchBadge hides itself).
    match_score_percentage: null,
  };
}

export default function ProfilePreview() {
  const { profile } = useAuth();
  const [flipped, setFlipped] = useState(false);
  const candidate = useMemo(() => (profile ? toCandidate(profile) : null), [profile]);

  if (!profile || !candidate) return null;

  if (profile.role !== 'candidate') {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 px-6">
        <Text className="text-center text-base text-gray-600">
          Card previews are for job seekers.
        </Text>
        <Button title="Go back" variant="secondary" onPress={() => router.back()} className="mt-6 self-stretch" />
      </View>
    );
  }

  const flip = () => setFlipped((f) => !f);

  return (
    <SafeAreaView className="flex-1 bg-gray-50" edges={['bottom']}>
      <View className="w-full flex-1 self-center px-4 pt-4" style={{ maxWidth: 680 }}>
        <Text className="mb-4 text-center text-base text-gray-600">
          This is what recruiters see when you apply.
        </Text>

        <Pressable
          onPress={flip}
          accessibilityRole="button"
          accessibilityLabel={flipped ? undefined : `Your card: ${candidate.full_name ?? 'Anonymous candidate'}`}
          accessibilityHint="Flips the card to show your resume"
          // The back holds a long resume a screen reader must move through, so only the front is one button.
          accessible={!flipped}
          style={styles.card}
        >
          <View style={styles.face}>
            {flipped ? (
              <CandidateCardBack candidate={candidate} />
            ) : (
              <CandidateCardFront candidate={candidate} />
            )}
          </View>
        </Pressable>

        <Pressable
          onPress={flip}
          accessibilityRole="button"
          className="mt-3 min-h-11 items-center justify-center active:opacity-60"
        >
          <Text className="text-center text-sm text-gray-500">
            {flipped ? 'Tap the card to flip it back.' : 'Tap the card to see your resume side.'}
          </Text>
        </Pressable>

        <Button title="Edit profile" onPress={() => router.push('/profile-edit')} className="mb-4 mt-2" />
      </View>
    </SafeAreaView>
  );
}

// Matches the card look in SwipeDeck (radius, white face, purple shadow).
const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 24,
    backgroundColor: '#fff',
    shadowColor: '#302958',
    shadowOpacity: 0.25,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  // Clips the content to the rounded corners without clipping the card's shadow on iOS.
  face: { flex: 1, borderRadius: 24, overflow: 'hidden', backgroundColor: '#fff' },
});
