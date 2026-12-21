import { Suspense } from 'react';
import MiniApp from '@/components/miniapp/MiniApp';

export const metadata = { title: 'Mini App' };

export default function MiniAppPage() {
  return (
    <Suspense fallback={<div className="p-6 text-center text-sm text-muted">Yuklanmoqda…</div>}>
      <MiniApp />
    </Suspense>
  );
}
