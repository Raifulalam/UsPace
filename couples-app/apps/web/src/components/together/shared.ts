import { useState } from 'react';
import { localTodayMs } from '@couples/space-core';
import type { E2EE } from '@/lib/e2ee';
import type { Couple, User } from '@/lib/types';
import { friendly } from '@/lib/mediaClient';

export type Ctx = { user: User; couple: Couple; e2ee: E2EE; keyTick: number; keyVersion: number; partnerName: string; visible: boolean };
export const G = '/games';
/** The person's own calendar day (YYYY-MM-DD). The server accepts yesterday/today/tomorrow in UTC, which covers every time zone. */
export const localDay = () => new Date(localTodayMs()).toISOString().slice(0, 10);
export const fmtDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Runs an action showing busy / error in one place. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => { setErr(null); setBusy(true); try { await fn(); } catch (e) { setErr(friendly(e)); } finally { setBusy(false); } };
  return { busy, err, setErr, run };
}
