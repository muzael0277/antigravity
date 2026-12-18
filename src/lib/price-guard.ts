import { NextResponse } from 'next/server';
import { describeFieldWarnings, type LabeledWarning } from './pricing-rules';

/**
 * Narx xavfsizlik tekshiruvi (server): tasdiq talab qiladigan ogohlantirish bor (0 so'm, "260" kabi
 * ming xatosi, 10 barobar farq) va so'rovda `confirmPriceWarning: true` bo'lmasa, saqlashni to'xtatib
 * 409 qaytaradi. Interfeys "Baribir saqlash"ni bosganda shu bayroq bilan qayta yuboradi.
 * Server mijoz yuborgan bayroqqa ishonadi, chunki bu xavfsizlik chegarasi emas, balki tasodifiy
 * xatodan himoya: ruxsat tekshiruvi (can) va markaz tekshiruvi alohida bajariladi.
 */
export function priceConfirmResponse(warnings: LabeledWarning[], body: unknown): NextResponse | null {
  const blocking = warnings.filter((w) => w.needsConfirm);
  if (blocking.length === 0) return null;
  if ((body as { confirmPriceWarning?: unknown } | null)?.confirmPriceWarning === true) return null;
  return NextResponse.json(
    { error: describeFieldWarnings(blocking), needsConfirm: true, priceWarnings: blocking },
    { status: 409 },
  );
}
