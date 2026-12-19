'use client';

/**
 * Kirish kartasini chop etish. Mavjud parolni ko'rsatib bo'lmaydi (bazada faqat xesh), shuning uchun ikki yo'l:
 * yangi bir martalik parol berish (eski parol va ochiq sessiyalar bekor bo'ladi) yoki parolsiz "faqat login" kartasi.
 */
import { useState } from 'react';
import { KeyRound, Printer } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { sendJson } from '@/lib/fetch-json';
import { printHtml } from '@/lib/print-html';
import { LOGIN_CARD_SIZE, buildLoginCardHtml } from '@/lib/student-print';
import { ErrorBox } from './parts';
import type { ProfileStudent } from './types';

interface CardResponse {
  password: string;
  fullName: string;
  studentCode: string | null;
  login: { phone: string | null; email: string | null };
  centerName: string;
  isActive: boolean;
}

export default function LoginCardDialog({
  open,
  student,
  centerName,
  onClose,
}: {
  open: boolean;
  student: ProfileStudent;
  centerName: string;
  onClose: () => void;
}) {
  return (
    <Modal open={open} title="Kirish kartasi" onClose={onClose}>
      {open && <Body student={student} centerName={centerName} onClose={onClose} />}
    </Modal>
  );
}

function Body({ student, centerName, onClose }: { student: ProfileStudent; centerName: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState<string | null>(null);
  const noLogin = !student.phone && !student.email;
  const loginUrl = `${window.location.origin}/login`;

  function printWith(password: string | null, data?: CardResponse) {
    printHtml(
      buildLoginCardHtml({
        centerName: data?.centerName || centerName,
        fullName: student.fullName,
        studentCode: data?.studentCode ?? student.studentCode,
        phone: data?.login.phone ?? student.phone,
        email: data?.login.email ?? student.email,
        password,
        loginUrl,
      }),
      LOGIN_CARD_SIZE
    );
  }

  async function issue() {
    setBusy(true);
    setError('');
    const r = await sendJson<CardResponse>(`/api/students/${student.id}/login-card`, 'POST');
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setIssued(r.data.password);
    printWith(r.data.password, r.data);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-2">
        <strong>{student.fullName}</strong> uchun kirish kartasi (90×58 mm).
      </p>
      {noLogin && (
        <ErrorBox>Kirish uchun telefon raqam yoki email kerak. Avval profilni to&apos;ldiring.</ErrorBox>
      )}
      {!student.isActive && (
        <div role="status" className="p-3 rounded-xl bg-warning-soft border border-warning-line text-warning-ink text-sm">
          Hisob faol emas: karta bilan kirib bo&apos;lmaydi. Avval &laquo;Umumiy&raquo; bo&apos;limida hisobni faollashtiring.
        </div>
      )}
      {issued ? (
        <div role="status" className="p-4 rounded-xl bg-success-soft border border-success-line text-sm space-y-1">
          <p className="text-success-ink font-medium">Yangi parol berildi va karta chop etishga yuborildi.</p>
          <p className="text-fg-2">
            Parol: <code className="font-mono font-bold text-fg select-all">{issued}</code>
          </p>
          <p className="text-xs text-muted">Bu parol faqat hozir ko&apos;rinadi. Oynani yopsangiz, qayta ko&apos;rib bo&apos;lmaydi.</p>
        </div>
      ) : (
        <ul className="text-sm text-fg-2 space-y-2 list-disc pl-5">
          <li>
            <strong>Yangi parol bilan</strong> — o&apos;quvchining eski paroli va ochiq sessiyalari bekor bo&apos;ladi.
          </li>
          <li>
            <strong>Faqat login</strong> — parol o&apos;zgarmaydi, kartada parol o&apos;rniga izoh chop etiladi.
          </li>
        </ul>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 sm:gap-3">
        <Button variant="secondary" onClick={onClose}>
          Yopish
        </Button>
        {!issued && (
          <Button variant="secondary" icon={<Printer className="w-4 h-4" />} disabled={noLogin} onClick={() => printWith(null)}>
            Faqat login
          </Button>
        )}
        <Button icon={<KeyRound className="w-4 h-4" />} loading={busy} disabled={noLogin} onClick={issue}>
          {issued ? 'Yana yangi parol' : 'Yangi parol bilan'}
        </Button>
      </div>
    </div>
  );
}
