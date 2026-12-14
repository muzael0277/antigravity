'use client';

import { useEffect, useState } from 'react';
import { canUseAiChat } from '@/lib/content-core';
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
} from 'lucide-react';
import { hasPermission } from '@/lib/permissions';
import { canOpenPayroll } from '@/lib/salary';
import { uz } from '@/i18n/uz';
import AiAssistant from '@/components/AiAssistant';
import ThemeToggle from '@/components/ui/ThemeToggle';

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

  // Telefon menyusi: Esc bilan yopiladi, ochiqligida sahifa aylanmaydi
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);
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
      href: '/dashboard/debtors',
      label: 'Qarzdorlar',
      icon: AlertCircle,
      show: hasPermission(user.role, 'finance:view'),
      soon: false,
    },
    {
      href: '/dashboard/salaries',
      label: 'Ish haqi',
      icon: Banknote,
      show: canOpenPayroll(user.role),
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
    {
      href: '/dashboard/ai-chat',
      label: 'AI chat',
      icon: Sparkles,
      show: canUseAiChat(user.role),
      soon: false,
    },
    {
      href: '/dashboard/messages',
      label: 'Xabarlar',
      icon: MessagesSquare,
      show: hasPermission(user.role, 'messages:send'),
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
    <div className="flex flex-col h-full bg-surface border-r border-border w-72 lg:w-64 max-w-[85vw]">
      <div className="h-16 px-5 border-b border-border-subtle flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm shrink-0" aria-hidden>
            <GraduationCap className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-fg truncate">
              {user.center?.name || uz.appName}
            </p>
            <p className="text-xs text-muted truncate">
              {user.branch?.name || 'Asosiy filial'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Menyuni yopish"
          className="lg:hidden p-1.5 rounded-lg text-muted hover:text-fg hover:bg-surface-3 cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden />
        </button>
      </div>

      <nav aria-label="Asosiy menyu" className="flex-1 p-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href ||
            (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));

          if (item.soon) {
            return (
              <div
                key={item.label}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-muted cursor-not-allowed"
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-surface-3 text-muted">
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
              aria-current={active ? 'page' : undefined}
              className={`relative flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition ${
                active
                  ? 'bg-primary-soft text-primary-ink before:absolute before:left-0 before:top-2 before:bottom-2 before:w-1 before:rounded-full before:bg-primary'
                  : 'text-fg-2 hover:bg-surface-3 hover:text-fg'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-border-subtle">
        <Link
          href="/dashboard/settings"
          onClick={() => setMobileOpen(false)}
          title="Sozlamalar"
          className="w-full text-left px-3 py-2 mb-2 rounded-xl bg-surface-2 hover:bg-surface-3 transition flex items-center gap-2"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-xs font-semibold text-fg truncate">
              {user.fullName}
            </span>
            <span className="block text-[11px] font-medium text-primary-ink">
              {uz.roles[user.role]}
            </span>
          </span>
          <UserCog className="w-4 h-4 text-muted shrink-0" aria-hidden />
        </Link>
        {!user.telegramId && (
          <Link
            href="/dashboard/settings"
            onClick={() => setMobileOpen(false)}
            className="w-full flex items-center gap-2 px-3 py-2 mb-1 rounded-xl text-xs font-medium text-info-ink hover:bg-info-soft transition"
          >
            <Send className="w-3.5 h-3.5" aria-hidden />
            Telegramni ulash
          </Link>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-danger-ink hover:bg-danger-soft transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" aria-hidden />
          {uz.nav.logout}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-surface focus:text-fg focus:shadow-pop"
      >
        Asosiy qismga o&apos;tish
      </a>
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menyu"
        >
          <div
            className="fixed inset-0 bg-overlay backdrop-blur-xs animate-fade-in"
            onClick={() => setMobileOpen(false)}
            aria-hidden
          />
          <div className="relative z-10 h-full shadow-pop">{sidebarContent}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-40 h-16 bg-surface/90 backdrop-blur border-b border-border px-4 sm:px-6 flex items-center justify-between lg:justify-end gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Menyuni ochish"
            aria-expanded={mobileOpen}
            className="lg:hidden p-2 rounded-xl text-fg-2 hover:bg-surface-3 cursor-pointer"
          >
            <Menu className="w-5 h-5" aria-hidden />
          </button>
          <p className="lg:hidden min-w-0 flex-1 text-sm font-semibold text-fg truncate">
            {user.center?.name || uz.appName}
          </p>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden sm:inline text-sm text-fg-2 truncate max-w-48">{user.fullName}</span>
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-primary-soft text-primary-ink border border-primary-line whitespace-nowrap">
              {uz.roles[user.role]}
            </span>
            <ThemeToggle />
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto outline-none">
          {children}
        </main>
      </div>

      {hasPermission(user.role, 'ai:use') && <AiAssistant role={user.role} />}
    </div>
  );
}
