import { Suspense } from 'react';
import { connection } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DOC_LABELS, isVerifyToken, maskHolder } from '@/lib/document-core';

export const metadata = { title: 'Hujjatni tekshirish', robots: { index: false, follow: false } };

async function Result({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const d = isVerifyToken(token)
    ? await prisma.issuedDocument.findUnique({ where: { token }, select: { kind: true, number: true, holderName: true, createdAt: true, revokedAt: true, center: { select: { name: true } } } })
    : null;
  if (!d) return <p className="rounded-lg bg-red-50 p-4 text-red-800" role="alert">Hujjat topilmadi. QR kod noto&apos;g&apos;ri yoki hujjat berilmagan.</p>;
  return (
    <div className={`rounded-xl border p-5 ${d.revokedAt ? 'border-red-300 bg-red-50' : 'border-green-300 bg-green-50'}`}>
      <p className="mb-3 text-lg font-bold">{d.revokedAt ? 'Hujjat bekor qilingan' : 'Hujjat haqiqiy'}</p>
      <dl className="space-y-1 text-sm">
        <div><dt className="inline text-gray-600">Markaz: </dt><dd className="inline font-medium">{d.center.name}</dd></div>
        <div><dt className="inline text-gray-600">Hujjat: </dt><dd className="inline font-medium">{DOC_LABELS[d.kind as keyof typeof DOC_LABELS] ?? d.kind}</dd></div>
        <div><dt className="inline text-gray-600">Raqami: </dt><dd className="inline font-mono">{d.number}</dd></div>
        <div><dt className="inline text-gray-600">Kimga: </dt><dd className="inline font-medium">{maskHolder(d.holderName)}</dd></div>
        <div><dt className="inline text-gray-600">Berilgan sana: </dt><dd className="inline">{d.createdAt.toISOString().slice(0, 10)}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-gray-500">Shaxsiy ma&apos;lumotlar (telefon, ID, manzil) bu sahifada ko&apos;rsatilmaydi.</p>
    </div>
  );
}

export default function VerifyPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="mb-4 text-xl font-bold">Hujjatni tekshirish</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">Tekshirilmoqda…</p>}>
        <Result params={params} />
      </Suspense>
    </main>
  );
}
