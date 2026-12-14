'use client';

import { Pencil, Trash2 } from 'lucide-react';

/** Jadval qatoridagi "Tahrirlash" / "O'chirish" tugmalari */
export function IconButton({
  label,
  onClick,
  tone = 'default',
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: 'default' | 'danger' | 'success';
  children: React.ReactNode;
}) {
  const toneCls =
    tone === 'danger'
      ? 'text-muted hover:text-danger-ink hover:bg-danger-soft'
      : tone === 'success'
        ? 'text-muted hover:text-success-ink hover:bg-success-soft'
        : 'text-muted hover:text-primary-ink hover:bg-primary-soft';
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`p-2 rounded-lg transition cursor-pointer ${toneCls}`}
    >
      {children}
    </button>
  );
}

export default function RowActions({
  onEdit,
  onDelete,
  children,
}: {
  onEdit?: () => void;
  onDelete?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-0.5">
      {children}
      {onEdit && (
        <IconButton label="Tahrirlash" onClick={onEdit}>
          <Pencil className="w-4 h-4" />
        </IconButton>
      )}
      {onDelete && (
        <IconButton label="O'chirish" tone="danger" onClick={onDelete}>
          <Trash2 className="w-4 h-4" />
        </IconButton>
      )}
    </div>
  );
}
