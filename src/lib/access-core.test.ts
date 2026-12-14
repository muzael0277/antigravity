import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_ROLES,
  EDITABLE_ROLES,
  ROLE_PERMISSIONS,
  SECTIONS,
  type Matrix,
  allows,
  canWriteAny,
  defaultMatrix,
  fullMatrix,
  legacyHasPermission,
  manageableRoles,
  matrixChanges,
  resolveBuiltinMatrix,
  sanitizeMatrix,
  toStoredMatrix,
} from './access-core.ts';

test('standart matritsa eski huquqlar jadvalini aynan takrorlaydi', () => {
  for (const role of ALL_ROLES) {
    const m = defaultMatrix(role);
    const p = (perm: Parameters<typeof legacyHasPermission>[1]) => ROLE_PERMISSIONS[role].includes(perm);
    assert.equal(allows(m, 'leads', 'view'), p('leads:view'), `${role} leads.view`);
    assert.equal(allows(m, 'leads', 'create'), p('leads:manage'), `${role} leads.create`);
    assert.equal(allows(m, 'students', 'view'), p('users:view'), `${role} students.view`);
    assert.equal(allows(m, 'students', 'create'), p('users:create'), `${role} students.create`);
    assert.equal(allows(m, 'groups', 'view'), p('groups:view'), `${role} groups.view`);
    assert.equal(allows(m, 'groups', 'edit'), p('groups:manage'), `${role} groups.edit`);
    assert.equal(allows(m, 'courses', 'create'), p('groups:manage'), `${role} courses.create`);
    assert.equal(allows(m, 'attendance', 'create'), p('attendance:mark'), `${role} attendance.create`);
    assert.equal(allows(m, 'finance', 'view'), p('finance:view'), `${role} finance.view`);
    assert.equal(allows(m, 'finance', 'archive'), p('finance:manage'), `${role} finance.archive`);
    assert.equal(allows(m, 'debtors', 'edit'), p('finance:manage'), `${role} debtors.edit`);
    assert.equal(allows(m, 'messages', 'create'), p('messages:send'), `${role} messages.create`);
    assert.equal(allows(m, 'tests', 'view'), p('assignments:view'), `${role} tests.view`);
    assert.equal(allows(m, 'tests', 'edit'), p('assignments:manage'), `${role} tests.edit`);
    assert.equal(allows(m, 'kpi', 'view'), p('kpi:view'), `${role} kpi.view`);
    assert.equal(allows(m, 'kpi', 'create'), p('kpi:manage'), `${role} kpi.create`);
    assert.equal(allows(m, 'orders', 'view'), p('orders:view'), `${role} orders.view`);
    assert.equal(allows(m, 'orders', 'edit'), p('orders:manage'), `${role} orders.edit`);
    assert.equal(allows(m, 'chat', 'create'), p('chat:use'), `${role} chat.create`);
    assert.equal(allows(m, 'branches', 'edit'), p('branches:manage'), `${role} branches.edit`);
    assert.equal(allows(m, 'ai', 'view'), p('ai:use'), `${role} ai.view`);
  }
});

test('alohida qoidalar: ish haqi, AI chat, sozlamalar, faollik tarixi, xodimlar', () => {
  assert.ok(allows(defaultMatrix('RECEPTION'), 'salaries', 'view'));
  assert.ok(!canWriteAny(defaultMatrix('RECEPTION'), 'salaries'));
  assert.ok(allows(defaultMatrix('ACCOUNTANT'), 'salaries', 'create'));
  assert.ok(!allows(defaultMatrix('TEACHER'), 'salaries', 'view'));
  assert.ok(allows(defaultMatrix('MARKETER'), 'aiChat', 'edit'));
  assert.ok(!allows(defaultMatrix('MANAGER'), 'aiChat', 'view'));
  for (const r of EDITABLE_ROLES) {
    assert.ok(!allows(defaultMatrix(r), 'settings', 'edit'), `${r} settings`);
    assert.ok(!allows(defaultMatrix(r), 'audit', 'view'), `${r} audit`);
  }
  assert.ok(allows(defaultMatrix('RECEPTION'), 'students', 'create'));
  assert.ok(!allows(defaultMatrix('RECEPTION'), 'staff', 'create'));
  assert.ok(allows(defaultMatrix('MANAGER'), 'staff', 'create'));
  for (const r of ['STUDENT', 'PARENT']) {
    assert.ok(!allows(defaultMatrix(r), 'settings', 'edit'), r);
    assert.ok(!allows(defaultMatrix(r), 'reports', 'view'), r);
    assert.ok(!canWriteAny(defaultMatrix(r), 'students'), r);
  }
  assert.deepEqual(defaultMatrix('ADMIN'), fullMatrix());
});

test('manageableRoles: eski ierarxiya standart matritsada saqlanadi', () => {
  const sorted = (a: string[]) => [...a].sort();
  assert.deepEqual(
    sorted(manageableRoles('ADMIN', defaultMatrix('ADMIN'), 'create')),
    sorted([...ALL_ROLES])
  );
  assert.deepEqual(
    sorted(manageableRoles('MANAGER', defaultMatrix('MANAGER'), 'create')),
    sorted(['RECEPTION', 'MARKETER', 'ACCOUNTANT', 'TEACHER', 'STUDENT', 'PARENT'])
  );
  assert.deepEqual(sorted(manageableRoles('RECEPTION', defaultMatrix('RECEPTION'), 'create')), ['PARENT', 'STUDENT']);
  assert.deepEqual(manageableRoles('TEACHER', defaultMatrix('TEACHER'), 'create'), []);
  assert.deepEqual(manageableRoles('STUDENT', defaultMatrix('STUDENT'), 'create'), []);
});

test('manageableRoles: matritsa huquqni toraytiradi va kengaytiradi', () => {
  const noStaff: Matrix = { ...defaultMatrix('MANAGER'), staff: ['view'] };
  assert.deepEqual(manageableRoles('MANAGER', noStaff, 'create').sort(), ['PARENT', 'STUDENT']);
  const accountantPlus: Matrix = { ...defaultMatrix('ACCOUNTANT'), staff: ['view', 'create'] };
  const res = manageableRoles('ACCOUNTANT', accountantPlus, 'create');
  assert.ok(res.includes('TEACHER'));
  assert.ok(!res.includes('MANAGER'));
  assert.ok(!res.includes('ADMIN'));
  assert.ok(!res.includes('STUDENT'));
});

test('sanitizeMatrix: noma\'lum bo\'lim/amal tashlanadi, yozishda ko\'rish qo\'shiladi', () => {
  const m = sanitizeMatrix({
    leads: ['edit', 'fly'],
    nope: ['view'],
    attendance: ['archive', 'create'],
    settings: ['view', 'edit'],
    groups: 'view',
  });
  assert.deepEqual(m.leads, ['view', 'edit']);
  assert.deepEqual(m.attendance, ['view', 'create']);
  assert.deepEqual(m.settings, ['edit']);
  assert.equal('nope' in m, false);
  assert.equal('groups' in m, false);
  assert.deepEqual(sanitizeMatrix(null), {});
  assert.deepEqual(sanitizeMatrix(['leads']), {});
});

test('resolveBuiltinMatrix: saqlanmagan bo\'lim standartda qoladi, bo\'sh massiv yopadi', () => {
  const m = resolveBuiltinMatrix('MANAGER', { finance: ['view'], leads: [] });
  assert.deepEqual(m.finance, ['view']);
  assert.equal(allows(m, 'leads', 'view'), false);
  assert.deepEqual(m.groups, defaultMatrix('MANAGER').groups);
  assert.deepEqual(resolveBuiltinMatrix('MANAGER', null), defaultMatrix('MANAGER'));
  // To'liq saqlangan matritsa qayta o'qilganda o'zgarmaydi
  const stored = toStoredMatrix(defaultMatrix('TEACHER'));
  assert.equal(Object.keys(stored).length, SECTIONS.length);
  assert.deepEqual(resolveBuiltinMatrix('TEACHER', stored), defaultMatrix('TEACHER'));
});

test('matrixChanges', () => {
  const before = defaultMatrix('MANAGER');
  const after = { ...before, finance: ['view'] } as Matrix;
  const { added, removed } = matrixChanges(before, after);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, ['finance.create', 'finance.edit', 'finance.archive']);
});

test('defaultMatrix nusxa qaytaradi (keshni buzib bo\'lmaydi)', () => {
  const a = defaultMatrix('MANAGER');
  a.leads = [];
  assert.ok(allows(defaultMatrix('MANAGER'), 'leads', 'view'));
});
