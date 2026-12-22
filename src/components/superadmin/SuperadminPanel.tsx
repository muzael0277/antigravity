'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, History, LogOut, ShieldCheck, Wallet } from 'lucide-react';
import Tabs from '@/components/ui/Tabs';
import Button from '@/components/ui/Button';
import ThemeToggle from '@/components/ui/ThemeToggle';
import PlatformManager from '@/components/PlatformManager';
import CentersTab from './CentersTab';
import LogsTab from './LogsTab';

type Tab = 'centers' | 'payments' | 'logs';

/** Alohida superadmin paneli: markazlar, tarif to'lovlari, amallar tarixi */
export default function SuperadminPanel({ name, phone }: { name: string; phone: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('centers');
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    await fetch('/api/superadmin/logout', { method: 'POST' }).catch(() => null);
    router.replace('/superadmin/login');
  }

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-20 border-b border-border-subtle bg-surface/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-primary-ink" aria-hidden />
          <div className="min-w-0">
            <h1 className="text-base font-bold text-fg">EXXO CRM Superadmin</h1>
            <p className="text-xs text-muted truncate">
              {name} · {phone}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button size="sm" variant="secondary" icon={<LogOut className="w-4 h-4" />} loading={leaving} onClick={logout}>
              Chiqish
            </Button>
          </div>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-4 py-6 space-y-5">
        <Tabs<Tab>
          label="Superadmin bo'limlari"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'centers', label: 'Markazlar', icon: <Building2 className="w-4 h-4" /> },
            { value: 'payments', label: "Tarif to'lovlari", icon: <Wallet className="w-4 h-4" /> },
            { value: 'logs', label: 'Tarix', icon: <History className="w-4 h-4" /> },
          ]}
        />
        {tab === 'centers' && <CentersTab />}
        {tab === 'payments' && <PlatformManager />}
        {tab === 'logs' && <LogsTab />}
      </main>
    </div>
  );
}
