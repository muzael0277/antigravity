import { redirect } from 'next/navigation';

/**
 * Eski o'quvchi profili manzili. Profil endi `/dashboard/students/[id]` da (15 bo'lim); eski havolalar va
 * xatcho'plar shu yerdan "To'lovlar va hisoblar" bo'limiga yo'naltiriladi. Kirish huquqi yangi sahifada tekshiriladi.
 */
export default async function LegacyStudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/dashboard/students/${encodeURIComponent(id)}?tab=payments`);
}
