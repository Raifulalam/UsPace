'use client';
import { useEffect } from 'react';
import Link from 'next/link';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('Unhandled page error:', error); }, [error]);

  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="card w-full max-w-md text-center" role="alert">
        <h1 className="text-xl font-semibold">This page didn’t load</h1>
        <p className="mt-2 text-sm text-muted">Something went wrong. Try again, or return to the home page.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button className="btn-primary" onClick={reset}>Try again</button>
          <Link className="btn-ghost" href="/">Go home</Link>
        </div>
      </section>
    </main>
  );
}
