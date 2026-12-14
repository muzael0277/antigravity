/**
 * Rollar matritsasi (bo'lim × amal): sof funksiyalar.
 * Bazaga murojaat yo'q: serverda, klient komponentda va `node --test` da ishlaydi,
 * shuning uchun `@/` va '@prisma/client' importlari yo'q.
 *
 * Standart matritsalar eski `ROLE_PERMISSIONS` jadvalidan (pastda) hosil qilinadi va
 * yangilanishdan oldingi kirish huquqlarini aynan takrorlaydi. Markaz admini
 * xodim rollari (MANAGER, RECEPTION, MARKETER, ACCOUNTANT, TEACHER) matritsasini
 * o'zgartirishi va o'z rollarini (CustomRole) yaratishi mumkin. ADMIN har doim to'liq,
 * STUDENT va PARENT portal rollari o'zgarmaydi.
 */

export type RoleName =
  | 'ADMIN'
  | 'MANAGER'
  | 'RECEPTION'
  | 'MARKETER'
  | 'ACCOUNTANT'
  | 'TEACHER'
  | 'STUDENT'
  | 'PARENT';

export const ALL_ROLES: RoleName[] = [
  'ADMIN',
  'MANAGER',
  'RECEPTION',
  'MARKETER',
  'ACCOUNTANT',
  'TEACHER',
  'STUDENT',
  'PARENT',
];

/** Matritsasi tahrirlanadigan o'rnatilgan xodim rollari */
export const EDITABLE_ROLES: RoleName[] = ['MANAGER', 'RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER'];

export const ROLE_LABELS: Record<RoleName, string> = {
  ADMIN: 'Admin (egasi)',
  MANAGER: 'Menejer',
  RECEPTION: 'Qabulxona',
  MARKETER: 'Marketolog',
  ACCOUNTANT: 'Buxgalter',
  TEACHER: "O'qituvchi",
  STUDENT: "O'quvchi",
  PARENT: 'Ota-ona',
};

export const ACTIONS = ['view', 'create', 'edit', 'archive'] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_LABELS: Record<Action, string> = {
  view: "Ko'rish",
  create: "Qo'shish",
  edit: 'Tahrirlash',
  archive: 'Arxivlash',
};

export interface SectionDef {
  key: string;
  label: string;
  /** Bu bo'limda ma'noga ega amallar (qolganlari matritsada "—") */
  actions: readonly Action[];
  /** Har bir amal nimani anglatishi (UI izohi) */
  hint?: string;
}

const ALL4 = ACTIONS;

export const SECTIONS = [
  { key: 'leads', label: 'Lidlar', actions: ALL4 },
  { key: 'students', label: "O'quvchilar va ota-onalar", actions: ALL4, hint: 'Arxivlash = faolsizlantirish' },
  { key: 'staff', label: 'Xodimlar', actions: ALL4, hint: 'Arxivlash = faolsizlantirish' },
  { key: 'groups', label: 'Guruhlar', actions: ALL4, hint: "Tahrirlash guruhga qo'shish/chiqarishni ham o'z ichiga oladi" },
  { key: 'courses', label: 'Kurslar va xonalar', actions: ALL4 },
  { key: 'attendance', label: 'Davomat', actions: ['view', 'create'], hint: "Qo'shish = davomat belgilash" },
  { key: 'finance', label: "Moliya (to'lov, xarajat, hisob)", actions: ALL4, hint: "Arxivlash = o'chirish, bekor qilish" },
  { key: 'debtors', label: 'Qarzdorlar', actions: ['view', 'edit'], hint: 'Tahrirlash = holat va izoh' },
  { key: 'salaries', label: 'Ish haqi', actions: ALL4, hint: "Ko'rish = butun vedomost; o'qituvchi o'z qatorini doim ko'radi" },
  { key: 'messages', label: 'Xabarlar (SMS)', actions: ALL4, hint: "Qo'shish = yuborish, Tahrirlash = shablonlar" },
  { key: 'tests', label: 'Vazifalar va testlar', actions: ALL4 },
  { key: 'kpi', label: 'KPI', actions: ['view', 'create'] },
  { key: 'orders', label: 'Buyruqlar', actions: ALL4 },
  { key: 'chat', label: 'Ichki chat', actions: ['view', 'create'] },
  { key: 'reports', label: 'Eksport va import (Excel)', actions: ['view', 'create'], hint: "Ko'rish = eksport, Qo'shish = import" },
  { key: 'branches', label: 'Filiallar', actions: ALL4 },
  { key: 'ai', label: 'AI yordamchi', actions: ['view'] },
  { key: 'aiChat', label: 'AI chat (kontent)', actions: ALL4 },
  { key: 'settings', label: 'Markaz sozlamalari', actions: ['edit'], hint: "Telegram bot, SMS provayder, hisob-kitob, avtomatik xabarlar" },
  { key: 'audit', label: 'Faollik tarixi', actions: ['view'] },
] as const satisfies readonly SectionDef[];

export type Section = (typeof SECTIONS)[number]['key'];

export const SECTION_KEYS: Section[] = SECTIONS.map((s) => s.key);

/** Saqlanadigan matritsa: bo'lim → ruxsat etilgan amallar */
export type Matrix = Partial<Record<Section, Action[]>>;

// ---------------------------------------------------------------------------
// Eski (o'zgarmas) huquqlar jadvali: standart matritsalar shundan hosil bo'ladi
// ---------------------------------------------------------------------------

export type Permission =
  | 'center:manage'
  | 'branches:manage'
  | 'users:view'
  | 'users:create'
  | 'leads:view'
  | 'leads:manage'
  | 'groups:view'
  | 'groups:manage'
  | 'attendance:mark'
  | 'finance:view'
  | 'finance:manage'
  | 'kpi:view'
  | 'kpi:manage'
  | 'orders:view'
  | 'orders:manage'
  | 'chat:use'
  | 'assignments:view'
  | 'assignments:manage'
  | 'ai:use'
  | 'messages:send'
  | 'student:portal'
  | 'parent:portal';

export const ROLE_PERMISSIONS: Record<RoleName, Permission[]> = {
  ADMIN: [
    'center:manage',
    'branches:manage',
    'users:view',
    'users:create',
    'leads:view',
    'leads:manage',
    'groups:view',
    'groups:manage',
    'attendance:mark',
    'finance:view',
    'finance:manage',
    'kpi:view',
    'kpi:manage',
    'orders:view',
    'orders:manage',
    'chat:use',
    'assignments:view',
    'assignments:manage',
    'ai:use',
    'messages:send',
  ],
  MANAGER: [
    'branches:manage',
    'users:view',
    'users:create',
    'leads:view',
    'leads:manage',
    'groups:view',
    'groups:manage',
    'attendance:mark',
    'finance:view',
    'finance:manage',
    'kpi:view',
    'kpi:manage',
    'orders:view',
    'orders:manage',
    'chat:use',
    'assignments:view',
    'assignments:manage',
    'ai:use',
    'messages:send',
  ],
  RECEPTION: [
    'users:view',
    'users:create',
    'leads:view',
    'leads:manage',
    'groups:view',
    'groups:manage',
    'finance:view',
    'finance:manage',
    'kpi:view',
    'orders:view',
    'chat:use',
    'ai:use',
    'messages:send',
  ],
  MARKETER: ['leads:view', 'leads:manage', 'kpi:view', 'orders:view', 'chat:use', 'ai:use'],
  ACCOUNTANT: ['users:view', 'finance:view', 'finance:manage', 'kpi:view', 'orders:view', 'chat:use', 'ai:use'],
  TEACHER: [
    'groups:view',
    'attendance:mark',
    'kpi:view',
    'orders:view',
    'chat:use',
    'assignments:view',
    'assignments:manage',
    'ai:use',
  ],
  STUDENT: ['student:portal', 'assignments:view'],
  PARENT: ['parent:portal', 'assignments:view'],
};

/** Eski jadval bo'yicha (markaz matritsasisiz) huquq */
export function legacyHasPermission(role: string, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role as RoleName]?.includes(permission) ?? false;
}

const W: Action[] = ['create', 'edit', 'archive'];

/**
 * Eski huquqdan standart matritsa. Har bir katak avval API'da qaysi tekshiruv
 * bo'lganini aynan takrorlaydi (masalan Kurslar sahifasi `groups:manage`,
 * Ish haqi `salary.ts` dagi rollar, AI chat ADMIN + MARKETER, sozlamalar faqat ADMIN).
 */
function deriveDefault(role: RoleName): Matrix {
  const p = (perm: Permission) => legacyHasPermission(role, perm);
  const m: Matrix = {};
  const set = (section: Section, actions: Action[], on: boolean) => {
    if (!on) return;
    m[section] = [...new Set([...(m[section] ?? []), ...actions])];
  };
  const staff = role !== 'STUDENT' && role !== 'PARENT';

  set('leads', ['view'], p('leads:view'));
  set('leads', W, p('leads:manage'));
  set('students', ['view'], p('users:view'));
  set('students', W, p('users:create'));
  set('staff', ['view'], p('users:view'));
  // Qabulxonada `users:create` bor, lekin faqat o'quvchi/ota-ona qo'sha olardi
  set('staff', W, p('users:create') && (role === 'ADMIN' || role === 'MANAGER'));
  set('groups', ['view'], p('groups:view'));
  set('groups', W, p('groups:manage'));
  set('courses', ['view', ...W], p('groups:manage'));
  set('attendance', ['view', 'create'], p('attendance:mark'));
  set('finance', ['view'], p('finance:view'));
  set('finance', W, p('finance:manage'));
  set('debtors', ['view'], p('finance:view'));
  set('debtors', ['edit'], p('finance:manage'));
  // salary.ts: boshqarish ADMIN/MANAGER/ACCOUNTANT, ko'rish yana RECEPTION
  set('salaries', ['view'], ['ADMIN', 'MANAGER', 'ACCOUNTANT', 'RECEPTION'].includes(role));
  set('salaries', W, ['ADMIN', 'MANAGER', 'ACCOUNTANT'].includes(role));
  set('messages', ['view', ...W], p('messages:send'));
  set('tests', ['view'], p('assignments:view'));
  set('tests', W, p('assignments:manage'));
  set('kpi', ['view'], p('kpi:view'));
  set('kpi', ['create'], p('kpi:manage'));
  set('orders', ['view'], p('orders:view'));
  set('orders', W, p('orders:manage'));
  set('chat', ['view', 'create'], p('chat:use'));
  set('reports', ['view', 'create'], staff);
  set('branches', ['view', ...W], p('branches:manage'));
  set('ai', ['view'], p('ai:use'));
  set('aiChat', ['view', ...W], role === 'ADMIN' || role === 'MARKETER');
  set('settings', ['edit'], role === 'ADMIN');
  set('audit', ['view'], role === 'ADMIN');
  return m;
}

const DEFAULTS: Record<RoleName, Matrix> = Object.fromEntries(
  ALL_ROLES.map((r) => [r, deriveDefault(r)])
) as Record<RoleName, Matrix>;

export function defaultMatrix(role: string): Matrix {
  const m = DEFAULTS[role as RoleName];
  return m ? cloneMatrix(m) : {};
}

export function fullMatrix(): Matrix {
  const m: Matrix = {};
  for (const s of SECTIONS) m[s.key] = [...s.actions];
  return m;
}

export function emptyMatrix(): Matrix {
  return {};
}

export function cloneMatrix(m: Matrix): Matrix {
  const out: Matrix = {};
  for (const k of SECTION_KEYS) if (m[k]) out[k] = [...m[k]!];
  return out;
}

export function isSection(value: unknown): value is Section {
  return typeof value === 'string' && (SECTION_KEYS as string[]).includes(value);
}

export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}

function sectionDef(key: Section) {
  return SECTIONS.find((s) => s.key === key)!;
}

/**
 * Klientdan yoki bazadan kelgan JSON'ni tozalaydi: faqat ma'lum bo'lim va shu
 * bo'limda ma'noga ega amallar qoladi. Yozish amallari bo'lsa "Ko'rish" ham qo'shiladi
 * (ko'rmasdan tahrirlash yo'q). Noto'g'ri tuzilma → bo'sh matritsa.
 */
export function sanitizeMatrix(input: unknown): Matrix {
  const out: Matrix = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!isSection(key) || !Array.isArray(value)) continue;
    const allowed = sectionDef(key).actions as readonly Action[];
    const acts = ACTIONS.filter((a) => allowed.includes(a) && value.includes(a));
    if (acts.length && allowed.includes('view') && !acts.includes('view')) acts.unshift('view');
    out[key] = acts;
  }
  return out;
}

/**
 * O'rnatilgan rol uchun saqlangan matritsa: saqlangan bo'limlar o'z qiymatini oladi,
 * saqlanmagan (keyin qo'shilgan) bo'limlar standart qiymatda qoladi.
 */
export function resolveBuiltinMatrix(role: string, stored: unknown): Matrix {
  const base = defaultMatrix(role);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return base;
  const clean = sanitizeMatrix(stored);
  const raw = stored as Record<string, unknown>;
  for (const key of SECTION_KEYS) {
    if (key in raw) {
      if (clean[key]?.length) base[key] = clean[key];
      else delete base[key];
    }
  }
  return base;
}

/** Saqlash uchun: har bir bo'lim kaliti aniq (bo'sh massiv = yopiq) */
export function toStoredMatrix(m: Matrix): Record<Section, Action[]> {
  const clean = sanitizeMatrix(m);
  const out = {} as Record<Section, Action[]>;
  for (const k of SECTION_KEYS) out[k] = clean[k] ?? [];
  return out;
}

export function allows(m: Matrix | null | undefined, section: Section, action: Action): boolean {
  return !!m && (m[section]?.includes(action) ?? false);
}

/** Bo'limda biror yozish amali bormi */
export function canWriteAny(m: Matrix | null | undefined, section: Section): boolean {
  return allows(m, section, 'create') || allows(m, section, 'edit') || allows(m, section, 'archive');
}

/** Ikki matritsa farqi (faollik tarixi uchun): qo'shilgan va olingan kataklar */
export function matrixChanges(before: Matrix, after: Matrix): { added: string[]; removed: string[] } {
  const added: string[] = [];
  const removed: string[] = [];
  for (const s of SECTIONS) {
    for (const a of s.actions as readonly Action[]) {
      const was = allows(before, s.key, a);
      const now = allows(after, s.key, a);
      if (!was && now) added.push(`${s.key}.${a}`);
      if (was && !now) removed.push(`${s.key}.${a}`);
    }
  }
  return { added, removed };
}

export function isStaffRole(role: string): boolean {
  return role !== 'STUDENT' && role !== 'PARENT';
}

/** Foydalanuvchiga maxsus rol biriktirish mumkinmi (faqat xodim, ADMIN emas) */
export function canHaveCustomRole(role: string): boolean {
  return (EDITABLE_ROLES as string[]).includes(role);
}

/** Qaysi bo'lim foydalanuvchi turiga tegishli */
export function userSection(role: string): 'students' | 'staff' {
  return role === 'STUDENT' || role === 'PARENT' ? 'students' : 'staff';
}

/**
 * Foydalanuvchi qo'sha/o'zgartira oladigan rollar.
 * Asos: eski ierarxiya (ADMIN hammasini, MANAGER ADMIN/MANAGER'dan boshqasini,
 * RECEPTION faqat o'quvchi/ota-onani). Matritsa buni toraytiradi: o'quvchi/ota-ona
 * uchun `students.<action>`, xodim uchun `staff.<action>` kerak. Matritsada xodim
 * huquqi berilgan oddiy xodim (masalan, Qabulxona) MANAGER/ADMIN'dan pastdagi
 * xodim rollarini oladi; ADMIN rolini faqat ADMIN beradi.
 */
export function manageableRoles(baseRole: string, m: Matrix, action: Action): RoleName[] {
  let base: RoleName[];
  if (baseRole === 'ADMIN') base = [...ALL_ROLES.filter((r) => r !== 'ADMIN'), 'ADMIN'];
  else if (baseRole === 'MANAGER') base = ['RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER', 'STUDENT', 'PARENT'];
  else if (baseRole === 'RECEPTION') base = ['STUDENT', 'PARENT'];
  else base = [];
  if (baseRole !== 'ADMIN' && baseRole !== 'MANAGER' && isStaffRole(baseRole)) {
    if (allows(m, 'staff', action)) base.push('RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER');
    if (allows(m, 'students', action)) base.push('STUDENT', 'PARENT');
  }
  return [...new Set(base)].filter((r) => allows(m, userSection(r), action));
}
