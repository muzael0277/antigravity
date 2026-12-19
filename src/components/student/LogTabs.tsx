'use client';

/**
 * O'quvchi profilining jurnal bo'limlari: yuborilgan xabarlar (SMS/Telegram) va faoliyat tarixi (audit jurnali).
 * Ko'rish huquqi serverda tekshiriladi: xabarlar — `messages view`, faoliyat — `audit view`.
 */
import EmptyState from '@/components/ui/EmptyState';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { TabFrame } from './ProgressTabs';
import { fmtIsoDate } from './parts';
import { formatDateTimeTashkent } from '@/lib/dates';

interface CommsData {
  total: number;
  items: {
    id: string;
    channel: string;
    kind: string;
    event: string | null;
    recipientType: string;
    recipientName: string | null;
    phone: string | null;
    text: string;
    status: string;
    error: string | null;
    createdAt: string;
  }[];
}

const MSG_STATUS: Record<string, { label: string; tone: Tone }> = {
  SENT: { label: 'Yuborildi', tone: 'success' },
  FAILED: { label: 'Xato', tone: 'danger' },
  PENDING: { label: 'Kutilmoqda', tone: 'warning' },
  SKIPPED: { label: "O'tkazib yuborildi", tone: 'neutral' },
};

export function CommunicationsTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<CommsData> studentId={studentId} tab="communications">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Xabarlar yo'q" description="Bu o'quvchi yoki uning ota-onasiga hali xabar yuborilmagan." />
        ) : (
          <>
            {d.total > d.items.length && (
              <p className="text-xs text-muted">Eng so&apos;nggi {d.items.length} ta xabar ko&apos;rsatilgan (jami {d.total} ta).</p>
            )}
            <Table minWidth={680} caption="Yuborilgan xabarlar">
              <THead>
                <tr>
                  <TH>Sana</TH>
                  <TH>Kanal</TH>
                  <TH>Kimga</TH>
                  <TH>Matn</TH>
                  <TH>Holat</TH>
                </tr>
              </THead>
              <tbody className={tbodyClass}>
                {d.items.map((m) => {
                  const st = MSG_STATUS[m.status] ?? { label: m.status, tone: 'neutral' as Tone };
                  return (
                    <tr key={m.id} className={trClass}>
                      <TD className="whitespace-nowrap text-muted">{fmtIsoDate(m.createdAt)}</TD>
                      <TD>
                        <Badge>{m.channel}</Badge>
                      </TD>
                      <TD className="text-sm">
                        {m.recipientName || '—'}
                        <span className="block text-[11px] text-muted">{m.recipientType}</span>
                      </TD>
                      <TD className="text-xs text-fg-2 max-w-sm whitespace-pre-wrap break-words">{m.text}</TD>
                      <TD>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {m.error && <span className="block text-[11px] text-danger-ink max-w-[10rem] break-words">{m.error}</span>}
                      </TD>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </>
        )
      }
    </TabFrame>
  );
}

interface ActivityData {
  items: { id: string; createdAt: string; actorName: string | null; actorRole: string | null; section: string; action: string; summary: string }[];
}

const ACTION_LABEL: Record<string, string> = {
  CREATE: "Qo'shildi",
  UPDATE: "O'zgartirildi",
  DELETE: "O'chirildi",
  ARCHIVE: 'Arxivlandi',
  RESTORE: 'Tiklandi',
  CANCEL: 'Bekor qilindi',
};

export function ActivityTab({ studentId }: { studentId: string }) {
  return (
    <TabFrame<ActivityData> studentId={studentId} tab="activity">
      {(d) =>
        d.items.length === 0 ? (
          <EmptyState title="Faoliyat tarixi bo'sh" description="Bu o'quvchi bo'yicha jurnalga yozilgan amallar yo'q." />
        ) : (
          <ol className="bg-surface border border-border rounded-2xl shadow-card divide-y divide-border-subtle">
            {d.items.map((i) => (
              <li key={i.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <time dateTime={i.createdAt}>{formatDateTimeTashkent(i.createdAt)}</time>
                  <Badge>{ACTION_LABEL[i.action] ?? i.action}</Badge>
                  {i.actorName && <span>{i.actorName}</span>}
                </div>
                <p className="text-fg mt-1 break-words">{i.summary}</p>
              </li>
            ))}
          </ol>
        )
      }
    </TabFrame>
  );
}
