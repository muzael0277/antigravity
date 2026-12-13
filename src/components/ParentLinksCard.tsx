'use client';

import { useEffect, useState } from 'react';
import { HeartHandshake, Link2, Loader2, Trash2 } from 'lucide-react';
import { fetchJson, sendJson } from '@/lib/fetch-json';

interface SimpleUser {
  id: string;
  fullName: string;
  phone: string | null;
  role: string;
}

interface LinkRow {
  id: string;
  parent: { id: string; fullName: string; phone: string | null };
  student: { id: string; fullName: string; phone: string | null };
}

export default function ParentLinksCard() {
  const [parents, setParents] = useState<SimpleUser[]>([]);
  const [students, setStudents] = useState<SimpleUser[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [parentId, setParentId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [saving, setSaving] = useState(false);

  function fetchAll() {
    return Promise.all([
      fetchJson<{ users?: SimpleUser[] }>('/api/users'),
      fetchJson<{ links?: LinkRow[] }>('/api/parent-links'),
    ]);
  }

  function applyAll([u, l]: Awaited<ReturnType<typeof fetchAll>>) {
    if (u.ok) {
      const all: SimpleUser[] = u.data.users || [];
      const pList = all.filter((x) => x.role === 'PARENT');
      const sList = all.filter((x) => x.role === 'STUDENT');
      setParents(pList);
      setStudents(sList);
      if (pList[0]?.id) setParentId((prev) => prev || pList[0].id);
      if (sList[0]?.id) setStudentId((prev) => prev || sList[0].id);
    }
    if (l.ok) {
      setLinks(l.data.links || []);
    }
  }

  async function loadData() {
    applyAll(await fetchAll());
  }

  useEffect(() => {
    let ignore = false;
    fetchAll().then((r) => {
      if (!ignore) applyAll(r);
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [linkError, setLinkError] = useState('');

  async function handleLink(e: React.FormEvent) {
    e.preventDefault();
    if (!parentId || !studentId) return;
    setSaving(true);
    setLinkError('');
    try {
      const { ok, error } = await sendJson('/api/parent-links', 'POST', { parentId, studentId });
      if (ok) {
        await loadData();
      } else {
        setLinkError(error);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setLinkError('');
    const { ok, error } = await sendJson(`/api/parent-links?id=${id}`, 'DELETE');
    if (ok) {
      setLinks((prev) => prev.filter((l) => l.id !== id));
    } else {
      setLinkError(error);
    }
  }

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <HeartHandshake className="w-5 h-5 text-indigo-600" />
          Ota-ona va O&apos;quvchini bog&apos;lash
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Ota-ona o&apos;z kabinetidan farzandining davomati va baholarini ko&apos;rishi uchun bog&apos;lang.
        </p>
      </div>

      {linkError && (
        <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {linkError}
        </div>
      )}

      {parents.length > 0 && students.length > 0 ? (
        <form onSubmit={handleLink} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
          >
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                Ota-ona: {p.fullName}
              </option>
            ))}
          </select>

          <select
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                O&apos;quvchi: {s.fullName}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Link2 className="w-4 h-4" />
            )}
            Bog&apos;lash
          </button>
        </form>
      ) : (
        <p className="text-xs text-amber-700 bg-amber-50 p-3 rounded-xl border border-amber-200">
          Bog&apos;lash uchun kamida bitta <strong>Ota-ona</strong> va bitta{' '}
          <strong>O&apos;quvchi</strong> qo&apos;shilgan bo&apos;lishi kerak.
        </p>
      )}

      {links.length > 0 && (
        <div className="divide-y divide-slate-100 pt-2">
          {links.map((l) => (
            <div
              key={l.id}
              className="py-2.5 flex items-center justify-between text-sm"
            >
              <div>
                <span className="font-semibold text-slate-900">{l.parent.fullName}</span>
                <span className="text-slate-400 mx-2">&rarr;</span>
                <span className="font-medium text-blue-700">{l.student.fullName}</span>
              </div>
              <button
                onClick={() => handleDelete(l.id)}
                className="text-red-500 hover:text-red-700 p-1 cursor-pointer"
                title="Bog'lanishni uzish"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
