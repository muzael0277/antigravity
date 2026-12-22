'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, GraduationCap, Loader2, Mail } from 'lucide-react';
import { uz } from '@/i18n/uz';
import ThemeToggle from '@/components/ui/ThemeToggle';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sentMessage, setSentMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "So'rov yuborishda xatolik yuz berdi");
        setLoading(false);
        return;
      }

      setSentMessage(
        data.message ||
          "Agar kiritilgan email tizimda mavjud bo'lsa, parolni tiklash havolasi yuborildi."
      );
    } catch {
      setError('Server bilan aloqa uzildi. Internetni tekshiring.');
    } finally {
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
          <h1 className="text-2xl font-bold text-fg">{uz.auth.forgotTitle}</h1>
          <p className="text-sm text-muted mt-1">{uz.auth.forgotSubtitle}</p>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </div>
        )}

        {sentMessage ? (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-success-soft border border-success-line text-success-ink text-sm flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-success-ink shrink-0 mt-0.5" />
              <p className="leading-relaxed">{sentMessage}</p>
            </div>

            <Link
              href="/login"
              className="w-full py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              {uz.auth.backToLogin}
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="fp-email"
                className="block text-sm font-medium text-fg-2 mb-1.5"
              >
                Email manzil
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="fp-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@markaz.uz"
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
              {uz.auth.sendResetLinkBtn}
            </button>

            <div className="pt-2 text-center">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-2 hover:text-primary-ink transition"
              >
                <ArrowLeft className="w-4 h-4" />
                {uz.auth.backToLogin}
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
