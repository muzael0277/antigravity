'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, GraduationCap, Loader2, Lock, User } from 'lucide-react';
import { uz } from '@/i18n/uz';
import SocialButtons, { SocialErrorBanner } from '@/components/SocialButtons';
import ThemeToggle from '@/components/ui/ThemeToggle';

function LoginStatusBanner() {
  const sp = useSearchParams();
  if (sp.get('reset') === '1') {
    return (
      <div className="mb-4 p-3 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0 text-success-ink" />
        <span>Parolingiz muvaffaqiyatli yangilandi. Yangi parol bilan tizimga kiring.</span>
      </div>
    );
  }
  if (sp.get('expired') === '1') {
    return (
      <div className="mb-4 p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
        Sessiya muddati tugagan yoki parol yangilangan. Iltimos, qaytadan kiring.
      </div>
    );
  }
  return null;
}

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Kirishda xatolik yuz berdi");
        setLoading(false);
        return;
      }

      if (data.user.centerId) {
        router.push('/dashboard');
      } else {
        router.push('/onboarding/create-center');
      }
      router.refresh();
    } catch {
      setError("Server bilan aloqa uzildi. Internetni tekshiring.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-surface-2 via-primary-soft/40 to-primary-soft/60 flex items-center justify-center p-4">
      <ThemeToggle className="fixed top-4 right-4 z-10" />
      <div className="w-full max-w-md bg-surface rounded-2xl shadow-xl shadow-black/5 border border-border-subtle p-7 sm:p-8 animate-fade-in-up">
        <div className="flex flex-col items-center text-center mb-7">
          <Link href="/" aria-label="EXXO CRM bosh sahifasi" className="flex items-center gap-2 mb-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-primary/20">
              <GraduationCap className="w-6 h-6" />
            </div>
          </Link>
          <h1 className="text-2xl font-bold text-fg">{uz.auth.loginTitle}</h1>
          <p className="text-sm text-muted mt-1">{uz.auth.loginSubtitle}</p>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </div>
        )}

        <Suspense fallback={null}>
          <LoginStatusBanner />
          <SocialErrorBanner />
        </Suspense>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-1" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.auth.identifierLabel}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="login-1"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={uz.auth.identifierPlaceholder}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-2" className="block text-sm font-medium text-fg-2">
                {uz.auth.passwordLabel}
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-primary-ink hover:text-primary-ink hover:underline"
              >
                {uz.auth.forgotPasswordLink}
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="login-2"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white font-semibold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {uz.auth.loginBtn}
          </button>
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px bg-surface-4 flex-1" />
          <span className="text-xs text-muted">{uz.auth.orContinueWith}</span>
          <div className="h-px bg-surface-4 flex-1" />
        </div>

        <SocialButtons />

        <p className="mt-6 text-center text-sm text-muted">
          {uz.auth.noAccount}{' '}
          <Link href="/register" className="text-primary-ink font-semibold hover:underline">
            {uz.auth.registerBtn}
          </Link>
        </p>
      </div>
    </div>
  );
}
