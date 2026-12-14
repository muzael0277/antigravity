'use client';

import { useEffect, useMemo, useState } from 'react';
import { Archive, Loader2, Lock, Plus, RotateCcw, Save, ShieldCheck, Undo2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';
import {
  ACTIONS,
  ACTION_LABELS,
  EDITABLE_ROLES,
  ROLE_LABELS,
  SECTIONS,
  type Action,
  type Matrix,
  type RoleName,
  type Section,
  allows,
  fullMatrix,
  matrixChanges,
  sanitizeMatrix,
} from '@/lib/access-core';
import FormModal, { type FormValues } from '@/components/ui/FormModal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface BuiltinRole {
  role: RoleName;
  label: string;
  matrix: Matrix;
  defaultMatrix: Matrix;
  customized: boolean;
  userCount: number;
}

interface CustomRoleRow {
  id: string;
  name: string;
  baseRole: RoleName | null;
  matrix: Matrix;
  archivedAt: string | null;
  userCount: number;
}

interface RolesData {
  admin: { userCount: number };
  builtin: BuiltinRole[];
  custom: CustomRoleRow[];
}

type Selected = { kind: 'admin' } | { kind: 'builtin'; role: RoleName } | { kind: 'custom'; id: string };
type Msg = { kind: 'ok' | 'error'; text: string } | null;

const FULL = fullMatrix();

function toggle(matrix: Matrix, section: Section, action: Action, on: boolean): Matrix {
  const next: Matrix = { ...matrix };
  const cur = new Set(next[section] ?? []);
  if (on) {
    cur.add(action);
    // Yozish huquqi ko'rishsiz ma'nosiz
    if (action !== 'view' && SECTIONS.find((s) => s.key === section)?.actions.includes('view' as never)) {
      cur.add('view');
    }
  } else {
    cur.delete(action);
    if (action === 'view') cur.clear();
  }
  next[section] = ACTIONS.filter((a) => cur.has(a));
  return sanitizeMatrix(next);
}

function sameMatrix(a: Matrix, b: Matrix) {
  const { added, removed } = matrixChanges(a, b);
  return added.length === 0 && removed.length === 0;
}

export default function RolesManager() {
  const [data, setData] = useState<RolesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Selected>({ kind: 'builtin', role: 'MANAGER' });
  const [draft, setDraft] = useState<Matrix>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<CustomRoleRow | null>(null);
  const [resetting, setResetting] = useState(false);
  const [archiving, setArchiving] = useState<CustomRoleRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  function apply({ ok, data: d }: { ok: boolean; data: RolesData & { error?: string } }) {
    if (ok) setData(d);
    else setMsg({ kind: 'error', text: d?.error || "Rollarni yuklab bo'lmadi" });
    setLoading(false);
  }

  async function reload() {
    apply(await fetchJson<RolesData & { error?: string }>('/api/roles'));
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<RolesData & { error?: string }>('/api/roles').then((r) => {
      if (!ignore) apply(r);
    });
    return () => {
      ignore = true;
    };
  }, []);

  const current = useMemo(() => {
    if (!data) return null;
    if (selected.kind === 'admin') return { matrix: FULL, locked: true };
    if (selected.kind === 'builtin') {
      const b = data.builtin.find((x) => x.role === selected.role);
      return b ? { matrix: b.matrix, locked: false, builtin: b } : null;
    }
    const c = data.custom.find((x) => x.id === selected.id);
    return c ? { matrix: c.matrix, locked: !!c.archivedAt, custom: c } : null;
  }, [data, selected]);

  // Tanlangan rol o'zgarganda qoralamani yangilash
  const currentKey = selected.kind === 'admin' ? 'admin' : selected.kind === 'builtin' ? selected.role : selected.id;
  const [draftKey, setDraftKey] = useState<string | null>(null);
  if (current && draftKey !== `${currentKey}:${JSON.stringify(current.matrix)}`) {
    setDraftKey(`${currentKey}:${JSON.stringify(current.matrix)}`);
    setDraft(current.matrix);
  }

  const dirty = current ? !sameMatrix(current.matrix, draft) : false;
  const changes = current ? matrixChanges(current.matrix, draft) : { added: [], removed: [] };

  function select(next: Selected) {
    if (dirty && !window.confirm("Saqlanmagan o'zgarishlar bor. Ularni bekor qilasizmi?")) return;
    setMsg(null);
    setSelected(next);
  }

  async function save() {
    if (!current || current.locked) return;
    setSaving(true);
    setMsg(null);
    const res =
      selected.kind === 'builtin'
        ? await fetch('/api/roles', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: selected.role, matrix: draft }),
          })
            .then(async (r) => ({ ok: r.ok, error: ((await r.json().catch(() => ({}))) as { error?: string }).error || '' }))
            .catch(() => ({ ok: false, error: 'Server bilan aloqa uzildi' }))
        : selected.kind === 'custom'
          ? await sendJson('/api/roles', 'PATCH', { id: selected.id, matrix: draft })
          : { ok: false, error: '' };
    setSaving(false);
    if (!res.ok) {
      setMsg({ kind: 'error', text: res.error || 'Xatolik yuz berdi' });
      return;
    }
    setMsg({ kind: 'ok', text: 'Huquqlar saqlandi. Xodimlar keyingi sahifa ochilishida yangi huquqlar bilan ishlaydi.' });
    await reload();
  }

  async function resetToDefault() {
    if (selected.kind !== 'builtin') return;
    const { ok, error } = await sendJson(`/api/roles?role=${selected.role}`, 'DELETE');
    if (!ok) return error;
    setResetting(false);
    setMsg({ kind: 'ok', text: 'Standart huquqlar tiklandi.' });
    await reload();
  }

  async function createRole(v: FormValues) {
    const { ok, data: d, error } = await sendJson<{ role?: { id: string } }>('/api/roles', 'POST', {
      name: v.name,
      baseRole: v.baseRole || undefined,
    });
    if (!ok) return error;
    setCreating(false);
    await reload();
    if (d.role?.id) {
      setMsg(null);
      setSelected({ kind: 'custom', id: d.role.id });
    }
  }

  async function renameRole(v: FormValues) {
    if (!renaming) return;
    const { ok, error } = await sendJson('/api/roles', 'PATCH', { id: renaming.id, name: v.name });
    if (!ok) return error;
    setRenaming(null);
    await reload();
  }

  async function setArchived(role: CustomRoleRow, archived: boolean) {
    const { ok, error } = await sendJson('/api/roles', 'PATCH', { id: role.id, archived });
    if (!ok) return error;
    setArchiving(null);
    setMsg({
      kind: 'ok',
      text: archived
        ? `«${role.name}» arxivlandi. Unga biriktirilgan xodimlar asosiy rol huquqlari bilan ishlaydi.`
        : `«${role.name}» tiklandi.`,
    });
    await reload();
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500 p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Yuklanmoqda...
      </div>
    );
  }
  if (!data) {
    return <p className="p-6 text-sm text-red-600">{msg?.text || "Rollarni yuklab bo'lmadi"}</p>;
  }

  const activeCustom = data.custom.filter((c) => !c.archivedAt);
  const archivedCustom = data.custom.filter((c) => c.archivedAt);

  const roleBtn = (active: boolean) =>
    `w-full text-left px-3 py-2 rounded-xl text-sm flex items-center justify-between gap-2 cursor-pointer transition ${
      active ? 'bg-blue-600 text-white' : 'hover:bg-slate-100 text-slate-700'
    }`;

  const title =
    selected.kind === 'admin'
      ? ROLE_LABELS.ADMIN
      : selected.kind === 'builtin'
        ? ROLE_LABELS[selected.role]
        : current && 'custom' in current
          ? current.custom?.name
          : '';

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6 text-blue-600" />
          Rollar va huquqlar
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Har bir rol qaysi bo&apos;limni ko&apos;rishi, qo&apos;shishi, tahrirlashi va arxivlashi mumkinligini
          belgilang. O&apos;qituvchi baribir faqat o&apos;z guruhlarini ko&apos;radi.
        </p>
      </div>

      {msg && (
        <div
          role={msg.kind === 'error' ? 'alert' : 'status'}
          className={`p-3 rounded-xl text-sm border ${
            msg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid lg:grid-cols-[260px_1fr] gap-4 items-start">
        <aside className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div className="space-y-1">
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Asosiy rollar</p>
            <button type="button" className={roleBtn(selected.kind === 'admin')} onClick={() => select({ kind: 'admin' })}>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> {ROLE_LABELS.ADMIN}
              </span>
              <span className="text-xs opacity-70">{data.admin.userCount}</span>
            </button>
            {data.builtin.map((b) => (
              <button
                key={b.role}
                type="button"
                className={roleBtn(selected.kind === 'builtin' && selected.role === b.role)}
                onClick={() => select({ kind: 'builtin', role: b.role })}
              >
                <span>
                  {b.label}
                  {b.customized && <span className="ml-1.5 text-[10px] font-semibold opacity-80">• o&apos;zgartirilgan</span>}
                </span>
                <span className="text-xs opacity-70">{b.userCount}</span>
              </button>
            ))}
            <p className="px-3 pt-1 text-xs text-slate-400">
              O&apos;quvchi va ota-ona rollari o&apos;zgarmaydi (faqat shaxsiy kabinet).
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between px-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Maxsus rollar</p>
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Yangi
              </button>
            </div>
            {activeCustom.length === 0 && (
              <p className="px-3 text-xs text-slate-400">Hali maxsus rol yo&apos;q.</p>
            )}
            {activeCustom.map((c) => (
              <button
                key={c.id}
                type="button"
                className={roleBtn(selected.kind === 'custom' && selected.id === c.id)}
                onClick={() => select({ kind: 'custom', id: c.id })}
              >
                <span className="truncate">{c.name}</span>
                <span className="text-xs opacity-70">{c.userCount}</span>
              </button>
            ))}
            {archivedCustom.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowArchived((v) => !v)}
                  className="px-3 pt-1 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  {showArchived ? 'Arxivni yashirish' : `Arxiv (${archivedCustom.length})`}
                </button>
                {showArchived &&
                  archivedCustom.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`${roleBtn(selected.kind === 'custom' && selected.id === c.id)} opacity-70`}
                      onClick={() => select({ kind: 'custom', id: c.id })}
                    >
                      <span className="truncate line-through">{c.name}</span>
                    </button>
                  ))}
              </>
            )}
          </div>
        </aside>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {selected.kind === 'admin'
                  ? "Admin har doim to'liq huquqqa ega — uni o'zgartirib yoki qulflab bo'lmaydi."
                  : selected.kind === 'custom' && current && 'custom' in current && current.custom
                    ? current.custom.archivedAt
                      ? 'Arxivdagi rol. Tahrirlash uchun avval tiklang.'
                      : `Xodimlarga «Foydalanuvchilar» bo'limida biriktiriladi. ${
                          current.custom.baseRole ? `Namuna: ${ROLE_LABELS[current.custom.baseRole]}.` : ''
                        }`
                    : "Bu rolga ega barcha xodimlarga (maxsus rol biriktirilmaganlarga) qo'llanadi."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {selected.kind === 'builtin' && current && 'builtin' in current && current.builtin?.customized && (
                <button
                  type="button"
                  onClick={() => setResetting(true)}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" /> Standartga qaytarish
                </button>
              )}
              {selected.kind === 'custom' && current && 'custom' in current && current.custom && (
                <>
                  {!current.custom.archivedAt && (
                    <button
                      type="button"
                      onClick={() => setRenaming(current.custom!)}
                      className="px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Nomini o&apos;zgartirish
                    </button>
                  )}
                  {current.custom.archivedAt ? (
                    <button
                      type="button"
                      onClick={() => setArchived(current.custom!, false)}
                      className="px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Undo2 className="w-4 h-4" /> Tiklash
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setArchiving(current.custom!)}
                      className="px-3 py-2 rounded-xl border border-rose-200 text-sm text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Archive className="w-4 h-4" /> Arxivlash
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs">
                <tr>
                  <th className="text-left font-semibold px-4 py-2.5">Bo&apos;lim</th>
                  {ACTIONS.map((a) => (
                    <th key={a} className="font-semibold px-3 py-2.5 text-center w-24">
                      {ACTION_LABELS[a]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {SECTIONS.map((s) => (
                  <tr key={s.key} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-800">{s.label}</p>
                      {'hint' in s && s.hint && <p className="text-xs text-slate-400">{s.hint}</p>}
                    </td>
                    {ACTIONS.map((a) => {
                      const available = (s.actions as readonly Action[]).includes(a);
                      if (!available) {
                        return (
                          <td key={a} className="px-3 py-2.5 text-center text-slate-300">
                            —
                          </td>
                        );
                      }
                      const checked = allows(draft, s.key, a);
                      return (
                        <td key={a} className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${s.label}: ${ACTION_LABELS[a]}`}
                            className="w-4 h-4 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                            checked={checked}
                            disabled={!current || current.locked}
                            onChange={(e) => setDraft((m) => toggle(m, s.key, a, e.target.checked))}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {current && !current.locked && (
            <div className="p-4 sm:p-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {dirty
                  ? `O'zgarishlar: +${changes.added.length} / −${changes.removed.length}`
                  : "O'zgarish yo'q"}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!dirty || saving}
                  onClick={() => setDraft(current.matrix)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  Bekor qilish
                </button>
                <button
                  type="button"
                  disabled={!dirty || saving}
                  onClick={save}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Saqlash
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <FormModal
        open={creating}
        title="Yangi maxsus rol"
        submitLabel="Yaratish"
        initial={{ name: '', baseRole: '' }}
        fields={[
          { name: 'name', label: 'Rol nomi', required: true, placeholder: 'Masalan: Katta administrator' },
          {
            name: 'baseRole',
            label: 'Namuna (huquqlar shundan nusxalanadi)',
            type: 'select',
            options: [
              { value: '', label: "Bo'sh (hech qanday huquq)" },
              ...EDITABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
            ],
          },
        ]}
        onClose={() => setCreating(false)}
        onSubmit={createRole}
      />

      <FormModal
        open={!!renaming}
        title="Rol nomini o'zgartirish"
        submitLabel="Saqlash"
        initial={{ name: renaming?.name ?? '' }}
        fields={[{ name: 'name', label: 'Rol nomi', required: true }]}
        onClose={() => setRenaming(null)}
        onSubmit={renameRole}
      />

      <ConfirmDialog
        open={resetting}
        title="Standart huquqlarni tiklash"
        message="Bu rol uchun kiritilgan barcha o'zgarishlar bekor qilinadi va standart huquqlar qaytadi."
        confirmLabel="Tiklash"
        danger={false}
        onClose={() => setResetting(false)}
        onConfirm={resetToDefault}
      />

      <ConfirmDialog
        open={!!archiving}
        title="Maxsus rolni arxivlash"
        message={
          archiving
            ? `«${archiving.name}» arxivlanadi. Unga biriktirilgan ${archiving.userCount} ta xodim asosiy rol huquqlari bilan ishlaydi.`
            : ''
        }
        confirmLabel="Arxivlash"
        danger
        onClose={() => setArchiving(null)}
        onConfirm={async () => (archiving ? setArchived(archiving, true) : undefined)}
      />
    </div>
  );
}
