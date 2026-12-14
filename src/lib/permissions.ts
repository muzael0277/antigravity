import { Role } from '@prisma/client';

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

// Har bir rolning ruxsatlari jadvali
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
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
  MARKETER: [
    'leads:view',
    'leads:manage',
    'kpi:view',
    'orders:view',
    'chat:use',
    'ai:use',
  ],
  ACCOUNTANT: [
    'users:view',
    'finance:view',
    'finance:manage',
    'kpi:view',
    'orders:view',
    'chat:use',
    'ai:use',
  ],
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

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

// Qabulxona (RECEPTION) faqat o'quvchi, ota-ona va o'qituvchi qo'sha oladi;
// ADMIN esa istalgan rolni qo'sha oladi.
export function getCreatableRoles(actorRole: Role): Role[] {
  if (actorRole === 'ADMIN') {
    return [
      'MANAGER',
      'RECEPTION',
      'MARKETER',
      'ACCOUNTANT',
      'TEACHER',
      'STUDENT',
      'PARENT',
      'ADMIN',
    ];
  }
  if (actorRole === 'MANAGER') {
    return ['RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER', 'STUDENT', 'PARENT'];
  }
  if (actorRole === 'RECEPTION') {
    return ['STUDENT', 'PARENT'];
  }
  return [];
}
