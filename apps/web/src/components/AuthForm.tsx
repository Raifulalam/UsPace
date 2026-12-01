'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '@/lib/session';
import { ApiError } from '@/lib/api';
import BrandMark from './BrandMark';

function explain(e: unknown): string {
  if (e instanceof ApiError && e.code === 'ACCOUNT_SUSPENDED') return 'This account is suspended or scheduled for deletion. If you deleted it by mistake you can restore it within 14 days.';
  if (!(e instanceof ApiError)) {
    const apiOrigin = typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:4000` : 'the API';
    return `Could not connect to ${apiOrigin}. Check that the API is running on port 4000 and that this page uses the same host name.`;
  }
  if (Array.isArray(e.details) && e.details.length) return e.details.map((d: { path: string; message: string }) => `${d.path}: ${d.message}`).join(' · ');
  return e.message;
}

export default function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, status, authError, retrySession } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ identifier: '', username: '', email: '', password: '', birthDate: '', displayName: '', termsAccepted: false, privacyAccepted: false });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => { if (status === 'authed') router.replace('/space'); }, [status, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (mode === 'login') await login(f.identifier, f.password);
      else if (!f.termsAccepted || !f.privacyAccepted) {
        setErr('You must accept the Terms of Service and Privacy Policy.');
      } else await register({ username: f.username, email: f.email, password: f.password, birthDate: f.birthDate, ...(f.displayName.trim() ? { displayName: f.displayName.trim() } : {}), termsAccepted: true, privacyAccepted: true });
    } catch (x) {
      setErr(explain(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page flex min-h-screen items-center justify-center bg-[#1b203e] bg-cover bg-center bg-no-repeat px-4 py-8 sm:px-6">
      <section className="w-full max-w-[440px] rounded-[28px] border border-[#e8e7e2] bg-white px-6 py-8 shadow-[0_12px_40px_rgba(27,39,51,0.08)] sm:px-10 sm:py-10">
        <header className="mb-8 text-center">
          <BrandMark size={52} className="mx-auto mb-4 rounded-[14px]" />
          <p className="mb-2 text-sm font-semibold tracking-wide text-[#0866ff]">OUR SPACE</p>
          <h1 id="auth-title" className="text-2xl font-semibold tracking-tight text-[#1c1e21]">
            {mode === 'login' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className="mt-2 text-sm leading-6 text-[#65676b]">
            {mode === 'login' ? 'Sign in to continue to your space.' : 'Join the community and create your own space.'}
          </p>
        </header>

        <form onSubmit={submit} className="grid gap-5" aria-labelledby="auth-title">
          {authError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            {authError} <button type="button" className="ml-1 font-semibold underline" onClick={() => void retrySession()}>Retry</button>
          </p>}
          {mode === 'login' ? (
            <div>
              <label className="label text-[#44474b]" htmlFor="identifier">Email or username</label>
              <input id="identifier" className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete="username" placeholder="Email or username" required value={f.identifier} onChange={set('identifier')} />
            </div>
          ) : (
            <>
              <div>
                <label className="label text-[#44474b]" htmlFor="username">Username</label>
                <input id="username" className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete="username" placeholder="Choose a username" required pattern="[A-Za-z0-9_.]{3,24}" title="3-24 letters, numbers, _ or ." value={f.username} onChange={set('username')} />
              </div>
              <div>
                <label className="label text-[#44474b]" htmlFor="displayName">Display name <span className="font-normal text-[#8a8d91]">(optional)</span></label>
                <input id="displayName" className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete="name" placeholder="How should we address you?" maxLength={50} value={f.displayName} onChange={set('displayName')} />
              </div>
              <div>
                <label className="label text-[#44474b]" htmlFor="email">Email address</label>
                <input id="email" type="email" className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete="email" placeholder="you@example.com" required value={f.email} onChange={set('email')} />
              </div>
              <div>
                <label className="label text-[#44474b]" htmlFor="birthDate">Date of birth <span className="font-normal text-[#8a8d91]">(13+)</span></label>
                <input id="birthDate" type="date" className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete="bday" required value={f.birthDate} onChange={set('birthDate')} />
                <p className="mt-1.5 text-xs text-[#7b7f84]">Higher minimum ages may apply in your location.</p>
              </div>
            </>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between gap-3">
              <label className="label mb-0 text-[#44474b]" htmlFor="password">Password</label>
              {mode === 'login' && <Link className="text-xs font-medium text-[#0866ff] hover:underline" href="/forgot">Forgot password?</Link>}
            </div>
            <div className="relative">
              <input id="password" type={showPassword ? 'text' : 'password'} className="input rounded-xl border-[#e1e5eb] bg-[#f1f5fb] py-3 pr-12 focus:border-[#0866ff] focus:ring-2 focus:ring-[#0866ff]/15" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder={mode === 'register' ? 'At least 10 characters' : 'Enter your password'} required minLength={mode === 'register' ? 10 : 1} value={f.password} onChange={set('password')} />
              <button type="button" className="absolute inset-y-0 right-0 grid w-11 place-items-center text-[#73777c] hover:text-[#1c1e21]" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}>
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
            {mode === 'register' && <p className="mt-1.5 text-xs text-[#7b7f84]">Use at least 10 characters.</p>}
          </div>

          {mode === 'register' && <div className="grid gap-3 rounded-xl bg-[#f8f9fb] p-3 text-sm text-[#55595e]">
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-1 accent-[#0866ff]" checked={f.termsAccepted} onChange={(e) => setF((p) => ({ ...p, termsAccepted: e.target.checked }))} required />
              <span>I agree to the <Link className="font-medium text-[#0866ff] hover:underline" href="/terms" target="_blank">Terms of Service</Link>.</span>
            </label>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-1 accent-[#0866ff]" checked={f.privacyAccepted} onChange={(e) => setF((p) => ({ ...p, privacyAccepted: e.target.checked }))} required />
              <span>I have read the <Link className="font-medium text-[#0866ff] hover:underline" href="/privacy" target="_blank">Privacy Policy</Link>.</span>
            </label>
          </div>}

          {err && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{err}</p>}
          <button className="mt-1 flex min-h-12 w-full items-center justify-center rounded-xl bg-[#0866ff] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#075ce5] focus-visible:outline-[#0866ff] disabled:cursor-not-allowed disabled:opacity-60" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>

        <div className="mt-7 border-t border-[#eceef1] pt-6 text-center text-sm text-[#65676b]">
          {mode === 'login' ? <>New to Our Space? <Link className="font-semibold text-[#0866ff] hover:underline" href="/register">Create an account</Link></> : <>Already have an account? <Link className="font-semibold text-[#0866ff] hover:underline" href="/login">Log in</Link></>}
          {mode === 'login' && <p className="mt-3"><Link className="text-xs text-[#7b7f84] hover:text-[#0866ff] hover:underline" href="/restore">Restore a deleted account</Link></p>}
        </div>
        <p className="mt-6 text-center text-xs text-[#8a8d91]">
          <Link className="hover:text-[#0866ff] hover:underline" href="/terms">Terms</Link>
          <span className="mx-2" aria-hidden>·</span>
          <Link className="hover:text-[#0866ff] hover:underline" href="/privacy">Privacy</Link>
        </p>
      </section>
    </main>
  );
}
