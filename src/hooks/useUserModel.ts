import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';
import type { ModelParams } from '@/lib/swipeFit';

// The swipe-fit service on Modal (ml/serve.py). Unset = per-user ranking off.
const SWIPE_FIT_URL = process.env.EXPO_PUBLIC_SWIPE_FIT_URL?.replace(/\/+$/, '');
// Models change once a day (4 a.m. ET), so a cached copy is good for hours and
// a deck load never waits on Modal.
const CACHE_HOURS = 6;
const TIMEOUT_MS = 10_000; // first load only: Modal can take a few seconds to wake

export type Side = 'seeker' | 'recruiter';

/** GET /user-model: this person's model from the nightly run, or why they use gte-small. */
export interface UserModel {
  active: 'logistic' | 'gte_small';
  reason: string;
  n_swipes?: number;
  n_right?: number;
  n_test?: number;
  auc_logistic?: number | null;
  auc_gte_small?: number | null;
  built_at: string | null;
  params?: ModelParams;
}

export type UserModelState =
  | { state: 'off' }
  | { state: 'loading' }
  | { state: 'ready'; model: UserModel }
  | { state: 'error'; message: string };

const CACHE_PREFIX = 'jobswipe.userModel.';
const cacheKey = (side: Side, userId: string) => `${CACHE_PREFIX}${side}.${userId}`;

/** Remove every cached ranking model from this device (sign-out, account deletion). */
export async function clearCachedUserModels(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // Storage unavailable: nothing was cached there either.
  }
}

/**
 * Most recent 10:00 UTC. Training runs at 4 a.m. New York time (08:00 or 09:00
 * UTC depending on daylight saving) and takes about a minute, so anything
 * fetched before this moment may predate this morning's models.
 */
function lastRetrainBoundary(now = new Date()): number {
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10);
  return b <= now.getTime() ? b : b - 24 * 3600_000;
}

const isFresh = (fetchedAt: number) =>
  Date.now() - fetchedAt < CACHE_HOURS * 3600_000 && fetchedAt >= lastRetrainBoundary();

async function readCache(key: string): Promise<{ model: UserModel; fetchedAt: number } | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function fetchUserModel(side: Side): Promise<UserModel> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('not signed in');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${SWIPE_FIT_URL}/user-model?side=${side}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.detail ?? `the model service returned ${res.status}`);
    }
    return (await res.json()) as UserModel;
  } catch (e) {
    throw (e as Error).name === 'AbortError' ? new Error('the model service took too long') : e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The signed-in person's per-user swipe model. Uses the cached copy when it's
 * fresh; otherwise fetches it (the deck waits, up to 10 s, only when there's no
 * cache at all). A refreshed model replaces the cached one only if the nightly
 * run produced a new one, so an open deck isn't reshuffled for nothing.
 */
export function useUserModel(side: Side, userId: string | undefined): UserModelState {
  const [state, setState] = useState<UserModelState>(
    SWIPE_FIT_URL ? { state: 'loading' } : { state: 'off' },
  );

  useEffect(() => {
    if (!SWIPE_FIT_URL || !userId) return;
    let cancelled = false;
    const key = cacheKey(side, userId);

    (async () => {
      const cached = await readCache(key);
      if (cached && !cancelled) setState({ state: 'ready', model: cached.model });
      if (cached && isFresh(cached.fetchedAt)) return;

      try {
        const model = await fetchUserModel(side);
        if (cancelled) return;
        try {
          await AsyncStorage.setItem(key, JSON.stringify({ model, fetchedAt: Date.now() }));
        } catch {
          // Storage can be unavailable (private window); the model still works this session.
        }
        if (!cached || cached.model.built_at !== model.built_at) {
          setState({ state: 'ready', model });
        }
      } catch (e) {
        // A stale cached model beats no model; only report an error without one.
        if (!cancelled && !cached) setState({ state: 'error', message: (e as Error).message });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [side, userId]);

  return state;
}

/** The fitted numbers to rank with, or null when gte-small order should be used. */
export function activeParams(s: UserModelState): ModelParams | null {
  return s.state === 'ready' && s.model.active === 'logistic' && s.model.params ? s.model.params : null;
}
