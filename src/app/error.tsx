'use client';

import { useEffect } from 'react';

/** Sahifa ishlashida kutilmagan xato: qayta urinish */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-bold text-fg">Kutilmagan xatolik yuz berdi</h2>
      <p className="text-sm text-muted">Qayta urinib ko&apos;ring. Takrorlansa, administratorga xabar bering.</p>
      <button type="button" onClick={() => retry()} className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-sm font-semibold">
        Qayta urinish
      </button>
    </div>
  );
}
