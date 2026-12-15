import { permanentRedirect } from 'next/navigation';

/** Platforma boshqaruvi endi alohida superadmin panelida */
export default function PlatformPage() {
  permanentRedirect('/superadmin');
}
