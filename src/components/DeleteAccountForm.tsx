import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';

import { Button, Field } from '@/components/ui';
import { deleteMyAccount } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

const CONFIRM_WORD = 'DELETE';

/**
 * Permanently deletes the signed-in account. Used by the delete-account screen
 * (Profile tab) and inline on the privacy consent screen. An in-page form
 * rather than Alert.alert, because Alert has no buttons on web.
 */
export function DeleteAccountForm({ onCancel }: { onCancel?: () => void }) {
  const { profile, session } = useAuth();
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRecruiter = profile?.role === 'recruiter';
  const confirmed = confirm.trim().toUpperCase() === CONFIRM_WORD;

  const remove = async () => {
    if (!confirmed) return;
    setDeleting(true);
    setError(null);
    try {
      // Signs out on success; the root layout then shows the sign-in screen.
      await deleteMyAccount();
    } catch (e) {
      setError((e as Error).message);
      setDeleting(false);
    }
  };

  const removed = isRecruiter
    ? [
        'Your account, name and email address',
        'Your recruiter profile',
        'Every job listing you have posted, with its applicants',
        'Your matches and all chat messages',
      ]
    : [
        'Your account, name and email address',
        'Your profile, skills, salary range, home state and resume',
        'Your swipes, saved jobs, notes and application tracking',
        'Your matches and all chat messages',
      ];

  return (
    <KeyboardAvoidingView className="flex-1 bg-gray-50" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="p-6 pb-10"
        contentContainerStyle={{ width: '100%', maxWidth: 680, alignSelf: 'center' }}
        keyboardShouldPersistTaps="handled"
      >
        <Text accessibilityRole="header" className="text-2xl font-extrabold text-gray-900">
          Delete your account?
        </Text>
        <Text className="mt-2 text-base leading-6 text-gray-700">
          This permanently deletes{session?.user.email ? ` ${session.user.email} and` : ''} everything
          tied to it:
        </Text>
        <View className="mt-3 rounded-2xl border border-red-100 bg-red-50 p-4">
          {removed.map((item) => (
            <View key={item} className="flex-row py-1">
              <Text className="mr-2 text-base text-red-700">•</Text>
              <Text className="flex-1 text-base leading-6 text-red-800">{item}</Text>
            </View>
          ))}
        </View>
        <Text className="mt-4 text-base leading-6 text-gray-700">
          People you matched with will no longer see your conversations. This can’t be undone.
        </Text>

        <View className="mt-6">
          <Field
            label={`Type ${CONFIRM_WORD} to confirm`}
            value={confirm}
            onChangeText={setConfirm}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!deleting}
          />
        </View>
        {error ? <Text className="mb-2 text-sm text-red-700">{error}</Text> : null}
        <Button
          title="Delete my account"
          variant="danger"
          onPress={remove}
          disabled={!confirmed}
          loading={deleting}
          className="mt-2"
        />
        {onCancel ? (
          <Button title="Cancel" variant="ghost" onPress={onCancel} disabled={deleting} className="mt-1" />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
