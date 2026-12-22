'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send, ShieldCheck } from 'lucide-react';
import { TelegramFlow } from '@/components/SocialButtons';

/** Superadmin kirishi: faqat Telegram (platforma boti) orqali tasdiqlangan PLATFORM_ADMINS raqami */
export default function SuperadminLogin() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-surface border border-border rounded-2xl shadow-card p-6 space-y-5 text-center">
        <ShieldCheck className="w-10 h-10 mx-auto text-primary-ink" aria-hidden />
        <div>
          <h1 className="text-lg font-bold text-fg">EXXO CRM Superadmin</h1>
          <p className="text-sm text-muted mt-1">Faqat platforma egasi uchun. Telegram orqali raqamingizni tasdiqlang.</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-info hover:bg-info-hover text-white font-semibold transition cursor-pointer"
        >
          <Send className="w-4 h-4" /> Telegram orqali kirish
        </button>
      </div>
      <TelegramFlow
        open={open}
        purpose="superadmin"
        onClose={() => setOpen(false)}
        onDone={(redirect) => {
          setOpen(false);
          router.replace(redirect || '/superadmin');
          router.refresh();
        }}
      />
    </div>
  );
}
