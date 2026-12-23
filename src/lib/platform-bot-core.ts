/**
 * Platforma boti faqat markaz egalari (ADMIN) uchun: ro'yxatdan o'tish va kirish.
 * Xodim, o'quvchi va ota-ona ma'lumotlarini (davomat, to'lovlar, vazifalar) o'z markazi
 * botida ko'radi. Platforma boti ularga menyu bermaydi — markaz botiga havola beradi.
 */

/** Platforma boti bu foydalanuvchini markaz botiga yo'naltirishi kerakmi */
export function redirectsToCenterBot(isPlatformBot: boolean, role: string): boolean {
  return isPlatformBot && role !== 'ADMIN';
}

/** Markaz botiga yo'naltiruvchi matn (markaz boti bo'lmasa — administratorga murojaat) */
export function centerBotHint(centerBotUsername: string | null): string {
  const username = (centerBotUsername || '').trim().replace(/^@/, '');
  if (!username) {
    return (
      "ℹ️ Bu bot o'quv markazi egalari uchun. Markazingiz hali o'z Telegram botini ulamagan — " +
      "ma'lumotlarni saytdan ko'ring yoki markaz administratoriga murojaat qiling."
    );
  }
  return (
    `👉 Davomat, to'lovlar va vazifalar markazingiz botida: @${username}\n` +
    `Botni ochib «Start» ni bosing: https://t.me/${username}`
  );
}

/** Ro'yxatdan o'tmoqchi bo'lgan odamning raqami allaqachon xodim/o'quvchi akkauntida bo'lsa (oddiy matn) */
export function alreadyMemberText(centerName: string | null): string {
  const place = centerName ? `«${centerName}» markazida` : 'platformada';
  return (
    `Siz ${place} allaqachon ro'yxatdan o'tgansiz, shu raqam bilan yangi markaz ochib bo'lmaydi.\n` +
    "Yangi markaz ochish uchun boshqa telefon raqamli Telegramdan foydalaning yoki saytda email orqali ro'yxatdan o'ting."
  );
}
