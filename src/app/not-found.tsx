import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-bold text-fg">Sahifa topilmadi</h2>
      <Link href="/" className="text-sm font-semibold text-primary-ink hover:underline">
        Bosh sahifaga qaytish
      </Link>
    </div>
  );
}
