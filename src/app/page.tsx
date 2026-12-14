import Link from 'next/link';
import {
  Building2,
  GraduationCap,
  ShieldCheck,
  Users,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import ThemeToggle from '@/components/ui/ThemeToggle';

export default function HomePage() {

  return (
    <div className="min-h-screen bg-gradient-to-br from-surface-2 via-primary-soft/40 to-primary-soft/60 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-primary/20" aria-hidden>
            <GraduationCap className="w-6 h-6" />
          </div>
          <span className="text-xl font-bold tracking-tight text-fg">
            LX<span className="text-primary-ink">CRM</span>
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link
            href="/login"
            className="px-4 py-2 text-sm font-medium text-fg-2 hover:text-fg transition"
          >
            Kirish
          </Link>
          <Link
            href="/register"
            className="px-4 py-2.5 text-sm font-semibold text-white bg-primary hover:bg-primary-hover rounded-xl shadow-sm shadow-primary/20 transition"
          >
            Bepul boshlash
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20 flex flex-col items-center text-center animate-fade-in-up">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary-soft/80 text-primary-ink text-xs font-semibold mb-6">
          <ShieldCheck className="w-4 h-4" />
          Multi-tenant &bull; 8 ta rol &bull; O&apos;quv markazlari uchun
        </div>

        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-fg max-w-3xl leading-tight">
          O&apos;quv markazingizni{' '}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">
            bitta oynadan
          </span>{' '}
          boshqaring
        </h1>

        <p className="mt-5 text-base sm:text-lg text-fg-2 max-w-2xl">
          Admin, Filial Menejeri, Qabulxona, Marketolog, Buxgalter, O&apos;qituvchi,
          O&apos;quvchi va Ota-onalar uchun yagona zamonaviy CRM va LMS platformasi.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-center gap-4">
          <Link
            href="/register"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold shadow-lg shadow-primary/25 transition"
          >
            Markaz yaratish
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/login"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-surface hover:bg-surface-2 text-fg font-semibold border border-border shadow-sm transition"
          >
            Tizimga kirish
          </Link>
        </div>

        <div className="mt-16 grid grid-cols-1 sm:grid-cols-3 gap-5 w-full text-left">
          <div className="bg-surface/90 backdrop-blur p-6 rounded-2xl border border-border shadow-sm hover:shadow-md transition">
            <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary-ink flex items-center justify-center mb-4">
              <Building2 className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-fg">Multi-tenant & Filiallar</h3>
            <p className="mt-1.5 text-sm text-fg-2">
              Har bir markazning ma&apos;lumotlari <code className="text-xs bg-surface-3 px-1 py-0.5 rounded">center_id</code> orqali
              to&apos;liq izolyatsiya qilinadi.
            </p>
          </div>

          <div className="bg-surface/90 backdrop-blur p-6 rounded-2xl border border-border shadow-sm hover:shadow-md transition">
            <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary-ink flex items-center justify-center mb-4">
              <Users className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-fg">8 ta Professional Rol</h3>
            <p className="mt-1.5 text-sm text-fg-2">
              Admin, Menejer, Qabulxona, Marketolog, Buxgalter, O&apos;qituvchi,
              O&apos;quvchi va Ota-ona kabinetlari.
            </p>
          </div>

          <div className="bg-surface/90 backdrop-blur p-6 rounded-2xl border border-border shadow-sm hover:shadow-md transition">
            <div className="w-10 h-10 rounded-xl bg-success-soft text-success-ink flex items-center justify-center mb-4">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-fg">Tezkor va Animatsiyali</h3>
            <p className="mt-1.5 text-sm text-fg-2">
              Sekin internetda ham silliq ishlaydigan skeleton yuklanishlar va
              mobilga mos interfeys.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
