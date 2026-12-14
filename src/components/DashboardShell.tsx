'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Role } from '@prisma/client';
import {
  Sparkles,
  AlertCircle,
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
  Settings,
  MessagesSquare,
  Menu,
  X,
  Banknote,
  History,
} from 'lucide-react';
import { allows, type Action, type Matrix, type Section } from '@/lib/access-core';
import { uz } from '@/i18n/uz';
import AiAssistant from '@/components/AiAssistant';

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
  /** Rollar matritsasi (serverda hisoblangan): menyu ko'rinishi uchun */
  access: Matrix;
  children: React.ReactNode;
}

export default function DashboardShell({ user, access, children }: DashboardShellProps) {
  const can = (section: Section, action: Action) => allows(access, section, action);
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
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
      show: can('students', 'view') || can('staff', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/branches',
      label: uz.nav.branches,
      icon: Building2,
      show: can('branches', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/courses',
      label: uz.nav.courses,
      icon: BookOpen,
      show: can('courses', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/groups',
      label: uz.nav.groups,
      icon: GraduationCap,
      show: can('groups', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/leads',
      label: uz.nav.leads,
      icon: Megaphone,
      show: can('leads', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/attendance',
      label: uz.nav.attendance,
      icon: ClipboardCheck,
      show: can('attendance', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/finance',
      label: uz.nav.finance,
      icon: Wallet,
      show: can('finance', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/debtors',
      label: 'Qarzdorlar',
      icon: AlertCircle,
      show: can('debtors', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/salaries',
      label: 'Ish haqi',
      icon: Banknote,
      show: can('salaries', 'view') || user.role === 'TEACHER',
      soon: false,
    },
    {
      href: '/dashboard/kpi',
      label: uz.nav.kpi,
      icon: Award,
      show: can('kpi', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/orders',
      label: uz.nav.orders,
      icon: ScrollText,
      show: can('orders', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/chat',
      label: uz.nav.chat,
      icon: MessageSquare,
      show: can('chat', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/assignments',
      label: uz.nav.assignments,
      icon: BookOpenCheck,
      show: can('tests', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/student',
      label: uz.nav.studentPortal,
      icon: GraduationCap,
      show: user.role === 'STUDENT',
      soon: false,
    },
    {
      href: '/dashboard/parent',
      label: uz.nav.parentPortal,
      icon: HeartHandshake,
      show: user.role === 'PARENT',
      soon: false,
    },
    {
      href: '/dashboard/ai-chat',
      label: 'AI chat',
      icon: Sparkles,
      show: can('aiChat', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/messages',
      label: 'Xabarlar',
      icon: MessagesSquare,
      show: can('messages', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/audit',
      label: 'Faollik tarixi',
      icon: History,
      show: can('audit', 'view'),
      soon: false,
    },
    {
      href: '/dashboard/settings',
      label: 'Sozlamalar',
      icon: Settings,
      show: true,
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
        <Link
          href="/dashboard/settings"
          onClick={() => setMobileOpen(false)}
          title="Sozlamalar"
          className="w-full text-left px-3 py-2 mb-2 rounded-xl bg-slate-50 hover:bg-slate-100 transition flex items-center gap-2"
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
        </Link>
        {!user.telegramId && (
          <Link
            href="/dashboard/settings"
            onClick={() => setMobileOpen(false)}
            className="w-full flex items-center gap-2 px-3 py-2 mb-1 rounded-xl text-xs font-medium text-sky-700 hover:bg-sky-50 transition"
          >
            <Send className="w-3.5 h-3.5" />
            Telegramni ulash
          </Link>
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

      {can('ai', 'view') && <AiAssistant role={user.role} />}
    </div>
  );
}
