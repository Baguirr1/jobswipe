import { Check, ChevronDown, ChevronUp, ExternalLink, MapPin, Zap } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Text, View, type ViewProps } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { JobDescription } from '@/components/JobDescription';
import { describeVsHome, homeForJob } from '@/components/SavedInsights';
import { SwipeBackground } from '@/components/SwipeBackground';
import { CompanyLogo, Tag } from '@/components/ui';
import { formatPay, sourceLabel } from '@/lib/format';
import { employmentTypeLabel, workplaceTypeLabel } from '@/lib/jobLabels';
import { explainMatch, summarizeMatch } from '@/lib/matchReasons';
import type { Profile, RecommendedJob } from '@/lib/types';

interface Props {
  job: RecommendedJob;
  /** The candidate: their skills are highlighted and compared with the job's. */
  me?: Pick<Profile, 'skills' | 'target_salary_min' | 'target_salary_max'> & Partial<Pick<Profile, 'home_state'>> | null;
}

const MAX_FRONT_SKILLS = 3;
/** Below this content height (small phones, short browser windows) the front uses a tighter layout. */
const COMPACT_BELOW = 400;

/**
 * Summary side of the card. Kept short enough to fit a ~390x844 phone without
 * scrolling (it lives inside a swipeable card, so no inner ScrollView). Pay
 * caveats, cost of living and the full skills breakdown are on the back.
 */
export function JobCardFront({ job, me }: Props) {
  const reasons = explainMatch(job, me);
  const totalSkills = reasons.have.length + reasons.missing.length;
  const imported = job.source !== 'jobswipe';
  const pay = formatPay(job);
  const source = sourceLabel(job.source)?.replace(/^via /i, '');
  // Matched skills first, so the chips agree with the "X of Y skills" pill.
  const skills = [
    ...reasons.have.map((label) => ({ label, have: true })),
    ...reasons.missing.map((label) => ({ label, have: false })),
  ];
  const shown = skills.slice(0, MAX_FRONT_SKILLS);
  const hidden = skills.length - shown.length;
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const compact = contentHeight != null && contentHeight < COMPACT_BELOW;

  // Text with numberOfLines may shrink on web (it gets overflow: hidden), so a
  // full card squashed the company and pay lines to nothing. Those lines are
  // shrink-0; the skill chips below are what gets clipped when space runs out.
  return (
    <View className="flex-1">
      <SwipeBackground dark />
      <View className="flex-1 p-6">
        <View
          className="flex-1 overflow-hidden"
          onLayout={(e) => setContentHeight(Math.round(e.nativeEvent.layout.height))}
        >
          <View className="shrink-0 flex-row items-start justify-between">
            <CompanyLogo uri={job.company_logo} name={job.company_name} size={56} />
            {job.match_score_percentage != null ? (
              <View className="items-end rounded-2xl bg-white/15 px-3 py-2">
                <Text className="text-sm font-bold text-white">{Math.round(job.match_score_percentage)}% match</Text>
                <Text className="mt-0.5 text-[11px] text-purple-100">
                  {totalSkills > 0 ? `${reasons.have.length} of ${totalSkills} skills` : 'Based on your profile'}
                </Text>
              </View>
            ) : null}
          </View>

          <View
            className={`${compact ? 'mt-4' : 'mt-6'} shrink-0 self-start flex-row items-center rounded-full px-3 py-1 ${
              imported ? 'bg-white/15' : 'bg-green-400/25'
            }`}
          >
            {imported ? <ExternalLink size={12} color="#E9D5FF" /> : <Zap size={12} color="#BBF7D0" fill="#BBF7D0" />}
            <Text
              className={`ml-1.5 text-xs font-bold uppercase tracking-wider ${
                imported ? 'text-purple-100' : 'text-green-100'
              }`}
              numberOfLines={1}
            >
              {imported ? `External listing${source ? ` · ${source}` : ''}` : 'Quick apply'}
            </Text>
          </View>

          <Text
            className={`shrink-0 font-extrabold text-white ${compact ? 'mt-2.5 text-2xl leading-8' : 'mt-3 text-3xl leading-9'}`}
            numberOfLines={compact ? 2 : 3}
          >
            {job.title}
          </Text>
          <Text className="mt-1.5 shrink-0 text-lg font-medium text-purple-100" numberOfLines={1}>{job.company_name}</Text>
          <View className={`${compact ? 'mt-2' : 'mt-3'} shrink-0 flex-row items-center`}>
            <MapPin size={15} color="#DDD6FE" />
            <Text className="ml-2 flex-1 text-sm text-purple-100" numberOfLines={compact ? 1 : 2}>
              {[job.location, workplaceTypeLabel(job.workplace_type) ?? (job.is_remote ? 'Remote' : 'On-site'), employmentTypeLabel(job.employment_type)]
                .filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Text
            className={`${compact ? 'mt-2' : 'mt-3'} shrink-0 ${pay.estimated ? 'text-xl font-semibold text-purple-100' : 'text-2xl font-bold text-white'}`}
            numberOfLines={1}
          >
            {pay.text}
          </Text>

          {shown.length > 0 ? (
            <View className={`${compact ? 'mt-3' : 'mt-5'} flex-row flex-wrap items-center`}>
              {shown.map(({ label, have }) =>
                have ? (
                  <View
                    key={label}
                    accessible
                    accessibilityLabel={`${label}, you have this skill`}
                    className="mb-2 mr-2 flex-row items-center rounded-full bg-white/20 px-3 py-1.5"
                  >
                    <View accessibilityElementsHidden importantForAccessibility="no">
                      <Check size={12} color="#FFFFFF" strokeWidth={3} />
                    </View>
                    <Text className="ml-1 text-xs font-semibold text-white">{label}</Text>
                  </View>
                ) : (
                  <View
                    key={label}
                    accessible
                    accessibilityLabel={`${label}, skill to add`}
                    className="mb-2 mr-2 rounded-full border border-dashed border-white/40 px-3 py-1.5"
                  >
                    <Text className="text-xs font-medium text-purple-100">{label}</Text>
                  </View>
                ),
              )}
              {hidden > 0 ? <Text className="mb-2 text-xs font-medium text-purple-100">+{hidden} more</Text> : null}
            </View>
          ) : null}
        </View>

        <View
          className="mt-3 self-center flex-row items-center rounded-full bg-white/15 px-4 py-2"
        >
          <View accessibilityElementsHidden importantForAccessibility="no">
            <ChevronUp size={14} color="#F3E8FF" strokeWidth={2.5} />
          </View>
          <Text className="ml-1.5 text-xs font-semibold text-purple-100">Details</Text>
        </View>
      </View>
    </View>
  );
}

/**
 * Makes a view a button for screen readers and keyboards only. Pointer taps are
 * left to the swipe deck's own tap gesture, so a tap doesn't flip the card twice.
 */
function accessibleOnlyButton(label: string, onActivate?: () => void): ViewProps {
  if (!onActivate) return {};
  return {
    accessible: true,
    accessibilityRole: 'button',
    accessibilityLabel: label,
    accessibilityActions: [{ name: 'activate', label }],
    onAccessibilityTap: onActivate,
    onAccessibilityAction: ({ nativeEvent }) => {
      if (nativeEvent.actionName === 'activate') onActivate();
    },
    ...(Platform.OS === 'web'
      ? {
          // Keyboard and screen-reader clicks report no pointer (detail === 0).
          onClick: (event: { detail?: number }) => {
            if (event.detail === 0) onActivate();
          },
        }
      : {}),
  } as ViewProps;
}

export function JobCardBack({ job, me, onFlip }: Props & { onFlip?: () => void }) {
  const attribution = sourceLabel(job.source);
  const reasons = explainMatch(job, me);
  return (
    <View className="flex-1 p-6">
      <View className="flex-row items-center">
        <CompanyLogo uri={job.company_logo} name={job.company_name} size={40} />
        <View className="ml-3 flex-1">
          <Text className="text-lg font-bold text-gray-900" numberOfLines={1}>
            {job.title}
          </Text>
          <Text className="text-sm text-gray-500">{job.company_name}</Text>
        </View>
      </View>
      <ScrollView className="mt-4 flex-1" showsVerticalScrollIndicator={false}>
        <PaySection job={job} homeState={me?.home_state ?? null} />
        <WhyThisMatch score={job.match_score_percentage} reasons={reasons} />
        <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-600">
          About the role
        </Text>
        <JobDescription text={job.description} />
        {attribution ? (
          <Text className="pb-6 pt-4 text-sm text-gray-600">
            {attribution}. Save it, then apply from the Saved tab.
          </Text>
        ) : (
          <View className="mb-6 mt-4 rounded-2xl border border-green-100 bg-green-50 p-4">
            <Text className="mb-1 text-xs font-semibold uppercase tracking-wider text-green-700">
              What happens when you apply
            </Text>
            <Text className="text-sm leading-5 text-gray-700">
              {job.company_name} sees your name, photo, target role, desired salary, bio, skills and
              resume. If they like you back, it’s a match and you can chat.
            </Text>
          </View>
        )}
      </ScrollView>
      <View
        className="mt-2 self-center flex-row items-center rounded-full bg-gray-100 px-4 py-2"
        {...accessibleOnlyButton('Back to summary', onFlip)}
      >
        <View accessibilityElementsHidden importantForAccessibility="no">
          <ChevronDown size={14} color="#374151" strokeWidth={2.5} />
        </View>
        <Text className="ml-1.5 text-xs font-semibold text-gray-700">Back to summary</Text>
      </View>
    </View>
  );
}

function WhyThisMatch({
  score,
  reasons,
}: {
  score: number | null;
  reasons: ReturnType<typeof explainMatch>;
}) {
  const summary = summarizeMatch(reasons);
  const salaryText = {
    fits: 'The listed pay reaches your target salary.',
    below: 'The listed pay is below your target salary.',
    unknown: null,
  }[reasons.salary];
  return (
    <View className="mb-6 rounded-2xl bg-brand-light p-4">
      <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-brand-dark">
        Why this match
      </Text>
      <Text className="mb-3 text-sm text-gray-700">
        {score != null
          ? `${Math.round(score)}% match, based on how closely your resume, skills and target role line up with this job's description.`
          : 'We’re still working out how well this job fits you. Check back in a minute.'}
      </Text>
      {summary ? <Text className="mb-3 text-sm font-medium text-gray-800">{summary}</Text> : null}
      {reasons.have.length > 0 ? (
        <>
          <Text className="mb-1.5 text-xs font-semibold text-gray-600">Skills you have</Text>
          <View className="flex-row flex-wrap">
            {reasons.have.map((s) => (
              <Tag key={s} label={s} highlighted />
            ))}
          </View>
        </>
      ) : null}
      {reasons.missing.length > 0 ? (
        <>
          <Text className="mb-1.5 mt-1 text-xs font-semibold text-gray-600">Skills to add</Text>
          <View className="flex-row flex-wrap">
            {reasons.missing.map((s) => (
              <Tag key={s} label={s} />
            ))}
          </View>
        </>
      ) : null}
      {salaryText ? <Text className="mt-1 text-sm text-gray-700">{salaryText}</Text> : null}
    </View>
  );
}

/** Pay with its caveats: where an estimate comes from, and what it's worth at home prices. */
function PaySection({ job, homeState }: { job: RecommendedJob; homeState: string | null }) {
  const pay = formatPay(job);
  const vsHome = homeForJob(job, homeState);
  const showHome = !!vsHome && vsHome.jobState !== vsHome.homeState;
  return (
    <View className="mb-4 rounded-2xl border border-gray-200 p-4">
      <Text className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-600">Pay</Text>
      <Text className="text-lg font-bold text-gray-900">{pay.text}</Text>
      {pay.note ? <Text className="mt-0.5 text-xs text-gray-600">{pay.note}</Text> : null}
      {showHome ? (
        <Text className="mt-1 text-sm text-gray-700">
          ≈ ${Math.round(vsHome.atHomePrices / 1000)}k at {vsHome.homeState} prices · {describeVsHome(vsHome)}
        </Text>
      ) : null}
    </View>
  );
}
