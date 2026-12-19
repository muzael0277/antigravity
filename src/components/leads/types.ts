import type { LeadSource, LeadStatus } from '@prisma/client';

export interface Stage {
  id: string;
  name: string;
  color: string;
  position: number;
  baseStatus: LeadStatus;
  isActive: boolean;
}
export interface Named {
  id: string;
  name: string;
  isActive: boolean;
  position: number;
}
export interface Manager {
  id: string;
  fullName: string;
  role: string;
}
export interface LeadRow {
  id: string;
  fullName: string;
  phone: string;
  courseName: string | null;
  source: LeadSource;
  status: LeadStatus;
  notes: string | null;
  stageId: string | null;
  sourceId: string | null;
  responsibleId: string | null;
  tags: string[];
  followUpAt: string | null;
  followUpNote: string | null;
  lastContactAt: string | null;
  lostReasonId: string | null;
  lostNote: string | null;
  archivedAt: string | null;
  preferredTime: string | null;
  trialAt: string | null;
  trialGroupId: string | null;
  convertedStudentId: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  referrer: string | null;
  customFields: Record<string, string | number> | null;
  createdAt: string;
  branch?: { id: string; name: string } | null;
}
export interface Perms {
  create: boolean;
  edit: boolean;
  archive: boolean;
  convert: boolean;
  settings: boolean;
}
export interface Meta {
  stages: Stage[];
  sources: (Named & { legacy: string | null })[];
  reasons: Named[];
  managers: Manager[];
  tags: string[];
}
export interface Activity {
  id: string;
  type: string;
  text: string | null;
  createdAt: string;
  actorName: string | null;
}

export const STAGE_BORDER: Record<string, string> = {
  primary: 'border-t-primary',
  info: 'border-t-info',
  warning: 'border-t-warning',
  success: 'border-t-success',
  danger: 'border-t-danger',
  neutral: 'border-t-muted',
};

/** ISO → <input type="datetime-local"> qiymati (brauzer vaqti) */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' });
}
