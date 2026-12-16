import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  HELP_ARTICLES,
  HELP_CATEGORIES,
  TOURS,
  articlesFor,
  audienceOf,
  searchArticles,
  tourFor,
  tourStorageKey,
} from './help-content.ts';
import { defaultMatrix } from './access-core.ts';

const ids = (list: { id: string }[]) => list.map((a) => a.id);

test('maqola id lari takrorlanmaydi, kategoriyasi mavjud', () => {
  const seen = new Set<string>();
  const cats = new Set<string>(HELP_CATEGORIES.map((c) => c.key));
  for (const a of HELP_ARTICLES) {
    assert.ok(!seen.has(a.id), `takror id: ${a.id}`);
    seen.add(a.id);
    assert.ok(cats.has(a.category), `noma'lum kategoriya: ${a.id}`);
    assert.ok(a.steps.length > 0, `qadamsiz: ${a.id}`);
    assert.ok(a.roles.length > 0, `rolsiz: ${a.id}`);
  }
});

test('havolalar mavjud dashboard sahifalariga olib boradi', () => {
  const root = join(import.meta.dirname, '..', 'app');
  const hrefs = new Set<string>();
  for (const a of HELP_ARTICLES) if (a.link) hrefs.add(a.link.href);
  for (const steps of Object.values(TOURS)) for (const s of steps) if (s.link) hrefs.add(s.link.href);
  for (const href of hrefs) {
    assert.ok(href.startsWith('/dashboard'), href);
    assert.ok(existsSync(join(root, href, 'page.tsx')), `sahifa yo'q: ${href}`);
  }
});

test('audienceOf: rol → auditoriya', () => {
  assert.equal(audienceOf('ADMIN'), 'owner');
  assert.equal(audienceOf('MANAGER'), 'staff');
  assert.equal(audienceOf('ACCOUNTANT'), 'staff');
  assert.equal(audienceOf('TEACHER'), 'teacher');
  assert.equal(audienceOf('STUDENT'), 'student');
  assert.equal(audienceOf('PARENT'), 'parent');
});

test("markaz egasi o'zining barcha maqolalarini ko'radi (matritsasiz ham)", () => {
  const list = ids(articlesFor('ADMIN', null));
  for (const id of ['register', 'center-bot', 'login-link', 'payment', 'plan', 'roles', 'groups']) {
    assert.ok(list.includes(id), id);
  }
  assert.ok(!list.includes('student-portal'));
});

test("xodim faqat huquqi bor bo'lim maqolalarini ko'radi", () => {
  const marketer = ids(articlesFor('MARKETER', defaultMatrix('MARKETER')));
  assert.ok(marketer.includes('leads'));
  assert.ok(!marketer.includes('payment'), "marketolog to'lov olmaydi");
  assert.ok(!marketer.includes('center-bot'), 'bot faqat egasi uchun');

  const accountant = ids(articlesFor('ACCOUNTANT', defaultMatrix('ACCOUNTANT')));
  assert.ok(accountant.includes('payment'));
  assert.ok(accountant.includes('printer'));
  assert.ok(!accountant.includes('leads'));

  // Huquq olib qo'yilsa, maqola ham yo'qoladi
  assert.ok(!ids(articlesFor('RECEPTION', {})).includes('payment'));
});

test("o'qituvchi, o'quvchi, ota-ona o'z maqolalarini ko'radi", () => {
  const teacher = ids(articlesFor('TEACHER', defaultMatrix('TEACHER')));
  assert.ok(teacher.includes('attendance'));
  assert.ok(teacher.includes('teacher-home'));
  assert.ok(!teacher.includes('payment'));

  const student = ids(articlesFor('STUDENT', defaultMatrix('STUDENT')));
  assert.ok(student.includes('student-portal'));
  assert.ok(student.includes('my-telegram'));
  assert.ok(!student.includes('attendance'));

  const parent = ids(articlesFor('PARENT', defaultMatrix('PARENT')));
  assert.ok(parent.includes('parent-portal'));
  assert.ok(!parent.includes('student-portal'));
});

test("ko'rsatma: egasi to'liq, xodimda huquqsiz qadam tushadi", () => {
  assert.equal(tourFor('ADMIN', null).length, TOURS.owner.length);
  const marketer = tourFor('MARKETER', defaultMatrix('MARKETER')).map((s) => s.title);
  assert.ok(marketer.includes('Yangi murojaatlar'));
  assert.ok(!marketer.includes("To'lov va chek"));
  for (const role of ['ADMIN', 'MANAGER', 'TEACHER', 'STUDENT', 'PARENT']) {
    const steps = tourFor(role, defaultMatrix(role));
    assert.ok(steps.length >= 3, role);
    assert.equal(steps.at(-1)?.link?.href, '/dashboard/help', `${role}: oxirgi qadam Yordamga olib boradi`);
  }
});

test("qidiruv: barcha so'zlar, apostrof turlari farq qilmaydi", () => {
  const all = articlesFor('ADMIN', null);
  assert.deepEqual(ids(searchArticles(all, '')), ids(all));
  assert.ok(ids(searchArticles(all, 'chek')).includes('payment'));
  assert.ok(ids(searchArticles(all, 'To‘lov qabul')).includes('payment'));
  assert.ok(ids(searchArticles(all, 'BOTFATHER')).includes('center-bot'));
  assert.equal(searchArticles(all, 'qwertyzzz').length, 0);
});

test("ko'rsatma kaliti foydalanuvchiga bog'liq", () => {
  assert.notEqual(tourStorageKey('a'), tourStorageKey('b'));
  assert.match(tourStorageKey('u1'), /u1$/);
});
