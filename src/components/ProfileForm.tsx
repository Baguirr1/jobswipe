import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Check, FileUp, Sparkles } from 'lucide-react-native';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { HomeStatePicker } from '@/components/HomeStatePicker';
import { SalaryPresets } from '@/components/SalaryPresets';
import { SkillSelector } from '@/components/SkillSelector';
import { Avatar, Button, Field } from '@/components/ui';
import { type ProfileDraft, useProfileDraft } from '@/hooks/useProfileDraft';
import { uploadAvatar } from '@/lib/api';
import type { ProfileField } from '@/lib/profileFields';
import type { ResumeSuggestions } from '@/lib/resumeExtract';
import type { Profile } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

const PHOTO_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
} as const;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

/** Single-page profile editor (Edit profile, and recruiter onboarding). */
export function ProfileForm({ profile, submitLabel, onSaved, initialField }: {
  profile: Profile;
  submitLabel: string;
  onSaved?: () => void;
  initialField?: ProfileField;
}) {
  const draft = useProfileDraft(profile);
  const { setProfileLocal } = useAuth();
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoAction = profile.avatar_url ? 'Change photo' : 'Add photo';
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const fieldOffsets = useRef<Partial<Record<ProfileField, number>>>({});
  const didScroll = useRef(false);
  const [targetY, setTargetY] = useState<number>();
  const [highlightedField, setHighlightedField] = useState<ProfileField>();

  useEffect(() => {
    if (!initialField || targetY === undefined || didScroll.current) return;

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      if (!scrollView.current) return;
      didScroll.current = true;
      scrollView.current.scrollTo({ y: Math.max(0, targetY - 16), animated: true });
      setHighlightedField(initialField);
      timeout = setTimeout(() => setHighlightedField(undefined), 1500);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, [initialField, targetY]);

  const fieldBlock = (field: ProfileField, children: ReactNode) => (
    <View onLayout={initialField ? ({ nativeEvent }) => {
      fieldOffsets.current[field] = nativeEvent.layout.y;
      if (field === initialField && !didScroll.current) {
        setTargetY(fieldOffsets.current[field]);
      }
    } : undefined}>
      {highlightedField === field ? (
        <View pointerEvents="none" className="absolute -inset-x-2 -top-2 bottom-1 rounded-2xl border border-brand/25 bg-brand-light/40" />
      ) : null}
      {children}
    </View>
  );

  const changePhoto = async () => {
    setPhotoError(null);
    try {
      // Open directly from the press so browsers retain user activation.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled) return;
      setUploadingPhoto(true);
      const asset = result.assets[0];
      const pickedExtension = (asset.file?.name ?? asset.uri).match(/\.([a-z]+)$/i)?.[1]?.toLowerCase();
      const mimeType = asset.file?.type || asset.mimeType;
      const format = Object.entries(PHOTO_TYPES).find(([extension, contentType]) =>
        mimeType && mimeType !== 'application/octet-stream'
          ? contentType === mimeType
          : extension === pickedExtension,
      );
      if (!format) throw new Error('Choose a JPG, PNG, WebP or GIF photo.');
      const [extension, contentType] = format;
      const file = asset.file ?? new File(asset.uri);
      if (file.size > MAX_PHOTO_BYTES) throw new Error('Choose a photo that is 6 MB or smaller.');
      const bytes = await file.arrayBuffer();
      if (!bytes.byteLength) throw new Error('This photo is empty. Choose another photo.');
      if (bytes.byteLength > MAX_PHOTO_BYTES) throw new Error('Choose a photo that is 6 MB or smaller.');
      setProfileLocal(await uploadAvatar(profile.id, bytes, contentType, extension, profile.avatar_url));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'Could not upload your photo. Try again.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollView} contentContainerClassName="px-6 pb-12 pt-4" keyboardShouldPersistTaps="handled">
        {fieldBlock('photo', <View className="mb-5">
          <View className="flex-row items-center gap-4">
            <Avatar uri={profile.avatar_url} name={draft.fullName} size={72} />
            <Pressable
              onPress={changePhoto}
              disabled={uploadingPhoto || draft.saving}
              accessibilityRole="button"
              accessibilityLabel={uploadingPhoto ? 'Uploading profile photo' : photoAction}
              accessibilityState={{ busy: uploadingPhoto, disabled: uploadingPhoto || draft.saving }}
              className="min-h-12 flex-row items-center gap-2 rounded-2xl bg-brand-light px-4 py-3 active:opacity-80"
            >
              {uploadingPhoto ? <ActivityIndicator color="#6C47FF" /> : null}
              <Text className="text-base font-semibold text-brand-dark">
                {uploadingPhoto ? 'Uploading photo…' : photoAction}
              </Text>
            </Pressable>
          </View>
          {photoError ? (
            <Text accessibilityRole="alert" className="mt-2 text-sm text-red-700">{photoError}</Text>
          ) : null}
        </View>)}
        {fieldBlock('name', <Field label="Full name" value={draft.fullName} onChangeText={draft.setFullName} />)}

        {draft.isCandidate ? (
          <>
            {fieldBlock('title', <Field
              label="Target job title"
              placeholder="e.g. Senior React Native Engineer"
              value={draft.targetTitle}
              onChangeText={draft.setTargetTitle}
            />)}

            {fieldBlock('skills', <Section title="Your skills">
              <SkillSelector value={draft.skills} onChange={draft.setSkills} />
            </Section>)}

            {fieldBlock('salary', <Section title="Desired salary">
              <SalaryPresets min={draft.salaryMin} max={draft.salaryMax} onChange={draft.setSalary} />
            </Section>)}

            {fieldBlock('home', <View className="mb-6">
              <HomeStatePicker
                value={draft.homeState}
                hint="Compares each job’s pay with prices where you live. Only you can see it."
                onChange={draft.setHomeState}
              />
            </View>)}

            {fieldBlock('bio', <Field
              label="Short bio"
              placeholder="What are you great at?"
              value={draft.bio}
              onChangeText={draft.setBio}
              multiline
              maxLength={500}
            />)}

            {fieldBlock('resume', <ResumeField draft={draft} />)}
          </>
        ) : (
          fieldBlock('bio', <Field
            label="About you / your team"
            placeholder="What kind of people are you hiring?"
            value={draft.bio}
            onChangeText={draft.setBio}
            multiline
          />)
        )}

        {draft.firstProblem ? (
          <Text className="mb-3 text-center text-sm text-gray-500">{draft.firstProblem}</Text>
        ) : null}
        <Button
          title={submitLabel}
          onPress={() => draft.save(onSaved)}
          loading={draft.saving}
          disabled={!!draft.firstProblem || uploadingPhoto}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Upload (PDF, Word, .txt) or paste a resume; the extracted text stays editable. */
export function ResumeField({ draft }: { draft: ProfileDraft }) {
  return (
    <View>
      <Pressable
        onPress={draft.uploadResume}
        disabled={draft.uploading}
        accessibilityRole="button"
        accessibilityLabel="Upload resume"
        className="mb-1.5 min-h-14 flex-row items-center justify-center rounded-2xl border-2 border-dashed border-brand/40 bg-brand-light px-4 py-3 active:opacity-80"
      >
        {draft.uploading ? (
          <ActivityIndicator color="#6C47FF" />
        ) : (
          <>
            <FileUp size={18} color="#6C47FF" />
            <Text className="ml-2 text-base font-semibold text-brand-dark">
              {draft.resume ? 'Replace resume' : 'Upload resume'}
            </Text>
          </>
        )}
      </Pressable>
      <Text className="mb-4 text-center text-xs text-gray-500">PDF, Word (.docx) or .txt, up to 5 MB</Text>

      <Field
        label={draft.resume ? 'Resume text (check it looks right)' : 'Or paste your resume'}
        placeholder="Paste your resume text here"
        value={draft.resume}
        onChangeText={draft.setResume}
        multiline
      />
      {draft.isCandidate && (draft.suggestions ? (
        <ResumeSuggestionsCard key={JSON.stringify(draft.suggestions)} draft={draft} suggestions={draft.suggestions} />
      ) : draft.resume.trim() ? (
        <Pressable
          onPress={() => draft.suggestFromResume()}
          accessibilityRole="button"
          className="mb-3 min-h-11 flex-row items-center"
        >
          <Sparkles size={16} color="#6C47FF" />
          <Text className="ml-2 flex-1 text-sm font-semibold text-brand">Fill in my profile from this resume</Text>
        </Pressable>
      ) : null)}
      {draft.isCandidate && draft.appliedNote ? (
        <Text className="mb-3 text-sm text-green-700">{draft.appliedNote}</Text>
      ) : null}
      <View className="mb-6 flex-row items-start rounded-xl bg-brand-light p-3">
        <Sparkles size={16} color="#6C47FF" />
        <Text className="ml-2 flex-1 text-xs text-brand-dark">
          We compare your title, skills, bio and resume with each job’s description to show you
          the best fits first.
        </Text>
      </View>
    </View>
  );
}

function ResumeSuggestionsCard({ draft, suggestions }: { draft: ProfileDraft; suggestions: ResumeSuggestions }) {
  const [title, setTitle] = useState(!draft.targetTitle.trim());
  const [skills, setSkills] = useState(suggestions.skills);
  const [summary, setSummary] = useState(!draft.bio.trim());

  return (
    <View className="mb-4 rounded-2xl bg-brand-light p-4">
      <View className="mb-2 flex-row items-center">
        <Sparkles size={18} color="#6C47FF" />
        <Text className="ml-2 text-base font-semibold text-brand-dark">From your resume</Text>
      </View>
      {suggestions.title ? (
        <SuggestionCheckbox checked={title} onPress={() => setTitle(!title)} label={`Set job title to “${suggestions.title}”`} />
      ) : null}
      {suggestions.skills.length ? (
        <View className="my-2">
          <Text className="mb-2 text-sm font-medium text-gray-700">Add skills</Text>
          <View className="flex-row flex-wrap">
            {suggestions.skills.map((skill) => {
              const checked = skills.includes(skill);
              return (
                <Pressable
                  key={skill}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={skill}
                  onPress={() => setSkills((current) => checked ? current.filter((item) => item !== skill) : [...current, skill])}
                  className={`mb-2 mr-2 min-h-11 justify-center rounded-full border px-3 py-2 ${checked ? 'border-brand bg-brand' : 'border-gray-200 bg-white'}`}
                >
                  <Text className={`text-sm ${checked ? 'text-white' : 'text-gray-700'}`}>{skill}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {suggestions.summary ? (
        <View className="mb-3">
          <SuggestionCheckbox checked={summary} onPress={() => setSummary(!summary)} label="Use your summary as your bio" />
          <Text className="ml-8 text-sm text-gray-600" numberOfLines={2}>{suggestions.summary}</Text>
        </View>
      ) : null}
      <Button title="Add to profile" onPress={() => draft.applySuggestions({ title, skills, summary })} />
      <Button title="No thanks" variant="ghost" onPress={draft.dismissSuggestions} />
    </View>
  );
}

function SuggestionCheckbox({ checked, onPress, label }: { checked: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={label} className="min-h-11 flex-row items-center py-2">
      <View className={`mr-3 h-5 w-5 items-center justify-center rounded border ${checked ? 'border-brand bg-brand' : 'border-gray-300 bg-white'}`}>
        {checked ? <Check size={14} color="#fff" /> : null}
      </View>
      <Text className="flex-1 text-sm text-gray-900">{label}</Text>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mb-6">
      <Text className="mb-3 text-sm font-medium text-gray-700">{title}</Text>
      {children}
    </View>
  );
}
