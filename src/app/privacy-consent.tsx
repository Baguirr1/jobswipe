import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrivacyStatement } from '@/components/PrivacyStatement';
import { Button } from '@/components/ui';
import { acceptPrivacyStatement } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

/** Shown once right after sign-up (and again if the statement changes), before onboarding. */
export default function PrivacyConsent() {
  const { refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = async () => {
    setSaving(true);
    setError(null);
    try {
      await acceptPrivacyStatement();
      // The root layout moves on to onboarding (or the app) once the profile reloads.
      await refreshProfile();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View className="w-full max-w-xl flex-1 self-center">
        <ScrollView className="flex-1" contentContainerClassName="px-6 pb-6 pt-4">
          <Text accessibilityRole="header" className="text-3xl font-extrabold text-gray-900">
            Your privacy
          </Text>
          <Text className="mb-4 mt-1 text-base text-gray-500">
            Please read how JobSwipe uses your information before you continue.
          </Text>
          <PrivacyStatement />
        </ScrollView>

        <View className="border-t border-gray-100 bg-gray-50 px-6 pb-4 pt-3">
          {error ? <Text className="mb-2 text-center text-sm text-red-700">{error}</Text> : null}
          <Button title="I agree" onPress={accept} loading={saving} />
          <Button
            title="I don’t agree — delete my account"
            variant="ghost"
            onPress={() => router.push('/delete-account')}
            disabled={saving}
            className="mt-1"
          />
        </View>
      </View>
    </SafeAreaView>
  );
}
