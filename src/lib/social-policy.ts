import type { Role } from '@prisma/client';
import { type Matrix, allows, defaultMatrix } from './access-core';

/**
 * AI agent qaysi funksiyalarni chaqira olishi (rolga qarab).
 * Bu yerda faqat ruxsat ro'yxati bor. Har bir funksiya ichida ham ma'lumot
 * shaxsga (yoki rolga) cheklanadi: model buni o'zgartira olmaydi.
 *
 * ulanmagan (null) odam: funksiya yo'q, faqat umumiy markaz ma'lumoti (prompt'da).
 */
export function toolNamesFor(role: Role | null, matrix?: Matrix | null): string[] {
  if (!role) return [];
  // Markazning rollar matritsasi berilsa shu, aks holda standart huquqlar
  const m = matrix ?? defaultMatrix(role);
  const names: string[] = [];
  switch (role) {
    case 'STUDENT':
      names.push('get_my_schedule', 'get_my_attendance', 'get_my_assignments', 'get_my_payments');
      break;
    case 'PARENT':
      names.push('get_my_children', 'get_child_info');
      break;
    case 'TEACHER':
      names.push('get_my_groups', 'get_group_students', 'get_group_attendance', 'get_my_salary_kpi');
      break;
    default:
      break;
  }
  if (role !== 'STUDENT' && role !== 'PARENT' && allows(m, 'groups', 'view') && role !== 'TEACHER') {
    names.push('get_all_groups');
  }
  if (allows(m, 'finance', 'view')) names.push('get_finance_summary', 'get_recent_payments');
  if (allows(m, 'leads', 'view')) names.push('get_leads_summary');
  if (allows(m, 'staff', 'view')) names.push('get_staff_list');
  if (allows(m, 'students', 'view')) names.push('search_students');
  return names;
}

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Markaz egasi (admin)',
  MANAGER: 'Filial menejeri',
  RECEPTION: 'Qabulxona xodimi',
  MARKETER: 'Marketolog',
  ACCOUNTANT: 'Buxgalter',
  TEACHER: "O'qituvchi",
  STUDENT: "O'quvchi",
  PARENT: 'Ota-ona',
};
