/**
 * O'quvchilar bo'limi interfeysi uchun umumiy turlar: ularning shakli server javoblariga mos
 * (`GET /api/students`, `GET /api/students/[id]`, `/api/custom-fields`). Hisob-kitoblar serverda.
 */
import type { StudentFilter } from '@/lib/student-filters';
import type { StudentStatusValue } from '@/lib/student-profile';
import type { StudentTab } from '@/lib/student-tabs';

export interface BranchOption {
  id: string;
  name: string;
}

export interface FieldDef {
  id: string;
  key: string;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT';
  options: string[];
  required: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface Guardian {
  id: string;
  fullName: string;
  relation: string;
  phone: string | null;
  phone2: string | null;
  workplace: string | null;
  notes: string | null;
  isPrimary: boolean;
}

export interface ListItem {
  id: string;
  fullName: string;
  phone: string | null;
  studentCode: string | null;
  status: StudentStatusValue;
  isActive: boolean;
  branchName: string | null;
  gradeLevel: string | null;
  age: number | null;
  tags: string[];
  photoUrl: string | null;
  groups: { id: string; name: string; frozen: boolean }[];
  hasDiscount: boolean;
  /** Manfiy = qarz; null = ko'ra olmaydi (moliya huquqi yo'q) */
  balance: number | null;
  registeredOn: string;
}

export interface ListResponse {
  items: ListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: Record<StudentFilter, number>;
  tags: { name: string; count: number }[];
  canSeeBalance: boolean;
}

export interface ProfileStudent {
  id: string;
  fullName: string;
  phone: string | null;
  phone2: string | null;
  email: string | null;
  studentCode: string | null;
  birthDate: string | null;
  age: number | null;
  gender: string | null;
  address: string | null;
  school: string | null;
  gradeLevel: string | null;
  shift: string | null;
  registeredOn: string | null;
  registeredOnShown: string;
  branch: BranchOption | null;
  photoUrl: string | null;
  status: StudentStatusValue;
  statusChangedAt: string | null;
  statusReason: string | null;
  isActive: boolean;
  createdAt: string;
  tags: string[];
  customFields: Record<string, string | number>;
}

export interface ProfileGroup {
  enrollmentId: string;
  joinedAt: string;
  id: string;
  name: string;
  isActive: boolean;
  daysOfWeek: string;
  startTime: string;
  endTime: string;
  branch: BranchOption | null;
  course: { name: string };
  teacher: { fullName: string };
  freezes: { id: string; groupId: string; fromDate: string; toDate: string; reason: string | null }[];
}

export interface ProfilePerms {
  edit: boolean;
  archive: boolean;
  create: boolean;
  finance: boolean;
  financeCreate: boolean;
  financeEdit: boolean;
  financeArchive: boolean;
  attendance: boolean;
  tests: boolean;
  messages: boolean;
  audit: boolean;
  groupsEdit: boolean;
  settings: boolean;
}

export interface Profile {
  student: ProfileStudent;
  fieldDefs: FieldDef[];
  guardians: Guardian[];
  parentAccounts: { id: string; fullName: string; phone: string | null; email: string | null; isActive: boolean }[];
  groups: ProfileGroup[];
  counts: { groups: number; guardians: number; notes: number; documents: number };
  balance: { paid: number; charged: number; refunded: number; balance: number } | null;
  perms: ProfilePerms;
  tabs: StudentTab[];
}

/** O'quv holati ranglari (ro'yxat va profil sarlavhasi) */
export const STATUS_TONE: Record<StudentStatusValue, 'success' | 'info' | 'primary' | 'neutral'> = {
  ACTIVE: 'success',
  TRIAL: 'info',
  GRADUATED: 'primary',
  ARCHIVED: 'neutral',
};
