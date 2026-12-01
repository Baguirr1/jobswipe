import { ScrollView } from 'react-native';

import { PrivacyStatement } from '@/components/PrivacyStatement';

/** Read-only copy of the privacy statement, opened from the Profile tab. */
export default function Privacy() {
  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerClassName="p-6 pb-10"
      contentContainerStyle={{ width: '100%', maxWidth: 680, alignSelf: 'center' }}
    >
      <PrivacyStatement />
    </ScrollView>
  );
}
