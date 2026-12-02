import { Text, View } from 'react-native';

import type { Side, UserModelState } from '@/hooks/useUserModel';

// Below this many swipes the nightly run can't train a personal model yet
// (MIN_USER_SWIPES in ml/build_pipeline.py).
const SWIPES_TO_LEARN = 20;

const WORDS = {
  seeker: { items: 'jobs', fit: 'each job fits your profile', choices: 'liked and passed' },
  recruiter: { items: 'applicants', fit: 'each applicant fits this job', choices: 'said yes and no to' },
} as const;

/**
 * One line, in plain words, saying why the deck is in this order: sorted for
 * the person from their own swipes, or by profile fit (gte-small similarity)
 * and why. The numbers behind the choice stay in /user-model for the curious.
 */
export function RankingNote({
  status,
  usingModel,
  side,
}: {
  status: UserModelState;
  usingModel: boolean;
  side: Side;
}) {
  if (status.state === 'off' || status.state === 'loading') return null;
  const w = WORDS[side];

  if (status.state === 'error') {
    return (
      <View className="mx-5 mb-2 rounded-xl bg-amber-50 px-4 py-2">
        <Text className="text-xs text-amber-800">
          Showing your best profile matches. Personal sorting isn’t available right now.
        </Text>
      </View>
    );
  }

  let text: string;
  if (usingModel) {
    text = `✨ Sorted for you, based on the ${w.items} you’ve ${w.choices}.`;
  } else if ((status.model.n_swipes ?? 0) < SWIPES_TO_LEARN || status.model.auc_logistic == null) {
    // Too few swipes (or not both likes and passes) for a personal model yet.
    text = `Sorted by how well ${w.fit}. Keep swiping and we’ll start learning what you like.`;
  } else {
    text = `Sorted by how well ${w.fit}, which is still your best guide. We check again each day as you swipe.`;
  }
  return <Text className="mb-2 px-5 text-xs font-medium text-gray-800">{text}</Text>;
}
