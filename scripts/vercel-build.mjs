/**
 * Build skripti: oldingi `prisma generate && prisma db push && next build` bilan bir xil,
 * faqat Vercel PREVIEW muhitida DATABASE_URL berilmagan bo'lsa build yiqilmaydi.
 *
 * - Production (va mahalliy) build: xatti-harakat o'zgarmagan. DATABASE_URL bo'lmasa, `db push` ochiq xato bilan to'xtaydi.
 * - Preview va DATABASE_URL yo'q: `db push` o'tkazib yuboriladi (hech qaysi bazaga tegilmaydi), `next build` vaqtinchalik
 *   soxta URL bilan ishlaydi. Bunday Preview ma'lumot bazasiz: sahifalar ochilganda xato beradi. Ishlashi uchun
 *   Vercel → Settings → Environment Variables da Preview uchun alohida (production'dan boshqa) DATABASE_URL va JWT_SECRET kiriting.
 * - `prisma db push` hech qachon `--accept-data-loss` bilan chaqirilmaydi.
 */
import { spawnSync } from 'node:child_process';

function run(cmd, env = process.env) {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const isPreview = process.env.VERCEL_ENV === 'preview';
const hasDb = Boolean(process.env.DATABASE_URL);

// `prisma generate` ham sxemani o'qiydi: DATABASE_URL bo'lmasa ham ishlaydi (faqat env() ni hal qilmaydi)
run('npx prisma generate');

let buildEnv = process.env;
if (!hasDb && isPreview) {
  console.warn(
    "[vercel-build] Preview: DATABASE_URL berilmagan, `prisma db push` o'tkazib yuborildi. " +
      "Preview uchun alohida DATABASE_URL (production'dan boshqa) va JWT_SECRET kiriting."
  );
  buildEnv = { ...process.env, DATABASE_URL: 'postgresql://preview:preview@127.0.0.1:5432/preview_build_only' };
} else if (isPreview && process.env.PREVIEW_DB_PUSH !== '1') {
  // Preview'ga production DATABASE_URL berilgan bo'lsa, sinov branchi production sxemasini o'zgartirmasin
  console.warn("[vercel-build] Preview: `prisma db push` o'tkazib yuborildi. Alohida test bazasi bo'lsa, PREVIEW_DB_PUSH=1 qo'ying.");
} else {
  run('npx prisma db push');
}

if (process.env.VERCEL_ENV === 'production') {
  for (const name of ['JWT_SECRET', 'ENCRYPTION_KEY']) {
    if ((process.env[name]?.length ?? 0) < 32) {
      console.warn(`[vercel-build] DIQQAT: ${name} yo'q yoki 32 belgidan qisqa. Zaxira kalit DATABASE_URL dan olinadi.`);
    }
  }
}

run('npx next build', buildEnv);
