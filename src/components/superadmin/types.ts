export type CenterStatus = 'ACTIVE' | 'BLOCKED' | 'DELETE_PENDING' | 'DELETE_READY';

export interface CenterRow {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  address: string | null;
  createdAt: string;
  plan: string;
  planKey: string;
  planSource: string;
  planUntil: string | null;
  status: CenterStatus;
  blockedReason: string | null;
  deleteAfter: string | null;
  lastActive: string | null;
  inactiveDays: number;
  inactive: boolean;
  users: number;
  students: number;
  staff: number;
  owner: { fullName: string; phone: string | null; email: string | null } | null;
  protected: boolean;
}

export interface PlatformLogRow {
  id: string;
  actorName: string | null;
  action: string;
  centerName: string | null;
  summary: string;
  createdAt: string;
}

export const STATUS_LABEL: Record<CenterStatus, string> = {
  ACTIVE: 'Faol',
  BLOCKED: 'Bloklangan',
  DELETE_PENDING: "O'chirishga qo'yilgan",
  DELETE_READY: "O'chirishga tayyor",
};

export const STATUS_TONE = {
  ACTIVE: 'success',
  BLOCKED: 'warning',
  DELETE_PENDING: 'danger',
  DELETE_READY: 'danger',
} as const;

export const dateTime = (s: string | null) =>
  s
    ? new Date(s).toLocaleString('ru-RU', {
        timeZone: 'Asia/Tashkent',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
export const dateOnly = (s: string | null) =>
  s ? new Date(s).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }) : '—';
