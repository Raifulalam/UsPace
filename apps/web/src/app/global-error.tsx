'use client';
import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('Unhandled application error:', error); }, [error]);

  return (
    <html lang="en">
      <body>
        <main style={{ display: 'grid', minHeight: '100vh', placeItems: 'center', padding: '24px', background: '#f0f2f5', color: '#1c1e21', fontFamily: 'system-ui, sans-serif' }}>
          <section style={{ width: '100%', maxWidth: '420px', padding: '32px', borderRadius: '24px', background: '#fff', textAlign: 'center', boxShadow: '0 2px 12px rgba(0,0,0,.1)' }} role="alert">
            <h1 style={{ margin: 0, fontSize: '22px' }}>Our Space couldn’t load</h1>
            <p style={{ color: '#65676b', lineHeight: 1.6 }}>An unexpected error occurred. Please try again.</p>
            <button onClick={reset} style={{ border: 0, borderRadius: '10px', padding: '12px 20px', background: '#0866ff', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Try again</button>
          </section>
        </main>
      </body>
    </html>
  );
}
