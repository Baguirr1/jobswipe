import { router, useFocusEffect } from 'expo-router';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MoreHorizontal,
  StickyNote,
  Trash2,
} from 'lucide-react-native';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Platform, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';

import { JobDescription } from '@/components/JobDescription';
import { colForJob, describeRpp, describeVsHome, homeForJob, SavedInsights } from '@/components/SavedInsights';
import { Button, CompanyLogo, Tag } from '@/components/ui';
import { getSavedJobs, removeSavedJob, setSavedJobNote, setSavedJobStage, updateProfile } from '@/lib/api';
import { NO_WAGE_TAX_STATES } from '@/lib/costOfLiving';
import { formatPay, sourceLabel, timeAgo } from '@/lib/format';
import { showAlert } from '@/lib/notify';
import type { ApplicationStage, SavedJob } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

type Segment = 'todo' | 'active' | 'closed';

/** How long "Removed · Undo" stays up before the removal is sent. */
const UNDO_MS = 5000;
/** About eight lines of compact description before "Read more". */
const DESCRIPTION_PREVIEW_HEIGHT = 168;
const DESCRIPTION_PREVIEW_CHARS = 400;
// Bands of rising white opacity that fade the clipped description out (no gradient dependency).
const DESCRIPTION_FADE_BANDS = [0.15, 0.35, 0.55, 0.75, 0.9];
const DESCRIPTION_FADE_HEIGHT = 40;
const NO_SKILLS: ReadonlySet<string> = new Set();
const normalizeSkill = (s: string) => s.trim().toLowerCase();

const SEGMENT_OF: Record<ApplicationStage, Segment> = {
  saved: 'todo',
  applied: 'active',
  interviewing: 'active',
  offer: 'active',
  rejected: 'closed',
};

const STAGES: { value: ApplicationStage; label: string; pill: string; text: string }[] = [
  { value: 'saved', label: 'Not applied', pill: 'bg-gray-100', text: 'text-gray-700' },
  { value: 'applied', label: 'Applied', pill: 'bg-blue-50', text: 'text-blue-700' },
  { value: 'interviewing', label: 'Interviewing', pill: 'bg-amber-50', text: 'text-amber-700' },
  { value: 'offer', label: 'Offer', pill: 'bg-green-50', text: 'text-green-700' },
  { value: 'rejected', label: 'Rejected', pill: 'bg-red-50', text: 'text-red-700' },
];
const stageInfo = (s: ApplicationStage) => STAGES.find((x) => x.value === s)!;

const EMPTY: Record<Segment, { title: string; body: string }> = {
  todo: {
    title: 'Nothing to apply to',
    body: 'Swipe right on listings from job boards to save them here.',
  },
  active: {
    title: 'No applications yet',
    body: 'After applying on the company’s site, set the job to “Applied” to track it here.',
  },
  closed: {
    title: 'Nothing closed',
    body: 'Jobs you mark as rejected move here, so your active list stays focused.',
  },
};

function Separator({ leadingItem }: { leadingItem?: SavedJob | null }) {
  return leadingItem === null ? null : <View className="h-4" />;
}

export default function SavedJobsScreen() {
  const { profile, setProfileLocal } = useAuth();
  const profileId = profile?.id;
  const [optimisticHome, setOptimisticHome] = useState<string | null | undefined>(undefined);
  const homeState = optimisticHome === undefined ? profile?.home_state ?? null : optimisticHome;
  // Keyed on the skills' contents so the Set (and the memoized rows) stay stable across profile refreshes.
  const skillsKey = (profile?.skills ?? []).map(normalizeSkill).filter(Boolean).join('\n');
  const profileSkills = useMemo<ReadonlySet<string>>(
    () => (skillsKey ? new Set(skillsKey.split('\n')) : NO_SKILLS),
    [skillsKey],
  );
  const [savingHome, setSavingHome] = useState(false);
  const [saved, setSaved] = useState<SavedJob[]>([]);
  const [segment, setSegment] = useState<Segment>('todo');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped by every load and every change. A load only applies its result if
  // nothing happened since it started, so a slow refresh can't undo a newer edit.
  const version = useRef(0);
  const listRef = useRef<FlatList<SavedJob | null>>(null);
  const pendingRef = useRef<{ item: SavedJob; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [pending, setPending] = useState<SavedJob | null>(null);

  const load = useCallback(async () => {
    if (!profileId) return;
    const started = ++version.current;
    setRefreshing(true);
    try {
      const rows = await getSavedJobs(profileId);
      if (started !== version.current) return;
      // A job waiting out its undo window is still on the server; keep it hidden.
      const hidden = pendingRef.current?.item.job.id;
      setSaved(hidden ? rows.filter((s) => s.job.id !== hidden) : rows);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
      setLoaded(true);
    }
  }, [profileId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const patch = useCallback((jobId: string, fields: Partial<SavedJob>) => {
    setSaved((prev) => prev.map((s) => (s.job.id === jobId ? { ...s, ...fields } : s)));
  }, []);

  const changeStage = useCallback(async (item: SavedJob, stage: ApplicationStage) => {
    if (stage === item.stage) return;
    version.current++;
    const now = new Date().toISOString();
    patch(item.job.id, {
      stage,
      tracked_at: now,
      applied_at: stage === 'saved' ? null : item.applied_at ?? now,
    });
    try {
      await setSavedJobStage(item.job.id, stage);
    } catch (e) {
      patch(item.job.id, { stage: item.stage, tracked_at: item.tracked_at, applied_at: item.applied_at });
      showAlert('Couldn’t update', (e as Error).message);
    }
  }, [patch]);

  const saveNote = useCallback(async (item: SavedJob, note: string): Promise<boolean> => {
    const trimmed = note.trim();
    if (trimmed === item.note) return true;
    version.current++;
    patch(item.job.id, { note: trimmed, tracked_at: new Date().toISOString() });
    try {
      await setSavedJobNote(item.job.id, trimmed);
      return true;
    } catch (e) {
      patch(item.job.id, { note: item.note, tracked_at: item.tracked_at });
      showAlert('Couldn’t save the note', (e as Error).message);
      return false;
    }
  }, [patch]);

  // Removal waits UNDO_MS before reaching the server, so "Undo" is just a
  // local restore. Only one removal is pending at a time; starting another (or
  // leaving the screen) commits the previous one right away.
  const commitRemoval = useCallback(async (item: SavedJob) => {
    try {
      await removeSavedJob(item.job.id);
    } catch (e) {
      setSaved((prev) => (prev.some((s) => s.job.id === item.job.id) ? prev : [item, ...prev]));
      showAlert('Couldn’t remove', (e as Error).message);
    }
  }, []);

  const flushRemoval = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPending(null);
    commitRemoval(p.item);
  }, [commitRemoval]);

  const remove = useCallback((item: SavedJob) => {
    flushRemoval();
    version.current++;
    setSaved((prev) => prev.filter((s) => s.job.id !== item.job.id));
    setExpanded((cur) => (cur === item.job.id ? null : cur));
    const timer = setTimeout(flushRemoval, UNDO_MS);
    pendingRef.current = { item, timer };
    setPending(item);
  }, [flushRemoval]);

  const undoRemoval = () => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPending(null);
    version.current++;
    setSaved((prev) => (prev.some((s) => s.job.id === p.item.job.id) ? prev : [p.item, ...prev]));
  };

  // Commit a pending removal when the screen loses focus or unmounts.
  useFocusEffect(useCallback(() => flushRemoval, [flushRemoval]));

  const changeHomeState = async (state: string | null) => {
    if (!profileId || savingHome) return;
    setOptimisticHome(state);
    setSavingHome(true);
    try {
      const next = await updateProfile(profileId, { home_state: state });
      setProfileLocal(next);
    } catch (e) {
      showAlert('Couldn’t save where you live', (e as Error).message);
    } finally {
      setOptimisticHome(undefined);
      setSavingHome(false);
    }
  };

  const openApply = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      showAlert('Couldn’t open the listing', url);
    }
  }, []);

  const toggleExpand = useCallback((jobId: string) => {
    setExpanded((cur) => (cur === jobId ? null : jobId));
  }, []);

  const counts = { todo: 0, active: 0, closed: 0 };
  const stageCounts: Partial<Record<ApplicationStage, number>> = {};
  for (const s of saved) {
    counts[SEGMENT_OF[s.stage]]++;
    stageCounts[s.stage] = (stageCounts[s.stage] ?? 0) + 1;
  }
  const rows = saved.filter((s) => SEGMENT_OF[s.stage] === segment);
  const pipeline = (['applied', 'interviewing', 'offer'] as const)
    .filter((s) => stageCounts[s])
    .map((s) => `${stageCounts[s]} ${stageInfo(s).label.toLowerCase()}`);
  const summary = [`${counts.todo} to apply`, ...pipeline].join(' · ');

  return (
    <View className="flex-1 bg-gray-50" style={{ width: '100%', maxWidth: 680, alignSelf: 'center' }}>
      <FlatList<SavedJob | null>
        ref={listRef}
        // Rows have varying heights; if the target isn't laid out yet, get close and retry once.
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
          setTimeout(() => listRef.current?.scrollToIndex({ index, viewOffset: 80, animated: true }), 100);
        }}
        data={[null, ...rows]}
        keyExtractor={(s) => s?.job.id ?? 'segments'}
        stickyHeaderIndices={[1]}
        contentContainerClassName="flex-grow p-5"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor="#6C47FF" colors={['#6C47FF']} />}
        ItemSeparatorComponent={Separator}
        ListHeaderComponent={
          <>
            <View className="mb-4">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-gray-900">Application tracker</Text>
              <Text className="mt-0.5 text-sm text-gray-500">
                {saved.length === 0 ? 'Save roles you love, then track every application here.' : summary}
              </Text>
            </View>
            <SavedInsights
              saved={saved}
              profile={profile}
              homeState={homeState}
              savingHome={savingHome}
              onHomeStateChange={changeHomeState}
              onOpenJob={(jobId) => {
                const s = saved.find((x) => x.job.id === jobId);
                if (!s) return;
                const target = SEGMENT_OF[s.stage];
                setSegment(target);
                setExpanded(jobId);
                // Row 0 is the pinned segment control, so the card is one further down.
                const index = saved.filter((x) => SEGMENT_OF[x.stage] === target).findIndex((x) => x.job.id === jobId) + 1;
                if (Platform.OS === 'web') {
                  // On web, cells don't re-measure when the Insights panel above them grows, so
                  // scrollToIndex lands short; scroll the card's own element instead.
                  requestAnimationFrame(() =>
                    document.getElementById(`saved-job-${jobId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                  );
                } else {
                  requestAnimationFrame(() => listRef.current?.scrollToIndex({ index, viewOffset: 80, animated: true }));
                }
              }}
            />

            {error ? (
              <Pressable onPress={load} accessibilityRole="button" className="mb-4 rounded-xl bg-red-50 px-4 py-3">
                <Text className="text-sm text-red-700">Couldn’t load saved jobs. Tap to try again.</Text>
              </Pressable>
            ) : null}
          </>
        }
        ListFooterComponentStyle={rows.length === 0 ? { flexGrow: 1 } : undefined}
        ListFooterComponent={
          !loaded || error || rows.length > 0 ? undefined : (
            <View className="flex-1 items-center justify-center px-8">
              <Bookmark size={56} color="#C4B5FD" />
              <Text className="mt-4 text-center text-lg font-semibold text-gray-800">{EMPTY[segment].title}</Text>
              <Text className="mt-1 text-center text-gray-500">{EMPTY[segment].body}</Text>
              {segment === 'todo' ? (
                <Button title="Discover jobs" onPress={() => router.navigate('/')} className="mt-6" />
              ) : null}
            </View>
          )
        }
        renderItem={({ item }) =>
          item === null ? (
            <View className="bg-gray-50 pb-5">
              <View accessibilityRole="tablist" className="flex-row gap-1.5 rounded-2xl bg-brand-light p-1.5">
                <SegmentButton label={`To apply (${counts.todo})`} selected={segment === 'todo'} onPress={() => setSegment('todo')} />
                <SegmentButton label={`Active (${counts.active})`} selected={segment === 'active'} onPress={() => setSegment('active')} />
                <SegmentButton label={`Closed (${counts.closed})`} selected={segment === 'closed'} onPress={() => setSegment('closed')} />
              </View>
            </View>
          ) : (
            <SavedJobRow
              item={item}
              homeState={homeState}
              profileSkills={profileSkills}
              expanded={expanded === item.job.id}
              onToggleExpand={toggleExpand}
              onApply={openApply}
              onStage={changeStage}
              onSaveNote={saveNote}
              onRemove={remove}
            />
          )
        }
      />
      {pending ? (
        <View pointerEvents="box-none" className="absolute bottom-5 left-5 right-5 items-center">
          <View
            accessibilityLiveRegion="polite"
            className="w-full max-w-md flex-row items-center rounded-2xl bg-gray-900 py-1 pl-4 pr-1 shadow-lg"
          >
            <Text className="flex-1 text-sm text-white" numberOfLines={1}>
              Removed {pending.job.title}
            </Text>
            <Pressable
              onPress={undoRemoval}
              accessibilityRole="button"
              accessibilityLabel={`Undo removing ${pending.job.title}`}
              className="min-h-11 justify-center rounded-xl px-4 active:bg-white/10"
            >
              <Text className="text-sm font-bold text-purple-300">Undo</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function SegmentButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      aria-selected={selected}
      className={`min-h-12 flex-1 items-center justify-center rounded-xl px-1 py-2.5 ${selected ? 'bg-white shadow-sm' : 'bg-transparent'}`}
    >
      <Text className={`text-sm font-semibold ${selected ? 'text-brand-dark' : 'text-gray-600'}`} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const SavedJobRow = memo(function SavedJobRow({
  item,
  homeState,
  profileSkills,
  expanded,
  onToggleExpand,
  onApply,
  onStage,
  onSaveNote,
  onRemove,
}: {
  item: SavedJob;
  homeState: string | null;
  profileSkills: ReadonlySet<string>;
  expanded: boolean;
  onToggleExpand: (jobId: string) => void;
  onApply: (url: string) => void;
  onStage: (item: SavedJob, stage: ApplicationStage) => void;
  onSaveNote: (item: SavedJob, note: string) => Promise<boolean>;
  onRemove: (item: SavedJob) => void;
}) {
  // At most one inline panel (stage picker or "…" menu) is open at a time.
  const [panel, setPanel] = useState<'stages' | 'menu' | null>(null);
  const stagesOpen = panel === 'stages';
  const menuOpen = panel === 'menu';
  const [fullDescription, setFullDescription] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(item.note);
  const [showApplyPrompt, setShowApplyPrompt] = useState(false);
  const { job } = item;
  const where = job.is_remote ? 'Remote' : job.location;
  const pay = formatPay(job);
  const vsHome = homeForJob(job, homeState);
  // With a home state set, compare with home; otherwise with the US average.
  const col = homeState ? null : colForJob(job);
  const stage = stageInfo(item.stage);

  const status =
    item.stage === 'saved'
      ? `${sourceLabel(job.source) ?? 'Saved'} · saved ${timeAgo(item.created_at)} ago`
      : `${stage.label} · updated ${timeAgo(item.tracked_at ?? item.applied_at ?? item.created_at)} ago`;

  const startNote = () => {
    setNoteDraft(item.note);
    setEditingNote(true);
  };
  const submitNote = async () => {
    if (await onSaveNote(item, noteDraft)) setEditingNote(false);
  };

  return (
    // nativeID becomes the element id on web, used to scroll a card into view; the margin keeps it below the pinned tabs.
    <View nativeID={`saved-job-${job.id}`} className="rounded-3xl border border-purple-100 bg-white p-5" style={Platform.OS === 'web' ? ({ scrollMarginTop: 88 } as object) : undefined}>
      <Pressable
        onPress={() => onToggleExpand(job.id)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${job.title} at ${job.company_name}. ${expanded ? 'Hide' : 'Show'} details`}
        className="flex-row items-center"
      >
        <CompanyLogo uri={job.company_logo} name={job.company_name} size={48} />
        <View className="ml-3 flex-1">
          <Text className="text-base font-bold text-gray-900" numberOfLines={2}>
            {job.title}
          </Text>
          <Text className="text-sm text-gray-500" numberOfLines={2}>
            {job.company_name}
            {where ? ` · ${where}` : ''}
          </Text>
          <Text className="text-xs text-gray-500">{status}</Text>
        </View>
        {expanded ? <ChevronUp size={18} color="#6B7280" /> : <ChevronDown size={18} color="#6B7280" />}
      </Pressable>

      <Text className={`mt-4 text-lg ${pay.estimated ? 'font-semibold text-gray-600' : 'font-bold text-gray-900'}`}>{pay.text}</Text>
      {vsHome ? (
        <Text className="mt-0.5 text-xs text-gray-500">
          {vsHome.jobState === vsHome.homeState
            ? describeVsHome(vsHome)
            : `≈ $${Math.round(vsHome.atHomePrices / 1000)}k at ${vsHome.homeState} prices · ${describeVsHome(vsHome)}`}
          {NO_WAGE_TAX_STATES.has(vsHome.jobState) && !NO_WAGE_TAX_STATES.has(vsHome.homeState)
            ? ` · no state income tax in ${vsHome.jobState}`
            : ''}
        </Text>
      ) : col ? (
        <Text className="mt-0.5 text-xs text-gray-500">
          ≈ ${Math.round(col.adjusted / 1000)}k in US-average dollars · {col.state} {describeRpp(col.rpp)}
          {col.noWageTax ? ' · no state income tax' : ''}
        </Text>
      ) : null}
      {expanded ? (
        <View className="mt-3 border-t border-purple-50 pt-3">
          {job.required_skills.length ? (
            <View className="mb-1 flex-row flex-wrap">
              {job.required_skills.map((s) => (
                <Tag key={s} label={s} highlighted={profileSkills.has(normalizeSkill(s))} />
              ))}
            </View>
          ) : null}
          {/* Long descriptions start clipped so the card's actions stay in reach. */}
          <View style={fullDescription ? undefined : { maxHeight: DESCRIPTION_PREVIEW_HEIGHT, overflow: 'hidden' }}>
            <JobDescription text={job.description} compact />
            {!fullDescription && (job.description?.length ?? 0) > DESCRIPTION_PREVIEW_CHARS ? (
              <View
                pointerEvents="none"
                style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: DESCRIPTION_FADE_HEIGHT }}
              >
                {DESCRIPTION_FADE_BANDS.map((opacity) => (
                  <View key={opacity} style={{ flex: 1, backgroundColor: `rgba(255,255,255,${opacity})` }} />
                ))}
              </View>
            ) : null}
          </View>
          <View className="mt-2 flex-row items-center justify-between">
            {(job.description?.length ?? 0) > DESCRIPTION_PREVIEW_CHARS ? (
              <Pressable
                onPress={() => setFullDescription((f) => !f)}
                accessibilityRole="button"
                accessibilityState={{ expanded: fullDescription }}
                hitSlop={8}
                className="min-h-11 justify-center"
              >
                <Text className="text-sm font-semibold text-brand">{fullDescription ? 'Show less' : 'Read more'}</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <Pressable
              onPress={() => {
                setFullDescription(false);
                onToggleExpand(job.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Hide details for ${job.title}`}
              hitSlop={8}
              className="min-h-11 flex-row items-center justify-center"
            >
              <Text className="mr-1 text-sm font-semibold text-gray-600">Hide details</Text>
              <ChevronUp size={14} color="#4B5563" />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Private note */}
      {editingNote ? (
        <View className="mt-4">
          <TextInput
            value={noteDraft}
            onChangeText={setNoteDraft}
            placeholder="e.g. Talked to Sarah, follow up Friday"
            placeholderTextColor="#6B7280"
            multiline
            maxLength={1000}
            autoFocus
            accessibilityLabel={`Note for ${job.title}`}
            className="min-h-24 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-base text-gray-900"
            textAlignVertical="top"
          />
          <View className="mt-2 flex-row items-center justify-end gap-2">
            <Text className="mr-auto text-xs text-gray-600">Only you can see this · {noteDraft.length}/1000</Text>
            <Pressable onPress={() => setEditingNote(false)} accessibilityRole="button" className="min-h-11 justify-center rounded-xl px-4">
              <Text className="text-sm font-semibold text-gray-600">Cancel</Text>
            </Pressable>
            <Pressable onPress={submitNote} accessibilityRole="button" className="min-h-11 justify-center rounded-xl bg-brand px-4 active:bg-brand-dark">
              <Text className="text-sm font-semibold text-white">Save note</Text>
            </Pressable>
          </View>
        </View>
      ) : item.note ? (
        <Pressable
          onPress={startNote}
          accessibilityRole="button"
          accessibilityLabel={`Edit note: ${item.note}`}
          className="mt-4 flex-row rounded-2xl bg-amber-50 px-4 py-3"
        >
          <StickyNote size={16} color="#B45309" />
          <Text className="ml-2 flex-1 text-sm leading-5 text-gray-800">{item.note}</Text>
        </Pressable>
      ) : null}

      <View className="mt-4 flex-row flex-wrap items-center gap-2">
        {job.apply_url && item.stage === 'saved' ? (
          <Pressable
            onPress={() => {
              setShowApplyPrompt(true);
              onApply(job.apply_url!);
            }}
            accessibilityRole="link"
            accessibilityLabel={`Apply to ${job.title} at ${job.company_name}`}
            className="min-h-12 flex-row items-center justify-center rounded-2xl bg-brand px-5 py-3 active:bg-brand-dark"
          >
            <Text className="mr-1 text-sm font-semibold text-white">Apply</Text>
            <ExternalLink size={14} color="#fff" />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setPanel(stagesOpen ? null : 'stages')}
          accessibilityRole="button"
          accessibilityState={{ expanded: stagesOpen }}
          accessibilityLabel={`Stage: ${stage.label}. Change stage`}
          className={`min-h-12 flex-row items-center rounded-2xl px-4 py-3 ${stage.pill}`}
        >
          <Text className={`text-sm font-semibold ${stage.text}`}>{stage.label}</Text>
          <ChevronDown size={14} color="#6B7280" style={{ marginLeft: 4 }} />
        </Pressable>
        {!editingNote && !item.note ? (
          <Pressable
            onPress={startNote}
            accessibilityRole="button"
            accessibilityLabel={`Add a note for ${job.title}`}
            className="min-h-12 flex-row items-center rounded-2xl bg-gray-100 px-3 py-3"
          >
            <StickyNote size={14} color="#374151" />
            <Text className="ml-1 text-sm font-semibold text-gray-700">Note</Text>
          </Pressable>
        ) : null}
        <View className="flex-1" />
        <Pressable
          onPress={() => setPanel(menuOpen ? null : 'menu')}
          accessibilityRole="button"
          accessibilityState={{ expanded: menuOpen }}
          accessibilityLabel={`More actions for ${job.title}`}
          className="h-12 w-12 items-center justify-center rounded-2xl bg-gray-100"
        >
          <MoreHorizontal size={20} color="#6B7280" />
        </Pressable>
      </View>

      {showApplyPrompt && item.stage === 'saved' ? (
        <View accessibilityLiveRegion="polite" aria-live="polite" className="mt-3 rounded-2xl bg-brand-light px-4 py-3">
          <Text className="text-sm font-semibold text-gray-900">Did you apply?</Text>
          <View className="mt-2 flex-row flex-wrap items-center gap-2">
            <Pressable
              onPress={() => {
                setShowApplyPrompt(false);
                onStage(item, 'applied');
              }}
              accessibilityRole="button"
              className="min-h-11 justify-center rounded-xl bg-brand px-4 active:bg-brand-dark"
            >
              <Text className="text-sm font-semibold text-white">Yes, mark Applied</Text>
            </Pressable>
            <Pressable
              onPress={() => setShowApplyPrompt(false)}
              accessibilityRole="button"
              className="min-h-11 justify-center rounded-xl px-4"
            >
              <Text className="text-sm font-semibold text-brand-dark">Not yet</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {stagesOpen ? (
        <View className="mt-3 flex-row flex-wrap" accessibilityRole="radiogroup" accessibilityLabel="Stage">
          {STAGES.map((s) => {
            const selected = s.value === item.stage;
            return (
              <Pressable
                key={s.value}
                onPress={() => {
                  setPanel(null);
                  if (!selected) setShowApplyPrompt(false);
                  onStage(item, s.value);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                aria-checked={selected}
                className={`mb-2 mr-2 min-h-11 justify-center rounded-full px-4 py-2 ${selected ? 'bg-brand' : s.pill}`}
              >
                <Text className={`text-sm font-semibold ${selected ? 'text-white' : s.text}`}>{s.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {menuOpen ? (
        <View className="mt-3 gap-2">
          {job.apply_url && item.stage !== 'saved' ? (
            <Pressable
              onPress={() => {
                setPanel(null);
                onApply(job.apply_url!);
              }}
              accessibilityRole="link"
              className="min-h-12 flex-row items-center rounded-xl bg-gray-50 px-4 py-3"
            >
              <ExternalLink size={16} color="#374151" />
              <Text className="ml-2 text-sm font-semibold text-gray-700">Open original listing</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              setPanel(null);
              onRemove(item);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${job.title} from saved jobs`}
            className="min-h-12 flex-row items-center rounded-xl bg-red-50 px-4 py-3"
          >
            <Trash2 size={16} color="#B91C1C" />
            <Text className="ml-2 text-sm font-semibold text-red-700">Remove from saved</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});
