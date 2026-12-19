import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_LABEL_MAX,
  DEFAULT_METHOD,
  DEFAULT_PURPOSE,
  METHOD_LABELS,
  PAYMENT_METHODS,
  PAYMENT_PURPOSES,
  PURPOSE_LABELS,
  cleanMethodLabel,
  creditsTuition,
  isPaymentMethod,
  isPaymentPurpose,
  methodDisplay,
  methodNotice,
  methodReportKey,
  methodsDisplay,
  methodsNotice,
  purposeDisplay,
} from './payment-methods.ts';

test("methodReportKey: o'zi yozgan nom bo'lsa shu, aks holda eski enum kaliti", () => {
  assert.equal(methodReportKey('CASH'), 'CASH');
  assert.equal(methodReportKey('UZUM', null), 'UZUM');
  assert.equal(methodReportKey('OTHER', '  Humo   karta '), 'Humo karta');
  assert.equal(methodReportKey('OTHER', '   '), 'OTHER');
  assert.equal(methodReportKey('OTHER', undefined), 'OTHER');
});

test("katalog: har bir usul va maqsadning nomi bor, standartlar ro'yxatda", () => {
  for (const m of PAYMENT_METHODS) assert.ok(METHOD_LABELS[m], m);
  for (const p of PAYMENT_PURPOSES) assert.ok(PURPOSE_LABELS[p], p);
  assert.ok(PAYMENT_METHODS.includes(DEFAULT_METHOD));
  assert.ok(PAYMENT_PURPOSES.includes(DEFAULT_PURPOSE));
  assert.equal(DEFAULT_METHOD, 'CASH');
  assert.equal(DEFAULT_PURPOSE, 'TUITION');
});

test("Uzum va Boshqa usullari qo'shilgan, eski usullar saqlangan", () => {
  for (const m of ['CASH', 'CARD', 'PAYME', 'CLICK', 'TRANSFER']) assert.ok(isPaymentMethod(m), m);
  assert.ok(isPaymentMethod('UZUM'));
  assert.ok(isPaymentMethod('OTHER'));
  assert.equal(METHOD_LABELS.UZUM, 'Uzum');
});

test('isPaymentMethod / isPaymentPurpose: faqat katalogdagi qiymatlar', () => {
  assert.equal(isPaymentMethod('cash'), false);
  assert.equal(isPaymentMethod(''), false);
  assert.equal(isPaymentMethod(null), false);
  assert.equal(isPaymentMethod(5), false);
  assert.equal(isPaymentPurpose('BOOKS'), true);
  assert.equal(isPaymentPurpose('books'), false);
  assert.equal(isPaymentPurpose(undefined), false);
});

test("cleanMethodLabel: bo'shliqlar yig'iladi, uzunlik chegaralanadi", () => {
  assert.equal(cleanMethodLabel('  Humo   karta '), 'Humo karta');
  assert.equal(cleanMethodLabel(''), null);
  assert.equal(cleanMethodLabel('   '), null);
  assert.equal(cleanMethodLabel(null), null);
  const long = 'x'.repeat(100);
  assert.equal(cleanMethodLabel(long)?.length, CUSTOM_LABEL_MAX);
});

test("methodDisplay: o'z nomi bo'lsa shu, bo'lmasa katalog nomi, noma'lum usul o'zi", () => {
  assert.equal(methodDisplay('CASH'), 'Naqd');
  assert.equal(methodDisplay('OTHER', 'Apelsin'), 'Apelsin');
  assert.equal(methodDisplay('OTHER'), 'Boshqa');
  assert.equal(methodDisplay('OTHER', '  '), 'Boshqa');
  assert.equal(methodDisplay('LEGACY_X'), 'LEGACY_X');
  // Orqaga qaytarilgan (eski kod uchun) qatorda ham o'z nomi saqlanadi
  assert.equal(methodDisplay('TRANSFER', 'Uzum'), 'Uzum');
});

test('methodNotice: Telegram matni uchun', () => {
  assert.equal(methodNotice('CASH'), 'naqd');
  assert.equal(methodNotice('TRANSFER'), "o'tkazma");
  assert.equal(methodNotice('UZUM'), 'Uzum');
  assert.equal(methodNotice('OTHER', 'Humo'), 'Humo');
  assert.equal(methodNotice('OTHER'), 'boshqa usul');
});

test("methodsDisplay: jadval uchun bosh harfli nomlar, takrorlar bir marta", () => {
  assert.equal(methodsDisplay([{ method: 'CASH' }, { method: 'UZUM' }, { method: 'CASH' }]), 'Naqd + Uzum');
  assert.equal(methodsDisplay([{ method: 'OTHER', methodLabel: 'Humo' }]), 'Humo');
  assert.equal(methodsDisplay([]), '');
});

test("methodsNotice: bo'lingan to'lov matni, takrorlar bir marta", () => {
  assert.equal(methodsNotice([{ method: 'CASH' }]), 'naqd');
  assert.equal(methodsNotice([{ method: 'CASH' }, { method: 'CARD' }]), 'naqd + karta');
  assert.equal(methodsNotice([{ method: 'CASH' }, { method: 'CASH' }, { method: 'UZUM' }]), 'naqd + Uzum');
  assert.equal(methodsNotice([{ method: 'OTHER', methodLabel: 'Humo' }, { method: 'CASH' }]), 'Humo + naqd');
});

test("purposeDisplay va creditsTuition: faqat o'qish to'lovi (va eski yozuvlar) balansni oshiradi", () => {
  assert.equal(purposeDisplay('TUITION'), "O'qish to'lovi");
  assert.equal(purposeDisplay(null), "O'qish to'lovi");
  assert.equal(purposeDisplay('MYSTERY'), 'MYSTERY');
  assert.equal(creditsTuition('TUITION'), true);
  assert.equal(creditsTuition(null), true);
  assert.equal(creditsTuition(undefined), true);
  for (const p of PAYMENT_PURPOSES.filter((x) => x !== 'TUITION')) assert.equal(creditsTuition(p), false, p);
});
