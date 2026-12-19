'use client';

/** O'quvchining guruhlari: jadval, filial, qo'shilgan sana, muzlatish holati va guruh amallari */
import { ArrowRightLeft, LogOut, Plus, Snowflake } from 'lucide-react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/RowActions';
import { Table, THead, TH, TD, tbodyClass, trClass } from '@/components/ui/Table';
import { localDateString } from '@/lib/dates';
import { Card, fmtDate, fmtIsoDate } from './parts';
import type { GroupDialogKind } from './GroupDialogs';
import type { ProfileGroup } from './types';

export default function GroupsTab({
  groups,
  canEdit,
  onAction,
}: {
  groups: ProfileGroup[];
  canEdit: boolean;
  onAction: (k: GroupDialogKind) => void;
}) {
  const today = localDateString();
  return (
    <Card
      title={`Guruhlar (${groups.length})`}
      action={
        canEdit ? (
          <Button size="sm" icon={<Plus className="w-4 h-4" />} onClick={() => onAction({ type: 'add' })}>
            Guruhga qo&apos;shish
          </Button>
        ) : undefined
      }
    >
      {groups.length === 0 ? (
        <EmptyState title="Guruhsiz" description="O'quvchi hozircha birorta guruhga qo'shilmagan." />
      ) : (
        <Table minWidth={720} caption="O'quvchi guruhlari">
          <THead>
            <tr>
              <TH>Guruh</TH>
              <TH>Jadval</TH>
              <TH>O&apos;qituvchi</TH>
              <TH>Filial</TH>
              <TH>Qo&apos;shilgan</TH>
              <TH>Holat</TH>
              {canEdit && <TH className="text-right">Amallar</TH>}
            </tr>
          </THead>
          <tbody className={tbodyClass}>
            {groups.map((g) => {
              const frozenNow = g.freezes.find((f) => f.fromDate <= today && today <= f.toDate);
              const frozenLater = !frozenNow ? g.freezes.find((f) => f.fromDate > today) : undefined;
              return (
                <tr key={g.enrollmentId} className={trClass}>
                  <TD>
                    <p className="font-medium text-fg">{g.name}</p>
                    <p className="text-[11px] text-muted">{g.course.name}</p>
                  </TD>
                  <TD className="text-xs text-fg-2">
                    {g.daysOfWeek}
                    <span className="block text-muted">
                      {g.startTime}–{g.endTime}
                    </span>
                  </TD>
                  <TD className="text-sm">{g.teacher.fullName}</TD>
                  <TD className="text-sm text-muted">{g.branch?.name ?? '—'}</TD>
                  <TD className="whitespace-nowrap text-muted">{fmtIsoDate(g.joinedAt)}</TD>
                  <TD>
                    <div className="flex flex-col gap-1 items-start">
                      {!g.isActive && <Badge>Guruh yopilgan</Badge>}
                      {frozenNow && (
                        <Badge tone="info" className="gap-1">
                          <Snowflake className="w-3 h-3" aria-hidden /> Muzlatilgan: {fmtDate(frozenNow.toDate)} gacha
                        </Badge>
                      )}
                      {frozenLater && (
                        <Badge tone="warning">
                          Muzlatish: {fmtDate(frozenLater.fromDate)}–{fmtDate(frozenLater.toDate)}
                        </Badge>
                      )}
                      {g.isActive && !frozenNow && !frozenLater && <Badge tone="success">Faol</Badge>}
                    </div>
                  </TD>
                  {canEdit && (
                    <TD>
                      <div className="flex items-center justify-end gap-0.5">
                        <IconButton label="Boshqa guruhga ko'chirish" onClick={() => onAction({ type: 'transfer', from: g })}>
                          <ArrowRightLeft className="w-4 h-4" />
                        </IconButton>
                        <IconButton label="Guruhdan chiqarish" tone="danger" onClick={() => onAction({ type: 'leave', group: g })}>
                          <LogOut className="w-4 h-4" />
                        </IconButton>
                      </div>
                    </TD>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
