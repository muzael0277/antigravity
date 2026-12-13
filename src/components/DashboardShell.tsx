'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Role } from '@prisma/client';
import {
  LayoutDashboard,
  Users,
  Building2,
  Megaphone,
  BookOpen,
  ClipboardCheck,
  Wallet,
  GraduationCap,
  HeartHandshake,
  Award,
  ScrollText,
  MessageSquare,
  BookOpenCheck,
  LogOut,
  Send,
  UserCog,
  Menu,
  X,
} from 'lucide-react';
import { hasPermission } from '@/lib/permissions';
import { uz } from '@/i18n/uz';
import AiAssistant from '@/components/AiAssistant';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import { sendJson } from '@/lib/fetch-json';
import { TelegramFlow } from '@/components/SocialButtons';

interface DashboardShellProps {
  user: {
    id: string;
    fullName: string;
    phone?: string | null;
    email?: string | null;
    telegramId?: string | null;
    role: Role;
    center: { id: string; name: string } | null;
    branch: { id: string; name: string } | null;
  };
  children: React.ReactNode;
}

export default function DashboardShell({ user, children }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);

  async function saveProfile(v: FormValues) {
    if (v.newPassword && v.newPassword !== v.confirmPassword) {
      return 'Yangi parol va tasdiqlash bir xil emas';
    }
    const { ok, error } = await sendJson('/api/auth/me', 'PATCH', {
      fullName: v.fullName,
      phone: v.phone,
      email: v.email,
      ...(v.newPassword ? { newPassword: v.newPassword, currentPassword: v.currentPassword } : {}),
    });
    if (!ok) return error;
    setProfileOpen(false);
    router.refresh();
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const navItems = [
    {
      href: '/dashboard',
      label: uz.nav.dashboard,
      icon: LayoutDashboard,
      show: true,
      soon: false,
    },
    {
      href: '/dashboard/users',
      label: uz.nav.users,
      icon: Users,
      show: hasPermission(user.role, 'users:view'),
      soon: false,
    },
    {
      href: '/dashboard/branches',
      label: uz.nav.branches,
      icon: Building2,
      show: hasPermission(user.role, 'branches:manage'),
      soon: false,
    },
    {
      href: '/dashboard/courses',
      label: uz.nav.courses,
      icon: BookOpen,
      show: hasPermission(user.role, 'groups:manage'),
      soon: false,
    },
    {
      href: '/dashboard/groups',
      label: uz.nav.groups,
      icon: GraduationCap,
      show: hasPermission(user.role, 'groups:view'),
      soon: false,
    },
    {
      href: '/dashboard/leads',
      label: uz.nav.leads,
      icon: Megaphone,
      show: hasPermission(user.role, 'leads:view'),
      soon: false,
    },
    {
      href: '/dashboard/attendance',
      label: uz.nav.attendance,
      icon: ClipboardCheck,
      show: hasPermission(user.role, 'attendance:mark'),
      soon: false,
    },
    {
      href: '/dashboard/finance',
      label: uz.nav.finance,
      icon: Wallet,
      show: hasPermission(user.role, 'finance:view'),
      soon: false,
    },
    {
      href: '/dashboard/kpi',
      label: uz.nav.kpi,
      icon: Award,
      show: hasPermission(user.role, 'kpi:view'),
      soon: false,
    },
    {
      href: '/dashboard/orders',
      label: uz.nav.orders,
      icon: ScrollText,
      show: hasPermission(user.role, 'orders:view'),
      soon: false,
    },
    {
      href: '/dashboard/chat',
      label: uz.nav.chat,
      icon: MessageSquare,
      show: hasPermission(user.role, 'chat:use'),
      soon: false,
    },
    {
      href: '/dashboard/assignments',
      label: uz.nav.assignments,
      icon: BookOpenCheck,
      show: hasPermission(user.role, 'assignments:view'),
      soon: false,
    },
    {
      href: '/dashboard/student',
      label: uz.nav.studentPortal,
      icon: GraduationCap,
      show: hasPermission(user.role, 'student:portal'),
      soon: false,
    },
    {
      href: '/dashboard/parent',
      label: uz.nav.parentPortal,
      icon: HeartHandshake,
      show: hasPermission(user.role, 'parent:portal'),
      soon: false,
    },
  ].filter((item) => item.show);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="p-5 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              {user.center?.name || uz.appName}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {user.branch?.name || 'Asosiy filial'}
            </p>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-slate-700"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;

          if (item.soon) {
            return (
              <div
                key={item.label}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-400 cursor-not-allowed"
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500">
                  Tez orada
                </span>
              </div>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-100">
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            setProfileOpen(true);
          }}
          title="Profilni tahrirlash"
          className="w-full text-left px-3 py-2 mb-2 rounded-xl bg-slate-50 hover:bg-slate-100 transition flex items-center gap-2 cursor-pointer"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-xs font-semibold text-slate-900 truncate">
              {user.fullName}
            </span>
            <span className="block text-[11px] font-medium text-blue-600">
              {uz.roles[user.role]}
            </span>
          </span>
          <UserCog className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
        {user.telegramId ? (
          <p className="px-3 pb-2 text-[11px] text-sky-600 flex items-center gap-1.5">
            <Send className="w-3 h-3" /> Telegram ulangan
          </p>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setTgOpen(true);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 mb-1 rounded-xl text-xs font-medium text-sky-700 hover:bg-sky-50 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Telegramni ulash
          </button>
        )}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          {uz.nav.logout}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="hidden lg:block shrink-0">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between lg:justify-end">
          <button
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
              {uz.roles[user.role]}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {hasPermission(user.role, 'ai:use') && <AiAssistant role={user.role} />}

      <TelegramFlow
        open={tgOpen}
        purpose="link"
        onClose={() => setTgOpen(false)}
        onDone={() => {
          setTgOpen(false);
          router.refresh();
        }}
      />

      <FormModal
        open={profileOpen}
        title="Mening profilim"
        onClose={() => setProfileOpen(false)}
        onSubmit={saveProfile}
        initial={{
          fullName: user.fullName,
          phone: user.phone || '',
          email: user.email || '',
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        }}
        fields={[
          { name: 'fullName', label: 'Ism familiya', required: true, full: true },
          { name: 'phone', label: 'Telefon', type: 'tel', placeholder: '+998901234567' },
          { name: 'email', label: 'Email', type: 'email' },
          {
            name: 'currentPassword',
            label: 'Joriy parol',
            type: 'password',
            full: true,
            hint: "Parolni o'zgartirmasangiz, parol maydonlarini bo'sh qoldiring",
          },
          { name: 'newPassword', label: 'Yangi parol', type: 'password' },
          { name: 'confirmPassword', label: 'Yangi parolni tasdiqlang', type: 'password' },
        ]}
      />
    </div>
  );
}
