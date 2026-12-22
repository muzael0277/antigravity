'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  Bot,
  Building,
  LifeBuoy,
  UserRound,
  UserCheck,
  CalendarDays,
  Activity,
  BarChart3,
  FileText,
  ClipboardList,
  ListChecks,
  Gift,
  Library,
  Archive,
  ChevronDown,
  Search,
  ChevronRight,
} from 'lucide-react';
import { allows, type Action, type Matrix, type Section } from '@/lib/access-core';
import { uz } from '@/i18n/uz';
import AiAssistant from '@/components/AiAssistant';
import ThemeToggle from '@/components/ui/ThemeToggle';
import WelcomeTour from '@/components/WelcomeTour';
import { tourFor } from '@/lib/help-content';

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
  /** Platforma egasi (PLATFORM_ADMINS): «Platforma» bo'limi ko'rinadi */
  platformAdmin?: boolean;
  children: React.ReactNode;
}

/** Menyu guruhlari (tartib shu): yo'llar o'zgarmaydi, faqat guruhlanadi */
const NAV_GROUPS: { id: string; label: string; hrefs: string[] }[] = [
  { id: 'main', label: 'Bosh sahifa', hrefs: ['/dashboard', '/dashboard/analytics'] },
  { id: 'sales', label: 'Sotuv va CRM', hrefs: ['/dashboard/leads', '/dashboard/trials', '/dashboard/orders'] },
  { id: 'students', label: "O'quvchilar", hrefs: ['/dashboard/students', '/dashboard/debtors'] },
  { id: 'edu', label: "Ta'lim", hrefs: ['/dashboard/groups', '/dashboard/schedule', '/dashboard/courses', '/dashboard/attendance', '/dashboard/assignments', '/dashboard/exam-results', '/dashboard/library', '/dashboard/rewards'] },
  { id: 'finance', label: 'Moliya', hrefs: ['/dashboard/finance'] },
  { id: 'hr', label: 'Xodimlar va HR', hrefs: ['/dashboard/users', '/dashboard/salaries', '/dashboard/kpi', '/dashboard/tasks'] },
  { id: 'comm', label: 'Aloqa', hrefs: ['/dashboard/messages', '/dashboard/chat'] },
  { id: 'reports', label: 'Hisobotlar', hrefs: ['/dashboard/reports', '/dashboard/documents'] },
  { id: 'app', label: 'Talaba ilovasi', hrefs: ['/dashboard/student', '/dashboard/parent'] },
  { id: 'ai', label: 'AI vositalar', hrefs: ['/dashboard/ai-chat', '/dashboard/ai-agent'] },
  { id: 'settings', label: 'Sozlamalar', hrefs: ['/dashboard/settings', '/dashboard/branches', '/dashboard/archive', '/dashboard/jobs', '/dashboard/audit', '/dashboard/help', '/superadmin'] },
];
const COLLAPSED_KEY = 'exxo.navCollapsed';

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>; show: boolean; soon?: boolean };

export default function DashboardShell({ user, access, platformAdmin = false, children }: DashboardShellProps) {
  const can = (section: Section, action: Action) => allows(access, section, action);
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
      href: '/dashboard/analytics',
      label: uz.nav.analytics,
      icon: BarChart3,
      show:
        ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'].includes(user.role) &&
        (can('students', 'view') || can('finance', 'view') || can('leads', 'view') || can('attendance', 'view') || can('groups', 'view') || can('kpi', 'view')),
      soon: false,
    },
    {
      href: '/dashboard/reports',
      label: uz.nav.reports,
      icon: FileText,
      show:
        ['ADMIN', 'MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT'].includes(user.role) &&
        (can('leads', 'view') || can('students', 'view') || can('attendance', 'view') || can('groups', 'view') || can('finance', 'view') || can('salaries', 'view') || can('debtors', 'view') || can('messages', 'view') || can('audit', 'view')),
      soon: false,
    },
    {
      href: '/dashboard/students',
      label: uz.nav.students,
      icon: UserRound,
      show: can('students', 'view'),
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
      href: '/dashboard/schedule',
      label: uz.nav.schedule,
      icon: CalendarDays,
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
      href: '/dashboard/trials',
      label: uz.nav.trials,
      icon: UserCheck,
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
      href: '/dashboard/jobs',
      label: uz.nav.jobs,
      icon: Activity,
      show: can('finance', 'view'),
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
      href: '/dashboard/exam-results',
      label: uz.nav.examResults,
      icon: ClipboardList,
      show: can('tests', 'view') && !['STUDENT', 'PARENT'].includes(user.role),
      soon: false,
    },
    {
      href: '/dashboard/tasks',
      label: uz.nav.staffTasks,
      icon: ListChecks,
      show: !['STUDENT', 'PARENT'].includes(user.role),
      soon: false,
    },
    {
      href: '/dashboard/rewards',
      label: uz.nav.rewards,
      icon: Gift,
      show: true,
      soon: false,
    },
    {
      href: '/dashboard/library',
      label: uz.nav.library,
      icon: Library,
      show: true,
      soon: false,
    },
    {
      href: '/dashboard/documents',
      label: uz.nav.documents,
      icon: FileText,
      show: !['STUDENT', 'PARENT'].includes(user.role) && (can('students', 'edit') || can('students', 'view') || can('groups', 'view')),
      soon: false,
    },
    {
      href: '/dashboard/archive',
      label: uz.nav.archive,
      icon: Archive,
      show: !['STUDENT', 'PARENT'].includes(user.role) && can('settings', 'edit'),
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
      href: '/dashboard/ai-agent',
      label: 'AI agent',
      icon: Bot,
      show: user.role === 'ADMIN',
      soon: false,
    },
    {
      href: '/superadmin',
      label: 'Superadmin',
      icon: Building,
      show: platformAdmin,
      soon: false,
    },
    {
      href: '/dashboard/help',
      label: 'Yordam',
      icon: LifeBuoy,
      show: true,
      soon: false,
    },
    {
      href: '/dashboard/settings',
      label: 'Sozlamalar',
      icon: Settings,
      show: true,
      soon: false,
    },
  ].filter((item) => item.show) as NavItem[];

  const groups = useMemo(() => {
    const used = new Set<string>();
    const out: { id: string; label: string; hrefs: string[]; items: NavItem[] }[] = NAV_GROUPS.map((g) => {
      const items = g.hrefs.map((h) => navItems.find((n) => n.href === h)).filter((x): x is NavItem => !!x);
      items.forEach((i) => used.add(i.href));
      return { ...g, items };
    }).filter((g) => g.items.length > 0);
    const rest = navItems.filter((n) => !used.has(n.href));
    if (rest.length) out.push({ id: 'other', label: 'Boshqa', hrefs: [], items: rest });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access, user.role, platformAdmin]);

  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => {
    Promise.resolve().then(() => {
      try {
        const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]');
        if (Array.isArray(v)) setCollapsed(v.filter((x) => typeof x === 'string'));
      } catch {
        /* buzilgan qiymat e'tiborsiz */
      }
    });
  }, []);
  function toggleGroup(id: string) {
    setCollapsed((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* xotira o'chiq */ }
      return next;
    });
  }

  // Ctrl+K / ⌘K: bo'lim, o'quvchi, guruh va lid qidiruvi
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const crumbs = useMemo(() => {
    if (pathname === '/dashboard') return [] as { label: string; href?: string }[];
    const hit = groups.flatMap((g) => g.items.map((i) => ({ g, i }))).filter(({ i }) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.i.href.length - a.i.href.length)[0];
    if (!hit) return [];
    const list: { label: string; href?: string }[] = [{ label: hit.g.label }, { label: hit.i.label, href: pathname === hit.i.href ? undefined : hit.i.href }];
    if (pathname !== hit.i.href) list.push({ label: 'Batafsil' });
    return list;
  }, [pathname, groups]);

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

      <nav aria-label="Asosiy menyu" className="flex-1 p-3 space-y-2 overflow-y-auto">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl border border-border text-sm text-muted hover:bg-surface-3 cursor-pointer"
        >
          <Search className="w-4 h-4" aria-hidden />
          <span className="flex-1 text-left">Qidirish…</span>
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-surface-3 border border-border">Ctrl K</kbd>
        </button>
        {groups.map((g) => {
          const hasActive = g.items.some((i) => pathname === i.href || (i.href !== '/dashboard' && pathname.startsWith(`${i.href}/`)));
          const isCollapsed = collapsed.includes(g.id) && !hasActive;
          const single = g.items.length === 1;
          return (
            <div key={g.id}>
              {!single && (
                <button
                  type="button"
                  onClick={() => toggleGroup(g.id)}
                  aria-expanded={!isCollapsed}
                  className="w-full flex items-center justify-between px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted hover:text-fg cursor-pointer"
                >
                  {g.label}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} aria-hidden />
                </button>
              )}
              {!isCollapsed && (
                <div className="space-y-0.5">
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    const active =
                      pathname === item.href ||
                      (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`));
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
                </div>
              )}
            </div>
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
          {crumbs.length > 0 && (
            <nav aria-label="Joylashuv" className="hidden lg:flex items-center gap-1 text-sm text-muted mr-auto min-w-0">
              {crumbs.map((c, i) => (
                <span key={`${c.label}-${i}`} className="flex items-center gap-1 min-w-0">
                  {i > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden />}
                  {c.href ? <Link href={c.href} className="hover:text-fg truncate">{c.label}</Link> : <span className={i === crumbs.length - 1 ? 'text-fg-2 font-medium truncate' : 'truncate'} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{c.label}</span>}
                </span>
              ))}
            </nav>
          )}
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

      {paletteOpen && <CommandPalette groups={groups} onClose={() => setPaletteOpen(false)} onGo={(h) => { setPaletteOpen(false); setMobileOpen(false); router.push(h); }} />}
      {can('ai', 'view') && <AiAssistant role={user.role} />}
      <WelcomeTour userId={user.id} steps={tourFor(user.role, access)} />
    </div>
  );
}

const FOUND_TYPES = {
  student: { label: "O'quvchi", Icon: UserRound },
  group: { label: 'Guruh', Icon: GraduationCap },
  lead: { label: 'Lid', Icon: Megaphone },
};
type FoundItem = { type: keyof typeof FOUND_TYPES; href: string; label: string; hint: string };

function CommandPalette({ groups, onClose, onGo }: { groups: { id: string; label: string; items: NavItem[] }[]; onClose: () => void; onGo: (href: string) => void }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const all = useMemo(() => groups.flatMap((g) => g.items.map((i) => ({ href: i.href, label: i.label, group: g.label, Icon: i.icon }))), [groups]);
  const term = q.trim();
  const [found, setFound] = useState<{ term: string; items: FoundItem[] }>({ term: '', items: [] });
  useEffect(() => {
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d) => setFound({ term, items: d.items ?? [] }))
        .catch(() => {
          if (!ctrl.signal.aborted) setFound({ term, items: [] });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [term]);
  const searching = term.length >= 2 && found.term !== term;
  const list = useMemo(() => {
    const t = term.toLowerCase();
    if (!t) return all;
    const sections = all.filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(t));
    const records = found.term === term ? found.items : [];
    return [
      ...sections,
      ...records.map((i) => ({
        href: i.href,
        label: i.label,
        group: [FOUND_TYPES[i.type].label, i.hint].filter(Boolean).join(' · '),
        Icon: FOUND_TYPES[i.type].Icon,
      })),
    ];
  }, [term, all, found]);
  useEffect(() => { inputRef.current?.focus(); }, []);
  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, Math.max(list.length - 1, 0))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && list[idx]) { e.preventDefault(); onGo(list[idx].href); }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center pt-[12vh] px-4" role="dialog" aria-modal="true" aria-label="Qidirish" onKeyDown={onKey}>
      <div className="fixed inset-0 bg-overlay backdrop-blur-xs" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-lg rounded-2xl bg-surface border border-border shadow-pop overflow-hidden" data-testid="command-palette">
        <div className="flex items-center gap-2 px-4 border-b border-border">
          <Search className="w-4 h-4 text-muted" aria-hidden />
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} placeholder="Bo'lim, o'quvchi, guruh yoki telefon…" aria-label="Qidirish" className="flex-1 bg-transparent py-3 text-sm outline-none text-fg" />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-surface-3 border border-border text-muted">Esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-2" role="listbox">
          {list.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">{searching ? 'Qidirilmoqda…' : 'Hech narsa topilmadi'}</li>}
          {list.map((i, n) => (
            <li key={i.href} role="option" aria-selected={n === idx}>
              <button type="button" onMouseEnter={() => setIdx(n)} onClick={() => onGo(i.href)} className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-left cursor-pointer ${n === idx ? 'bg-primary-soft text-primary-ink' : 'text-fg-2'}`}>
                <i.Icon className="w-4 h-4 shrink-0" aria-hidden />
                <span className="flex-1 min-w-0 truncate">{i.label}</span>
                <span className="text-xs text-muted shrink-0 max-w-[45%] truncate">{i.group}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
