'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/session';

export default function Home() {
  const { status, authError, retrySession } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === 'authed') router.replace('/space');
    if (status === 'anon') router.replace('/login');
  }, [status, router]);
  if (status === 'error') return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="card w-full max-w-md text-center" role="alert">
        <h1 className="text-xl font-semibold">Could not restore your session</h1>
        <p className="mt-2 text-sm text-muted">{authError ?? 'Check your connection and try again.'}</p>
        <button className="btn-primary mt-5" onClick={() => void retrySession()}>Retry</button>
      </section>
    </main>
  );
  return <main className="grid min-h-screen place-items-center text-muted">Loading…</main>;
}
