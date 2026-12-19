'use client';

/**
 * O'quvchi profilidagi amallar paneli: asosiy tugmalar (to'lov, guruhga qo'shish) va "Boshqa amallar" menyusi
 * (ko'chirish, muzlatish, chegirma, shartnoma, kirish kartasi, arxivlash va tiklash). Tugmalar foydalanuvchining
 * huquqiga qarab ko'rinadi; server har bir amalda huquqni qayta tekshiradi.
 */
import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Building2,
  FileSignature,
  IdCard,
  MoreHorizontal,
  Percent,
  Play,
  Plus,
  Snowflake,
  UserCog,
  Wallet,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import type { BillingCommand } from '@/components/StudentProfile';
import type { Profile } from './types';
import type { GroupDialogKind } from './GroupDialogs';
import type { StudentStatusValue } from '@/lib/student-profile';

export type StatusRequest = { presetTo?: StudentStatusValue };

interface MenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
}

export default function StudentActions({
  profile,
  canManageBilling,
  onBilling,
  onGroup,
  onStatus,
  onBranch,
  onContract,
  onLoginCard,
}: {
  profile: Profile;
  canManageBilling: boolean;
  onBilling: (type: BillingCommand['type']) => void;
  onGroup: (k: GroupDialogKind) => void;
  onStatus: (r: StatusRequest) => void;
  onBranch: () => void;
  onContract: () => void;
  onLoginCard: () => void;
}) {
  const { perms, student: s, groups } = profile;
  const archived = s.status === 'ARCHIVED';
  const payOk = canManageBilling && perms.financeCreate && !archived;
  const billingEdit = canManageBilling && perms.financeEdit;
  const hasGroups = groups.length > 0;

  const items: MenuItem[] = [];
  if (perms.groupsEdit && hasGroups && !archived) {
    items.push({
      key: 'transfer',
      label: "Boshqa guruhga ko'chirish",
      icon: <ArrowRightLeft className="w-4 h-4" />,
      onSelect: () => onGroup({ type: 'transfer' }),
    });
  }
  if (perms.edit && !archived) {
    items.push({ key: 'branch', label: "Boshqa filialga ko'chirish", icon: <Building2 className="w-4 h-4" />, onSelect: onBranch });
  }
  if (billingEdit && hasGroups) {
    items.push({ key: 'freeze', label: 'A’zolikni muzlatish', icon: <Snowflake className="w-4 h-4" />, onSelect: () => onBilling('freeze') });
    items.push({ key: 'resume', label: 'A’zolikni davom ettirish', icon: <Play className="w-4 h-4" />, onSelect: () => onBilling('resume') });
    items.push({ key: 'discount', label: 'Chegirma belgilash', icon: <Percent className="w-4 h-4" />, onSelect: () => onBilling('price') });
  }
  if (perms.edit) {
    items.push({ key: 'contract', label: 'Shartnoma yaratish', icon: <FileSignature className="w-4 h-4" />, onSelect: onContract });
    items.push({ key: 'card', label: 'Kirish kartasini chop etish', icon: <IdCard className="w-4 h-4" />, onSelect: onLoginCard });
    if (!archived) {
      items.push({ key: 'status', label: "O'quv holatini o'zgartirish", icon: <UserCog className="w-4 h-4" />, onSelect: () => onStatus({}) });
    }
  }
  if (perms.archive) {
    items.push(
      archived
        ? { key: 'restore', label: 'Arxivdan tiklash', icon: <ArchiveRestore className="w-4 h-4" />, onSelect: () => onStatus({ presetTo: 'ACTIVE' }) }
        : { key: 'archive', label: 'Arxivlash', icon: <Archive className="w-4 h-4" />, danger: true, onSelect: () => onStatus({ presetTo: 'ARCHIVED' }) }
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {payOk && (
        <Button icon={<Wallet className="w-4 h-4" />} onClick={() => onBilling('pay')}>
          To&apos;lov qabul qilish
        </Button>
      )}
      {perms.groupsEdit && !archived && (
        <Button variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={() => onGroup({ type: 'add' })}>
          Guruhga qo&apos;shish
        </Button>
      )}
      {items.length > 0 && <ActionMenu items={items} />}
    </div>
  );
}

function ActionMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrap} className="relative">
      <Button
        ref={trigger}
        variant="secondary"
        icon={<MoreHorizontal className="w-4 h-4" />}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Boshqa amallar
      </Button>
      {open && (
        <div
          role="menu"
          aria-label="Boshqa amallar"
          className="absolute right-0 z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] bg-surface border border-border rounded-xl shadow-lg py-1.5"
        >
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-sm text-left transition cursor-pointer ${
                it.danger ? 'text-danger-ink hover:bg-danger-soft' : 'text-fg-2 hover:bg-surface-3 hover:text-fg'
              }`}
            >
              <span aria-hidden className="shrink-0">
                {it.icon}
              </span>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
