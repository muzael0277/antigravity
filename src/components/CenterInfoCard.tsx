'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Landmark, MapPin, Pencil, Phone } from 'lucide-react';
import { sendJson } from '@/lib/fetch-json';
import FormModal, { type FormValues } from '@/components/ui/FormModal';

interface CenterInfo {
  name: string;
  phone: string | null;
  address: string | null;
}

/** O'quv markazi ma'lumotlari (nom, telefon, manzil) — faqat admin tahrirlaydi */
export default function CenterInfoCard({ center: initial }: { center: CenterInfo }) {
  const router = useRouter();
  const [center, setCenter] = useState(initial);
  const [open, setOpen] = useState(false);

  async function save(v: FormValues) {
    const { ok, data, error } = await sendJson<{ center: CenterInfo }>('/api/centers', 'PATCH', v);
    if (!ok) return error;
    setCenter(data.center);
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
      <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
        <Landmark className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[11px] uppercase tracking-wide font-semibold text-slate-400">
          O&apos;quv markazi
        </p>
        <h2 className="font-bold text-slate-900 truncate">{center.name}</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Phone className="w-3.5 h-3.5" />
            {center.phone || 'Telefon kiritilmagan'}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5" />
            {center.address || 'Manzil kiritilmagan'}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <Pencil className="w-4 h-4" />
        Tahrirlash
      </button>

      <FormModal
        open={open}
        title="Markaz ma'lumotlarini tahrirlash"
        onClose={() => setOpen(false)}
        onSubmit={save}
        initial={{
          name: center.name,
          phone: center.phone || '',
          address: center.address || '',
        }}
        fields={[
          { name: 'name', label: 'Markaz nomi', required: true, full: true },
          { name: 'phone', label: 'Telefon', type: 'tel' },
          { name: 'address', label: 'Manzil' },
        ]}
      />
    </div>
  );
}
