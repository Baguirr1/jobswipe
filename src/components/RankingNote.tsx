import { Text, View } from 'react-native';

import type { UserModelState } from '@/hooks/useUserModel';

const auc = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(2));

/**
 * One line saying which ranker ordered the deck and why: the person's own swipe
 * model when it beat gte-small on their recent swipes, otherwise gte-small.
 */
export function RankingNote({ status, usingModel }: { status: UserModelState; usingModel: boolean }) {
  if (status.state === 'off' || status.state === 'loading') return null;

  if (status.state === 'error') {
    return (
      <View className="mx-5 mb-2 rounded-xl bg-amber-50 px-4 py-2">
        <Text className="text-xs text-amber-800">
          Couldn’t load your ranking model ({status.message}). Showing gte-small matches.
        </Text>
      </View>
    );
  }

  const m = status.model;
  const scores =
    m.auc_logistic != null ? ` (AUC ${auc(m.auc_logistic)} vs gte-small ${auc(m.auc_gte_small)})` : '';
  const text = usingModel
    ? `Ranked by your swipe model: it beat gte-small on your recent swipes${scores}.`
    : `Showing gte-small matches: ${m.reason}${scores}. Your model retrains daily at 4 a.m. ET.`;
  return <Text className="mb-2 px-5 text-xs font-medium text-gray-800">{text}</Text>;
}
