import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Qo'riqchi test: bekor qilingan (voided) to'lov hech qachon kirim, balans yoki hisobotga kirib qolmasligi kerak.
 * `prisma.payment.<o'qish>(...)` chaqiruvi `voidedAt` shartini o'z ichiga olishi shart. Istisno — id/batch bo'yicha
 * qidiruv yoki bekor qilinganlarni ataylab ko'rsatadigan joylar: ular quyida sabab bilan ro'yxatga olingan.
 * Yangi so'rov qo'shsangiz: `voidedAt: null` qo'shing, yoki sababini yozib shu ro'yxatni ataylab yangilang.
 */
const ALLOWED_UNFILTERED: Record<string, { count: number; why: string }> = {
  'app/api/finance/route.ts': {
    count: 2,
    why: "ro'yxat bekor qilinganlarni belgi bilan ko'rsatadi; PATCH id bo'yicha",
  },
  'app/api/receipts/route.ts': { count: 1, why: "chek ro'yxati: batch bo'yicha qaytarilgan summa" },
  'lib/billing-service.ts': { count: 1, why: "o'quvchi daftari bekor qilinganlarni belgi bilan ko'rsatadi" },
  'lib/finance-report-service.ts': { count: 1, why: "yaxlitlik tekshiruvi: barcha qatorlar (jumladan bekor qilinganlar)" },
  'lib/payment-service.ts': { count: 9, why: "id/batch bo'yicha qidiruv; holat (bekor/qaytarilgan) alohida tekshiriladi" },
  'lib/receipts.ts': { count: 4, why: "id/batch bo'yicha: chek shu to'lov(lar)ga tegishli" },
  'lib/student-tabs-service.ts': {
    count: 1,
    why: "faoliyat tarixi: bekor qilingan to'lovlarning jurnali ham ko'rinadi (faqat id olinadi, summa hisoblanmaydi)",
  },
};

const READS = /\b(?:prisma|tx)\.payment\.(findMany|findFirst|findFirstOrThrow|findUnique|aggregate|groupBy|count)\s*\(/g;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** `(` dan boshlab mos `)` gacha bo'lgan matn (qo'shtirnoqlardagi qavslar hisobga olinmaydi) */
function callBody(src: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return src.slice(open);
}

test("to'lov o'qish so'rovlari bekor qilinganlarni chiqarib tashlaydi (yoki ataylab istisno)", () => {
  const root = join(import.meta.dirname, '..');
  const unfiltered = new Map<string, number>();
  let scanned = 0;
  for (const file of sourceFiles(root)) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(root, file).split(sep).join('/');
    for (const m of src.matchAll(READS)) {
      scanned++;
      const open = (m.index ?? 0) + m[0].length - 1;
      if (!callBody(src, open).includes('voidedAt')) unfiltered.set(rel, (unfiltered.get(rel) ?? 0) + 1);
    }
  }
  assert.ok(scanned >= 15, `skaner ishlamayapti: ${scanned} ta chaqiruv topildi`);
  for (const [file, n] of unfiltered) {
    const allowed = ALLOWED_UNFILTERED[file];
    assert.ok(
      allowed && n <= allowed.count,
      `${file}: ${n} ta to'lov so'rovi voidedAt shartisiz` +
        (allowed ? ` (ruxsat: ${allowed.count}, sabab: ${allowed.why})` : ` — "voidedAt: null" qo'shing`)
    );
  }
});
