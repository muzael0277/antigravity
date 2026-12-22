import nodemailer from 'nodemailer';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ResetEmailParams {
  to: string;
  fullName: string;
  resetUrl: string;
}

/**
 * Parolni tiklash havolasini emailga yuboradi.
 * Ikki usul qo'llab-quvvatlanadi:
 *  1) Resend API (`RESEND_API_KEY` + `EMAIL_FROM`)
 *  2) Standart SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_FROM`)
 */
export async function sendPasswordResetEmail(
  params: ResetEmailParams
): Promise<{ sent: boolean; provider: 'resend' | 'smtp' | 'none' }> {
  const from =
    process.env.EMAIL_FROM?.trim() || 'EXXO CRM <noreply@lxcrm.local>';
  const subject = 'EXXO CRM — Parolni tiklash havolasi';
  const safeName = escapeHtml(params.fullName || 'Foydalanuvchi');
  const safeUrl = escapeHtml(params.resetUrl);

  const text = [
    `Assalomu alaykum, ${params.fullName || 'Foydalanuvchi'}!`,
    '',
    "EXXO CRM hisobingiz parolini tiklash bo'yicha so'rov qabul qilindi.",
    'Yangi parol o‘rnatish uchun quyidagi bir martalik havolani oching (30 daqiqa amal qiladi):',
    params.resetUrl,
    '',
    "Agar ushbu so'rovni siz yubormagan bo'lsangiz, bu xabarga e'tibor bermang — hisobingiz xavfsiz qoladi.",
  ].join('\n');

  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; color: #0f172a;">
    <h2 style="margin: 0 0 12px; font-size: 20px; color: #1e293b;">EXXO CRM — Parolni tiklash</h2>
    <p style="font-size: 14px; line-height: 1.6; color: #334155;">
      Assalomu alaykum, <strong>${safeName}</strong>!
    </p>
    <p style="font-size: 14px; line-height: 1.6; color: #334155;">
      Hisobingiz parolini tiklash uchun so'rov qabul qilindi. Quyidagi tugma orqali yangi parol o'rnating. Havola <strong>30 daqiqa</strong> amal qiladi va <strong>faqat bir marta</strong> ishlatiladi:
    </p>
    <div style="margin: 24px 0;">
      <a href="${safeUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 22px; border-radius: 10px;">
        Parolni yangilash
      </a>
    </div>
    <p style="font-size: 12px; line-height: 1.5; color: #64748b; word-break: break-all;">
      Tugma ishlamasa, ushbu havolani brauzerga nusxalang:<br />
      <a href="${safeUrl}" style="color: #2563eb;">${safeUrl}</a>
    </p>
    <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
    <p style="font-size: 12px; color: #94a3b8; margin: 0;">
      Agar bu so'rovni siz yubormagan bo'lsangiz, ushbu xabarga e'tibor bermang.
    </p>
  </div>`;

  // 1. Resend API
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resendFrom =
        process.env.EMAIL_FROM?.trim() || 'EXXO CRM <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [params.to],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.error('[EXXO CRM] Resend email error:', res.status, body);
        return { sent: false, provider: 'resend' };
      }
      return { sent: true, provider: 'resend' };
    } catch (error) {
      console.error('[EXXO CRM] Resend email network error:', error);
      return { sent: false, provider: 'resend' };
    }
  }

  // 2. SMTP (nodemailer)
  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpHost) {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const secure =
        process.env.SMTP_SECURE === 'true' ||
        (process.env.SMTP_SECURE === undefined && port === 465);
      const user = process.env.SMTP_USER?.trim();
      const pass = process.env.SMTP_PASS;

      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        ...(user ? { auth: { user, pass: pass || '' } } : {}),
      });

      await transporter.sendMail({
        from,
        to: params.to,
        subject,
        text,
        html,
      });

      return { sent: true, provider: 'smtp' };
    } catch (error) {
      console.error('[EXXO CRM] SMTP email error:', error);
      return { sent: false, provider: 'smtp' };
    }
  }

  console.warn(
    "[EXXO CRM] Email yuborilmadi: RESEND_API_KEY yoki SMTP_HOST sozlanmagan (.env.example ga qarang)."
  );
  return { sent: false, provider: 'none' };
}
