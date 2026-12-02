import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { ProfileForm } from '@/components/ProfileForm';
import { isProfileField } from '@/lib/profileFields';
import { useAuth } from '@/providers/AuthProvider';

export default function ProfileEdit() {
  const { profile } = useAuth();
  const { field } = useLocalSearchParams();
  if (!profile) return null;
  return (
    <View className="flex-1 bg-gray-50">
      <ProfileForm profile={profile} initialField={isProfileField(field) ? field : undefined} submitLabel="Save changes" onSaved={() => router.back()} />
    </View>
  );
}
