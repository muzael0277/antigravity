'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';

/**
 * Server narxni shubhali deb topib 409 (`needsConfirm`) qaytarganda saqlanadi:
 * `message` — foydalanuvchiga ko'rsatiladigan sabab, `retry` — "Baribir saqlash"
 * bosilganda `confirmPriceWarning: true` bilan qayta yuboradigan funksiya
 * (xato matnini qaytarsa, oyna ochiq qoladi).
 */
export interface PriceConfirm {
  message: string;
  retry: () => Promise<string | void>;
}

/** Guruh, kurs va o'quvchining shaxsiy narxi uchun bitta umumiy tasdiqlash oynasi */
export default function PriceConfirmDialog({
  confirm,
  onClose,
}: {
  confirm: PriceConfirm | null;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      open={!!confirm}
      title="Narxni tasdiqlang"
      confirmLabel="Baribir saqlash"
      danger={false}
      onClose={onClose}
      onConfirm={async () => confirm?.retry()}
      message={
        <>
          {confirm?.message}
          <span className="block mt-2 text-muted">
            Narxni to&apos;g&apos;rilash uchun &quot;Bekor qilish&quot;ni bosing. Tasdiqlansa, narx shu holatda
            saqlanadi.
          </span>
        </>
      }
    />
  );
}
