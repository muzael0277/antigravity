'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Loader2, MapPin, Phone, Sparkles } from 'lucide-react';
import { uz } from '@/i18n/uz';
import ThemeToggle from '@/components/ui/ThemeToggle';

export default function CreateCenterPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/centers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, address }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Markaz yaratishda xatolik yuz berdi');
        setLoading(false);
        return;
      }

      router.push('/dashboard');
      router.refresh();
    } catch {
      setError("Server bilan aloqa uzildi. Qaytadan urinib ko'ring.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-surface-2 via-primary-soft/40 to-primary-soft/60 flex items-center justify-center p-4">
      <ThemeToggle className="fixed top-4 right-4 z-10" />
      <div className="w-full max-w-lg bg-surface rounded-2xl shadow-xl shadow-black/5 border border-border-subtle p-7 sm:p-9 animate-fade-in-up">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-primary/20 mb-4">
            <Building2 className="w-6 h-6" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-soft text-primary-ink text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            Oxirgi qadam
          </div>
          <h1 className="text-2xl font-bold text-fg">{uz.onboarding.title}</h1>
          <p className="text-sm text-muted mt-1">{uz.onboarding.subtitle}</p>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="center-1" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.onboarding.centerNameLabel}
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="center-1"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={uz.onboarding.centerNamePlaceholder}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="center-2" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.onboarding.phoneLabel}
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="center-2"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+998901234567"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <div>
            <label htmlFor="center-3" className="block text-sm font-medium text-fg-2 mb-1.5">
              {uz.onboarding.addressLabel}
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input id="center-3"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Toshkent sh., Chilonzor tumani"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none text-sm transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 text-white font-semibold text-sm shadow-md shadow-primary/20 flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {uz.onboarding.createBtn}
          </button>
        </form>
      </div>
    </div>
  );
}
