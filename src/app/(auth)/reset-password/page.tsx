'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
} from 'lucide-react';
import { uz } from '@/i18n/uz';
import { fetchJson } from '@/lib/fetch-json';
import ThemeToggle from '@/components/ui/ThemeToggle';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [checking, setChecking] = useState(Boolean(token));
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState(
    token ? '' : "Tiklash tokeni topilmadi. Iltimos, havolani to'liq oching."
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    let ignore = false;
    fetchJson<{ valid?: boolean; error?: string }>(
      `/api/auth/reset-password?token=${encodeURIComponent(token)}`
    ).then(({ ok, data }) => {
      if (ignore) return;
      if (ok && data.valid) {
        setTokenValid(true);
      } else {
        setTokenValid(false);
        setTokenError(
          data.error ||
            "Tiklash havolasi yaroqsiz yoki muddati tugagan. Qaytadan so'rov yuboring."
        );
      }
      setChecking(false);
    });
    return () => {
      ignore = true;
    };
  }, [token]);

  const hasMinLen = password.length >= 8;
  const hasNoSpaces = password.length > 0 && !/\s/.test(password);
  const hasUpperAndLower = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const allRulesMet = hasMinLen && hasNoSpaces && hasUpperAndLower;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!allRulesMet) {
      setError(
        "Parol kamida 8 ta belgi, bo'sh joysiz hamda katta va kichik harflardan iborat bo'lishi kerak"
      );
      return;
    }

    if (password !== confirmPassword) {
      setError('Parollar bir-biriga mos kelmadi');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Parolni yangilashda xatolik yuz berdi');
        setLoading(false);
        return;
      }

      router.push('/login?reset=1');
      router.refresh();
    } catch {
      setError('Server bilan aloqa uzildi. Internetni tekshiring.');
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div className="py-10 flex flex-col items-center justify-center gap-3 text-muted text-sm">
        <Loader2 className="w-6 h-6 animate-spin text-primary-ink" />
        <span>Tiklash havolasi tekshirilmoqda...</span>
      </div>
    );
  }

  if (!tokenValid) {
    return (
      <div className="space-y-5">
        <div className="p-4 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-warning-ink shrink-0 mt-0.5" />
          <p className="leading-relaxed">{tokenError}</p>
        </div>

        <Link
          href="/forgot-password"
          className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition"
        >
          Yangi havola so&apos;rash
        </Link>

        <div className="text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-2 hover:text-primary-ink transition"
          >
            <ArrowLeft className="w-4 h-4" />
            {uz.auth.backToLogin}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {error && (
        <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="rp-new"
            className="block text-sm font-medium text-fg-2 mb-1.5"
          >
            {uz.auth.newPasswordLabel}
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="rp-new"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Kamida 8 ta belgi"
              className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Parolni yashirish' : "Parolni ko'rsatish"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-fg-2 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          <ul className="mt-2.5 space-y-1 text-xs">
            <RuleItem ok={hasMinLen} label="Kamida 8 ta belgi" />
            <RuleItem ok={hasNoSpaces} label="Bo'sh joysiz (probelsiz)" />
            <RuleItem
              ok={hasUpperAndLower}
              label="Katta va kichik harflar (A–Z, a–z)"
            />
          </ul>
        </div>

        <div>
          <label
            htmlFor="rp-confirm"
            className="block text-sm font-medium text-fg-2 mb-1.5"
          >
            {uz.auth.confirmPasswordLabel}
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="rp-confirm"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Parolni qayta kiriting"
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
          {uz.auth.saveNewPasswordBtn}
        </button>
      </form>
    </>
  );
}

function RuleItem({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li
      className={`flex items-center gap-1.5 ${
        ok ? 'text-success-ink font-medium' : 'text-muted'
      }`}
    >
      <Check className={`w-3.5 h-3.5 ${ok ? 'opacity-100' : 'opacity-40'}`} />
      <span>{label}</span>
    </li>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-surface-2 via-primary-soft/40 to-primary-soft/60 flex items-center justify-center p-4">
      <ThemeToggle className="fixed top-4 right-4 z-10" />
      <div className="w-full max-w-md bg-surface rounded-2xl shadow-xl shadow-black/5 border border-border-subtle p-7 sm:p-8 animate-fade-in-up">
        <div className="flex flex-col items-center text-center mb-6">
          <Link href="/" aria-label="EXXO CRM bosh sahifasi" className="flex items-center gap-2 mb-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-primary/20">
              <GraduationCap className="w-6 h-6" />
            </div>
          </Link>
          <h1 className="text-2xl font-bold text-fg">{uz.auth.resetTitle}</h1>
          <p className="text-sm text-muted mt-1">{uz.auth.resetSubtitle}</p>
        </div>

        <Suspense
          fallback={
            <div className="py-10 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary-ink" />
            </div>
          }
        >
          <ResetPasswordForm />
        </Suspense>
      </div>
    </div>
  );
}
