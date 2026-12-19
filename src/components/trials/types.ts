import {
  tashkentTime,
  tashkentYmd,
  type ConversionState,
  type FollowUpUrgency,
  type TrialLeadStatus,
  type TrialTab,
  type TrialTabCounts,
} from '@/lib/trial-core';

export interface TrialGroupOption {
  id: string;
  name: string;
  branchId?: string;
  teacherId: string;
  teacherName?: string;
  courseId?: string;
  courseName: string;
  daysOfWeek?: string;
  startTime?: string;
  endTime?: string;
  capacity?: number | null;
  memberCount?: number;
  isActive?: boolean;
  academicStatus?: string;
}

export interface TrialPersonOption {
  id: string;
  fullName: string;
  role?: string;
}

export interface TrialLeadOption {
  id: string;
  fullName: string;
  phone: string;
  courseName: string | null;
  branchId: string | null;
  responsibleId: string | null;
  status: TrialLeadStatus;
}

export interface TrialNamedOption {
  id: string;
  name: string;
}

export interface TrialPerms {
  view: boolean;
  edit: boolean;
  createLead: boolean;
  convert: boolean;
  enrollGroup: boolean;
  isAdmin: boolean;
}

export interface TrialItem {
  id: string;
  leadId: string;
  branchId: string | null;
  branch: { id: string; name: string } | null;
  groupId: string | null;
  group: {
    id: string;
    name: string;
    daysOfWeek: string;
    startTime: string;
    endTime: string;
    capacity: number | null;
    memberCount: number;
    isActive: boolean;
    academicStatus: string;
    courseName: string;
    teacherName: string;
  } | null;
  teacherId: string | null;
  teacher: { id: string; fullName: string } | null;
  courseName: string | null;
  scheduledAt: string;
  scheduledDateYmd: string;
  status: string;
  resultNote: string | null;
  lessonSession: { id: string; lessonDate: string; topic: string | null } | null;
  responsibleId: string | null;
  responsible: { id: string; fullName: string } | null;
  followUpAt: string | null;
  followUpNote: string | null;
  followUpUrgency: FollowUpUrgency;
  studentId: string | null;
  student: {
    id: string;
    fullName: string;
    phone: string | null;
    studentCode: string | null;
    studentStatus: string;
    isActive: boolean;
  } | null;
  convertedAt: string | null;
  conversionState: ConversionState;
  lead: {
    id: string;
    fullName: string;
    phone: string;
    courseName: string | null;
    status: TrialLeadStatus;
    stageId: string | null;
    stage: { id: string; name: string; color: string; baseStatus: TrialLeadStatus } | null;
    lostReasonId: string | null;
    lostNote: string | null;
    convertedStudentId: string | null;
    archivedAt: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface TrialsListResponse {
  ok: boolean;
  tab: TrialTab | 'all';
  counts: TrialTabCounts;
  trials: TrialItem[];
  groups: TrialGroupOption[];
  teachers: TrialPersonOption[];
  managers: TrialPersonOption[];
  branches: TrialNamedOption[];
  courses: TrialNamedOption[];
  reasons: TrialNamedOption[];
  leads: TrialLeadOption[];
  permissions: TrialPerms;
}

/** ISO vaqtni Asia/Tashkent (UTC+5) bo'yicha `<input type="datetime-local">` formatiga o'giradi */
export function toTashkentInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const ymd = tashkentYmd(iso);
  const hm = tashkentTime(iso);
  return ymd && hm ? `${ymd}T${hm}` : '';
}

/** `<input type="datetime-local">` qiymatini Asia/Tashkent (+05:00) sifatida ISO satrga o'giradi */
export function fromTashkentInput(val: string): string | null {
  const s = val.trim();
  if (!s) return null;
  const withSec = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? `${s}:00+05:00` : `${s}+05:00`;
  const d = new Date(withSec);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Toshkent vaqtida o'qishga qulay sana va soat ("DD.MM.YYYY, HH:MM") */
export function fmtTashkentDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ymd = tashkentYmd(iso);
  const hm = tashkentTime(iso);
  if (!ymd || !hm) return '—';
  const [y, m, d] = ymd.split('-');
  return `${d}.${m}.${y}, ${hm}`;
}
