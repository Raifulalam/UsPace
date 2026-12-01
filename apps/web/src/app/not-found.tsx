import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="card w-full max-w-md text-center">
        <p className="text-sm font-semibold text-accent2">404</p>
        <h1 className="mt-1 text-xl font-semibold">We couldn’t find that page</h1>
        <p className="mt-2 text-sm text-muted">The link may be incorrect, or the page may have moved.</p>
        <Link className="btn-primary mt-5" href="/">Go to Our Space</Link>
      </section>
    </main>
  );
}
