'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, Loader2, Lock, Mail, Phone, User } from 'lucide-react';
import { uz } from '@/i18n/uz';
import SocialButtons, { SocialErrorBanner } from '@/components/SocialButtons';
import ThemeToggle from '@/components/ui/ThemeToggle';

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone: phone || null,
          email: email || null,
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Ro'yxatdan o'tishda xatolik yuz berdi");
        setLoading(false);
        return;
      }

      router.push('/onboarding/create-center');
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
        <div className="flex flex-col items-center text-center mb-6">
          <Link href="/" aria-label="EXXO CRM bosh sahifasi" className="flex items-center gap-2 mb-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-primary/20">
              <GraduationCap className="w-6 h-6" />
            </div>
          </Link>
          <h1 className="text-2xl font-bold text-fg">{uz.auth.registerTitle}</h1>
          <p className="text-sm text-muted mt-1">{uz.auth.registerSubtitle}</p>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </div>
        )}

        <Suspense fallback={null}>
          <SocialErrorBanner />
        </Suspense>

        <SocialButtons mode="register" />

        <div className="my-5 flex items-center gap-3">
          <div className="h-px bg-surface-4 flex-1" />
          <span className="text-xs text-muted">yoki telefon raqam bilan</span>
          <div className="h-px bg-surface-4 flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reg-1" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.auth.fullNameLabel}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="reg-1"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={uz.auth.fullNamePlaceholder}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-2" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.auth.phoneLabel}
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="reg-2"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+998901234567"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-3" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.auth.emailLabel}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="reg-3"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@markaz.uz"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-4" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.auth.passwordLabel}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="reg-4"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kamida 6 ta belgi"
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
            {uz.auth.registerBtn}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-muted">
          {uz.auth.hasAccount}{' '}
          <Link href="/login" className="text-primary-ink font-semibold hover:underline">
            {uz.auth.loginBtn}
          </Link>
        </p>
      </div>
    </div>
  );
}
