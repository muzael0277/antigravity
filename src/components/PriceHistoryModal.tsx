'use client';

import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { fetchJson } from '@/lib/fetch-json';
import { formatDateTimeTashkent } from '@/lib/dates';
import { PRICE_FIELD_LABELS, formatPriceValue, type PriceEntityType, type PriceField } from '@/lib/pricing-rules';

interface Change {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  effectiveFrom: string;
  reason: string | null;
  changedByName: string | null;
  createdAt: string;
}

interface HistoryState {
  loading: boolean;
  error: string;
  changes: Change[];
}

/**
 * Kurs yoki guruh narxi o'zgarishi tarixi: qaysi maydon, oldingi → yangi qiymat, kim, qachon, sabab.
 * `entityId` bo'sh bo'lsa oyna yopiq.
 */
export default function PriceHistoryModal({
  entityType,
  entityId,
  name,
  onClose,
}: {
  entityType: PriceEntityType;
  entityId: string | null;
  name: string;
  onClose: () => void;
}) {
  return (
    <Modal open={!!entityId} title={`Narx tarixi: ${name}`} onClose={onClose}>
      {entityId && <HistoryBody key={entityId} entityType={entityType} entityId={entityId} />}
    </Modal>
  );
}

function HistoryBody({ entityType, entityId }: { entityType: PriceEntityType; entityId: string }) {
  const [state, setState] = useState<HistoryState>({ loading: true, error: '', changes: [] });

  useEffect(() => {
    let ignore = false;
    fetchJson<{ changes?: Change[]; error?: string }>(
      `/api/price-history?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}`,
    ).then(({ ok, data }) => {
      if (ignore) return;
      setState(
        ok
          ? { loading: false, error: '', changes: data.changes ?? [] }
          : { loading: false, error: data.error || "Narx tarixini yuklab bo'lmadi", changes: [] },
      );
    });
    return () => {
      ignore = true;
    };
  }, [entityType, entityId]);

  if (state.loading) {
    return <div className="h-24 rounded-xl skeleton-shimmer" aria-busy="true" />;
  }
  if (state.error) {
    return (
      <div role="alert" className="p-3 rounded-xl bg-danger-soft border border-danger-line text-danger-ink text-sm">
        {state.error}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">
        Yangi narx faqat keyingi hisoblarga ta&apos;sir qiladi: allaqachon yozilgan hisoblar va to&apos;lovlar o&apos;zgarmaydi.
      </p>
      {state.changes.length === 0 ? (
        <p className="text-sm text-muted py-4 text-center">Narx o&apos;zgarishi hali qayd etilmagan.</p>
      ) : (
        <ul className="space-y-2">
          {state.changes.map((c) => (
            <li key={c.id} className="rounded-xl border border-border bg-surface-2 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-fg">
                  {PRICE_FIELD_LABELS[c.field as PriceField] ?? c.field}
                </span>
                <span className="text-xs text-muted whitespace-nowrap">{formatDateTimeTashkent(c.createdAt)}</span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
                <span className="text-muted line-through decoration-muted/60">{formatPriceValue(c.field, c.oldValue)}</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted" aria-label="dan" />
                <b className="text-fg">{formatPriceValue(c.field, c.newValue)}</b>
              </p>
              <p className="mt-1 text-xs text-muted">
                {c.changedByName ? `${c.changedByName} • ` : ''}
                kuchga kirgan: {c.effectiveFrom}
                {c.reason ? ` • ${c.reason}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
