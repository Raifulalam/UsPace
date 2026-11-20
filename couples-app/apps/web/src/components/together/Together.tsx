'use client';
import type { E2EE } from '@/lib/e2ee';
import type { Couple, User } from '@/lib/types';
import DailyQuestion from './DailyQuestion';
import LoveNotes from './LoveNotes';
import Milestones from './Milestones';
import Quizzes from './Quizzes';
import type { Ctx } from './shared';

export type TogetherTab = 'daily' | 'quizzes' | 'notes' | 'milestones';
const TABS: { id: TogetherTab; label: string }[] = [{ id: 'daily', label: 'Daily question' }, { id: 'quizzes', label: 'Quizzes' }, { id: 'notes', label: 'Love notes' }, { id: 'milestones', label: 'Milestones' }];

type Props = { user: User; couple: Couple; e2ee: E2EE; keyTick: number; keyVersion: number; visible: boolean; tab: TogetherTab; onTab: (t: TogetherTab) => void };

/** Everything for two: a question a day, quizzes, love notes (optionally scheduled), and milestones. */
export default function Together({ user, couple, e2ee, keyTick, keyVersion, visible, tab, onTab }: Props) {
  const partner = couple.members.find((m) => m.id !== user.id);
  const ctx: Ctx = { user, couple, e2ee, keyTick, keyVersion, visible, partnerName: partner?.displayName ?? partner?.username ?? 'your partner' };
  return (
    <section className="mx-auto max-w-2xl px-3 pb-10" aria-label="Together">
      <div className="mb-3 flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Together sections">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={`btn-ghost whitespace-nowrap px-3 py-1.5 text-sm ${tab === t.id ? 'border-accent2 bg-accent2/20' : ''}`} onClick={() => onTab(t.id)}>{t.label}</button>)}
      </div>
      {tab === 'daily' && <DailyQuestion ctx={{ ...ctx, visible: visible && tab === 'daily' }} />}
      {tab === 'quizzes' && <Quizzes ctx={{ ...ctx, visible: visible && tab === 'quizzes' }} />}
      {tab === 'notes' && <LoveNotes ctx={{ ...ctx, visible: visible && tab === 'notes' }} />}
      {tab === 'milestones' && <Milestones ctx={{ ...ctx, visible: visible && tab === 'milestones' }} />}
    </section>
  );
}
