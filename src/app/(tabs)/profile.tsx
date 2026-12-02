import { router } from 'expo-router';
import { Banknote, Briefcase, Camera, Check, ChevronDown, ChevronRight, CircleCheck, Eye, FileText, LogOut, Pencil, Plus, ShieldCheck, Sparkles, UserRound } from 'lucide-react-native';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { SwipeBackground } from '@/components/SwipeBackground';
import { Avatar, Tag } from '@/components/ui';
import { type RecruiterHiring, useRecruiterHiring } from '@/hooks/useRecruiterHiring';
import { updateProfile } from '@/lib/api';
import { stateName } from '@/lib/costOfLiving';
import { formatSalaryRange } from '@/lib/format';
import { JOB_SEARCH_STATUS_INFO, JOB_SEARCH_STATUSES, type JobSearchStatus, jobSearchStatusInfo } from '@/lib/jobSearchStatus';
import { profileCompleteness } from '@/lib/profileCompleteness';
import type { ProfileField } from '@/lib/profileFields';
import type { Profile } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

function editProfileField(field: ProfileField) {
  router.push({ pathname: '/profile-edit', params: { field } });
}

export default function ProfileScreen() {
  const { profile, signOut } = useAuth();
  const { hiring, error: hiringError } = useRecruiterHiring(profile?.id, profile?.role === 'recruiter');
  if (!profile) return null;
  const isCandidate = profile.role === 'candidate';

  return (
    <ScrollView className="flex-1 bg-gray-50" contentContainerClassName="p-5 pb-10" contentContainerStyle={{ width: '100%', maxWidth: 680, alignSelf: 'center' }}>
      <View className="mb-5 overflow-hidden rounded-3xl border border-purple-100 bg-white">
        <View className="h-28 overflow-hidden bg-brand-light">
          <View className="absolute inset-0 opacity-60"><SwipeBackground /></View>
        </View>
        <View className="px-5 pb-6">
          <View className="-mt-10 flex-row items-end justify-between gap-3">
            <Pressable
              onPress={() => editProfileField('photo')}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo"
              className="rounded-full border-4 border-white bg-white active:opacity-80"
            >
              <Avatar uri={profile.avatar_url} name={profile.full_name} size={88} />
              <View className="absolute bottom-0 right-0 h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-brand">
                <Camera size={14} color="#fff" />
              </View>
            </Pressable>
            <Pressable onPress={() => router.push('/profile-edit')} accessibilityRole="button" accessibilityLabel="Edit profile" className="min-h-12 flex-row items-center rounded-2xl bg-brand-light px-4 py-3">
              <Pencil size={15} color="#4B2BD9" /><Text className="ml-2 text-sm font-semibold text-brand-dark">Edit profile</Text>
            </Pressable>
          </View>
          <Text accessibilityRole="header" className="mt-4 text-2xl font-extrabold tracking-tight text-gray-900">{profile.full_name || 'Your profile'}</Text>
          <Text className="mt-1 text-base text-gray-600">{isCandidate ? profile.target_title || 'Job seeker' : hiring?.company ? `Recruiter at ${hiring.company}` : 'Recruiter'}</Text>
          {isCandidate ? <>
            <JobSearchStatusBadge profile={profile} />
            <Pressable onPress={() => router.push('/profile-preview')} accessibilityRole="button" accessibilityHint="Shows your card the way recruiters see it" className="mt-3 min-h-11 flex-row items-center self-start rounded-2xl border border-purple-100 bg-white px-4 py-2 active:opacity-70">
              <Eye size={16} color="#4B2BD9" /><Text className="ml-2 text-sm font-semibold text-brand-dark">Preview my card</Text>
            </Pressable>
          </> : (
            <View className="mt-4 self-start rounded-full bg-brand-light px-3 py-1.5">
              <Text className="text-xs font-semibold text-brand-dark">Finding great talent</Text>
            </View>
          )}
        </View>
      </View>

      <CompletenessCard profile={profile} />

      <ProfileSection title="About" icon={<UserRound size={18} color="#6C47FF" />} field={profile.bio ? 'bio' : undefined}>
        {profile.bio ? <Text className="text-base leading-6 text-gray-700">{profile.bio}</Text> : <EmptyPrompt label="Add a bio" hint={isCandidate ? 'Tell recruiters a little about yourself and what you’d like to do next.' : 'Introduce yourself and the people you’re looking to hire.'} onPress={() => editProfileField('bio')} />}
      </ProfileSection>

      {isCandidate ? <>
        <ProfileSection title="Skills" icon={<Sparkles size={18} color="#6C47FF" />} field={profile.skills.length ? 'skills' : undefined}>
          {profile.skills.length ? <SkillList skills={profile.skills} /> : <EmptyPrompt label="Add your skills" hint="Skills help find roles that fit you." onPress={() => editProfileField('skills')} />}
        </ProfileSection>
        <ProfileSection title="Resume" icon={<FileText size={18} color="#6C47FF" />} field={profile.resume_text?.trim() ? 'resume' : undefined}>
          <ResumeStatus resumeText={profile.resume_text} />
        </ProfileSection>
        <ProfileSection title="Job preferences" icon={<Banknote size={18} color="#6C47FF" />}>
          <ProfilePreference title="Target role" field="title" value={profile.target_title} emptyLabel="Add your target role" className="mb-5" />
          <ProfilePreference
            title="Desired salary"
            field="salary"
            value={profile.target_salary_min == null && profile.target_salary_max == null ? null : formatSalaryRange(profile.target_salary_min, profile.target_salary_max)}
            emptyLabel="Add your desired salary"
            valueClassName="text-xl font-bold"
          />
          <ProfilePreference title="Where you live" field="home" value={profile.home_state ? stateName(profile.home_state) : null} emptyLabel="Add where you live" className="mt-5" />
          <Text className="mt-1 text-xs text-gray-500">Only you can see this</Text>
        </ProfileSection>
      </> : <HiringSection hiring={hiring} error={hiringError} />}
      <Text accessibilityRole="header" className="mb-2 ml-1 mt-4 text-xs font-semibold uppercase tracking-wider text-gray-500">Account</Text>
      <View className="overflow-hidden rounded-3xl border border-purple-100 bg-white">
        <AccountRow icon={<ShieldCheck size={18} color="#6C47FF" />} label="Privacy statement" onPress={() => router.push('/privacy')} />
        <View className="ml-16 h-px bg-gray-100" />
        <AccountRow icon={<LogOut size={18} color="#6C47FF" />} label="Sign out" onPress={signOut} />
      </View>
      <Pressable
        onPress={() => router.push('/delete-account')}
        accessibilityRole="button"
        accessibilityHint="Opens a screen to permanently delete your account"
        className="mt-8 min-h-12 items-center justify-center active:opacity-60"
      >
        <Text className="text-sm font-semibold text-red-600">Delete account</Text>
      </Pressable>
    </ScrollView>
  );
}

function HiringSection({ hiring, error }: { hiring: RecruiterHiring | null; error: boolean }) {
  return (
    <ProfileSection title="Hiring" icon={<Briefcase size={18} color="#6C47FF" />}>
      {!hiring ? (
        error ? <Text className="text-sm text-gray-500">Couldn’t load your jobs right now.</Text> : <ActivityIndicator color="#6C47FF" />
      ) : !hiring.openJobs.length ? (
        <>
          <EmptyPrompt label="Post a job" hint={hiring.totalJobs ? 'None of your jobs are open right now.' : 'Candidates see your open roles when they swipe.'} onPress={() => router.push('/job/edit')} />
          {hiring.totalJobs ? (
            <Pressable onPress={() => router.push('/jobs')} accessibilityRole="button" className="mt-2 min-h-11 justify-center active:opacity-60">
              <Text className="text-sm font-semibold text-brand">Manage jobs</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <>
          <View className="mb-4 flex-row gap-3">
            <HiringStat value={hiring.openJobs.length} label={hiring.openJobs.length === 1 ? 'open role' : 'open roles'} />
            <HiringStat value={hiring.applicants} label={hiring.applicants === 1 ? 'applicant' : 'applicants'} />
          </View>
          {hiring.openJobs.slice(0, 3).map((job) => {
            const count = hiring.applicantsByJob[job.id] ?? 0;
            return (
              <Pressable
                key={job.id}
                onPress={() => router.push({ pathname: '/review/[jobId]', params: { jobId: job.id } })}
                accessibilityRole="button"
                accessibilityLabel={`${job.title}, ${count} ${count === 1 ? 'applicant' : 'applicants'}. Review applicants`}
                className="min-h-12 flex-row items-center border-t border-gray-100 py-2 active:opacity-70"
              >
                <Text className="flex-1 text-base font-semibold text-gray-900" numberOfLines={1}>{job.title}</Text>
                <Text className="ml-3 text-sm text-gray-500">{count} {count === 1 ? 'applicant' : 'applicants'}</Text>
                <ChevronRight size={18} color="#9CA3AF" />
              </Pressable>
            );
          })}
          <Pressable onPress={() => router.push('/jobs')} accessibilityRole="button" className="mt-1 min-h-11 justify-center active:opacity-60">
            <Text className="text-sm font-semibold text-brand">{hiring.openJobs.length > 3 ? `See all ${hiring.openJobs.length} jobs` : 'Manage jobs'}</Text>
          </Pressable>
        </>
      )}
    </ProfileSection>
  );
}

function HiringStat({ value, label }: { value: number; label: string }) {
  return (
    <View className="flex-1 rounded-2xl bg-brand-light px-4 py-3">
      <Text className="text-2xl font-extrabold text-brand-dark">{value}</Text>
      <Text className="text-xs font-semibold text-brand-dark">{label}</Text>
    </View>
  );
}

function AccountRow({ icon, label, onPress }: { icon: ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="min-h-14 flex-row items-center px-5 py-3 active:bg-gray-50">
      <View className="mr-3 h-8 w-8 items-center justify-center rounded-xl bg-brand-light">{icon}</View>
      <Text className="flex-1 text-base font-semibold text-gray-900">{label}</Text>
      <ChevronRight size={18} color="#9CA3AF" />
    </Pressable>
  );
}

function CompletenessCard({ profile }: { profile: Profile }) {
  const { percent, items, next } = profileCompleteness(profile);
  if (!next) return null;
  const done = items.filter((item) => item.done).length;
  return (
    <Pressable
      onPress={() => editProfileField(next.key)}
      accessibilityRole="button"
      accessibilityLabel={`Profile ${percent}% complete. Next: ${next.label}`}
      accessibilityHint={next.benefit}
      className="mb-4 rounded-3xl border border-purple-100 bg-white p-5 active:opacity-80"
    >
      <View className="flex-row items-baseline justify-between">
        <Text className="text-base font-bold text-gray-900">Profile {percent}% complete</Text>
        <Text className="text-xs font-semibold text-gray-500">{done} of {items.length}</Text>
      </View>
      <View
        className="mt-3 h-2 overflow-hidden rounded-full bg-brand-light"
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: percent }}
      >
        <View className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
      </View>
      <View className="mt-4 flex-row items-center">
        <Plus size={16} color="#6C47FF" />
        <View className="ml-2 flex-1">
          <Text className="text-sm font-bold text-brand">Next: {next.label}</Text>
          <Text className="mt-0.5 text-sm leading-5 text-gray-500">{next.benefit}</Text>
        </View>
        <ChevronRight size={18} color="#9CA3AF" />
      </View>
    </Pressable>
  );
}

function JobSearchStatusBadge({ profile }: { profile: Profile }) {
  const { setProfileLocal } = useAuth();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = jobSearchStatusInfo(profile.job_search_status);

  const choose = async (status: JobSearchStatus) => {
    setOpen(false);
    if (status === profile.job_search_status) return;
    const previous = profile;
    setError(null);
    setProfileLocal({ ...profile, job_search_status: status });
    try {
      setProfileLocal(await updateProfile(profile.id, { job_search_status: status }));
    } catch {
      setProfileLocal(previous);
      setError('Couldn’t update your status. Try again.');
    }
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Job search status: ${info.label}`}
        accessibilityHint="Choose how actively you’re looking. Recruiters see this."
        className="mt-4 min-h-11 flex-row items-center self-start rounded-full bg-brand-light px-4 py-2 active:opacity-70"
      >
        <View className={`h-2 w-2 rounded-full ${info.dot}`} />
        <Text className="ml-2 text-sm font-semibold text-brand-dark">{info.label}</Text>
        <ChevronDown size={14} color="#4B2BD9" style={{ marginLeft: 4 }} />
      </Pressable>
      {error ? <Text accessibilityRole="alert" className="mt-2 text-sm text-red-700">{error}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1 justify-end bg-black/40" onPress={() => setOpen(false)} accessibilityLabel="Close">
          <Pressable className="w-full self-center rounded-t-3xl bg-white px-5 pb-10 pt-6" style={{ maxWidth: 680 }} onPress={() => undefined}>
            <Text accessibilityRole="header" className="text-lg font-bold text-gray-900">How actively are you looking?</Text>
            <Text className="mb-4 mt-1 text-sm text-gray-500">Recruiters see this on your card.</Text>
            {JOB_SEARCH_STATUSES.map((status) => {
              const option = JOB_SEARCH_STATUS_INFO[status];
              const selected = status === (profile.job_search_status ?? 'open');
              return (
                <Pressable
                  key={status}
                  onPress={() => choose(status)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={option.label}
                  accessibilityHint={option.description}
                  className={`mb-2 min-h-14 flex-row items-center rounded-2xl border px-4 py-3 ${selected ? 'border-brand bg-brand-light' : 'border-gray-200 bg-white'} active:opacity-80`}
                >
                  <View className={`h-2.5 w-2.5 rounded-full ${option.dot}`} />
                  <View className="ml-3 flex-1">
                    <Text className="text-base font-semibold text-gray-900">{option.label}</Text>
                    <Text className="mt-0.5 text-sm text-gray-500">{option.description}</Text>
                  </View>
                  {selected ? <Check size={18} color="#6C47FF" /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function ResumeStatus({ resumeText }: { resumeText: string | null }) {
  const text = resumeText?.trim();
  if (text) {
    const words = text.split(/\s+/).length;
    return (
      <View>
        <View className="flex-row items-center">
          <CircleCheck size={18} color="#16A34A" />
          <Text className="ml-2 text-base font-semibold text-gray-900">Resume added</Text>
        </View>
        <Text className="mt-1 text-sm text-gray-500">~{words.toLocaleString()} words · used to rank jobs for you</Text>
      </View>
    );
  }
  return <EmptyPrompt label="Add your resume" hint="No resume yet. Add one to get better job matches." onPress={() => editProfileField('resume')} />;
}

const SKILL_PREVIEW_COUNT = 8;

function SkillList({ skills }: { skills: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const hiddenCount = skills.length - SKILL_PREVIEW_COUNT;
  const canCollapse = hiddenCount > 0;
  const visible = canCollapse && !expanded ? skills.slice(0, SKILL_PREVIEW_COUNT) : skills;
  return (
    <View className="flex-row flex-wrap">
      {visible.map((skill) => <Tag key={skill} label={skill} highlighted />)}
      {canCollapse ? (
        <Pressable
          onPress={() => setExpanded((value) => !value)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show fewer skills' : `Show ${hiddenCount} more skills`}
          accessibilityState={{ expanded }}
          hitSlop={{ top: 8, bottom: 8 }}
          className="mb-2 mr-2 rounded-full border border-brand/40 bg-white px-3 py-[5px] active:opacity-70"
        >
          <Text className="text-xs font-semibold text-brand">{expanded ? 'Show less' : `+${hiddenCount} more`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ProfileSection({ title, icon, field, children }: { title: string; icon: ReactNode; field?: ProfileField; children: ReactNode }) {
  return (
    <View className="mb-4 rounded-3xl border border-purple-100 bg-white p-5">
      <View className="mb-4 flex-row items-center">
        <View className="mr-3 h-9 w-9 items-center justify-center rounded-xl bg-brand-light">{icon}</View>
        <Text accessibilityRole="header" className="text-base font-bold text-gray-900">{title}</Text>
        {field ? (
          <Pressable onPress={() => editProfileField(field)} accessibilityRole="button" accessibilityLabel={`Edit ${title}`} className="-my-1 ml-auto h-11 w-11 items-center justify-center rounded-xl active:bg-brand-light">
            <Pencil size={15} color="#6C47FF" />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function ProfilePreference({ title, field, value, emptyLabel, className, valueClassName = 'text-base font-semibold' }: {
  title: string;
  field: ProfileField;
  value: string | null;
  emptyLabel: string;
  className?: string;
  valueClassName?: string;
}) {
  const label = <Text className="text-xs font-semibold uppercase tracking-wider text-gray-500">{title}</Text>;
  return (
    <View className={className}>
      {value ? (
        <Pressable onPress={() => editProfileField(field)} accessibilityRole="button" accessibilityLabel={`Edit ${title}: ${value}`} className="min-h-11 active:opacity-70">
          {label}
          <Text className={`mt-1 text-gray-900 ${valueClassName}`}>{value}</Text>
        </Pressable>
      ) : (
        <>
          {label}
          <View className="mt-2"><EmptyPrompt label={emptyLabel} onPress={() => editProfileField(field)} /></View>
        </>
      )}
    </View>
  );
}

function EmptyPrompt({ label, hint, onPress }: { label: string; hint?: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      className="min-h-12 justify-center rounded-2xl border-2 border-dashed border-brand/40 bg-brand-light/50 px-4 py-3 active:opacity-70"
    >
      <View className="flex-row items-center">
        <Plus size={18} color="#6C47FF" />
        <Text className="ml-2 text-base font-bold text-brand">{label}</Text>
      </View>
      {hint ? <Text className="mt-1 text-sm leading-5 text-gray-500">{hint}</Text> : null}
    </Pressable>
  );
}
