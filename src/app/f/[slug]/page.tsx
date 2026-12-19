import { Suspense } from 'react';
import type { Metadata } from 'next';
import PublicLeadForm from '@/components/leads/PublicLeadForm';

export const metadata: Metadata = { title: "Ro'yxatdan o'tish — EXXO CRM", robots: { index: false, follow: false } };

async function FormBySlug({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicLeadForm slug={slug} />;
}

/** Ommaviy lid formasi: kirish talab qilinmaydi. Sozlama va yuborish /api/public/lead-forms/[slug] orqali. */
export default function PublicFormPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<main className="min-h-screen flex items-center justify-center p-6"><div className="w-full max-w-md h-64 rounded-2xl skeleton-shimmer" /></main>}>
      <FormBySlug params={params} />
    </Suspense>
  );
}
