'use client';

import { useEffect, useState } from 'react';
import type { Role } from '@prisma/client';
import { Award, CheckCircle2, Loader2, Save, Target } from 'lucide-react';
import { uz } from '@/i18n/uz';
import { fetchJson } from '@/lib/fetch-json';
import { localMonthString } from '@/lib/dates';

interface KpiItem {
  userId: string;
  fullName: string;
  role: Role;
  phone: string | null;
  branchName: string | null;
  autoSummary: string;
  kpi: {
    id: string;
    score: number;
    bonusAmount: number;
    targetNote: string | null;
    comment: string | null;
  } | null;
}

interface DraftState {
  score: string;
  bonusAmount: string;
  targetNote: string;
  comment: string;
}

export default function KpiManager({ canManage }: { canManage: boolean }) {
  const [month, setMonth] = useState(() => localMonthString());
  const [items, setItems] = useState<KpiItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  function applyItems(list: KpiItem[]) {
    setItems(list);
    const map: Record<string, DraftState> = {};
    for (const item of list) {
      map[item.userId] = {
        score: String(item.kpi?.score ?? 80),
        bonusAmount: String(item.kpi?.bonusAmount ?? 0),
        targetNote: item.kpi?.targetNote ?? '',
        comment: item.kpi?.comment ?? '',
      };
    }
    setDrafts(map);
    setLoading(false);
  }

  async function loadKpi(selectedMonth = month) {
    setLoading(true);
    const { ok, data } = await fetchJson<{ items?: KpiItem[] }>(
      `/api/kpi?month=${encodeURIComponent(selectedMonth)}`
    );
    if (ok) applyItems(data.items || []);
    else setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    fetchJson<{ items?: KpiItem[] }>(
      `/api/kpi?month=${encodeURIComponent(month)}`
    ).then(({ ok, data }) => {
      if (ignore) return;
      if (ok) applyItems(data.items || []);
      else setLoading(false);
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateDraft(userId: string, patch: Partial<DraftState>) {
    setDrafts((prev) => ({
      ...prev,
      [userId]: { ...prev[userId], ...patch },
    }));
  }

  async function saveKpi(userId: string) {
    const d = drafts[userId];
    if (!d) return;
    setSavingId(userId);
    setSavedId(null);
    try {
      const res = await fetch('/api/kpi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          month,
          score: Number(d.score || 0),
          bonusAmount: Number(d.bonusAmount || 0),
          targetNote: d.targetNote,
          comment: d.comment,
        }),
      });
      if (res.ok) {
        setSavedId(userId);
        await loadKpi(month);
      }
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Award className="w-6 h-6 text-blue-600" />
            KPI va Xodimlar samaradorligi
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {canManage
              ? "Xodimlarning oylik natijalari, KPI bali (0–100%) va bonuslarini boshqaring."
              : "Sizning oylik KPI ko'rsatkichlaringiz va rejangiz."}
          </p>
        </div>

        <input
          type="month"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            loadKpi(e.target.value);
          }}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none"
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl skeleton-shimmer" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-slate-400 text-sm">
          Xodimlar topilmadi.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {items.map((item) => {
            const d = drafts[item.userId] || {
              score: '80',
              bonusAmount: '0',
              targetNote: '',
              comment: '',
            };
            const scoreNum = item.kpi?.score ?? 0;

            return (
              <div
                key={item.userId}
                className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-bold text-slate-900">{item.fullName}</h3>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        {uz.roles[item.role]}
                      </span>
                      {item.branchName && (
                        <span className="text-xs text-slate-400">{item.branchName}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-indigo-500" />
                      Avto-ko&apos;rsatkich: {item.autoSummary}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-xs text-slate-400">KPI ball</p>
                      <p className="text-lg font-bold text-emerald-600">
                        {item.kpi ? `${scoreNum}%` : 'Belgilanmagan'}
                      </p>
                    </div>
                    {item.kpi && item.kpi.bonusAmount > 0 && (
                      <div className="text-right pl-3 border-l border-slate-100">
                        <p className="text-xs text-slate-400">Bonus</p>
                        <p className="text-sm font-bold text-blue-600">
                          +{item.kpi.bonusAmount.toLocaleString('ru-RU')} so&apos;m
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {canManage ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-100 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        KPI ball (0–100%)
                      </label>
                      <input
                        type="number"
                        onFocus={(e) => e.currentTarget.select()}
                        min={0}
                        max={100}
                        value={d.score}
                        onChange={(e) =>
                          updateDraft(item.userId, { score: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Bonus (so&apos;m)
                      </label>
                      <input
                        type="number"
                        onFocus={(e) => e.currentTarget.select()}
                        min={0}
                        step={50000}
                        value={d.bonusAmount}
                        onChange={(e) =>
                          updateDraft(item.userId, { bonusAmount: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Oylik reja
                      </label>
                      <input
                        value={d.targetNote}
                        onChange={(e) =>
                          updateDraft(item.userId, { targetNote: e.target.value })
                        }
                        placeholder="Masalan: 90% davomat"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Izoh
                      </label>
                      <input
                        value={d.comment}
                        onChange={(e) =>
                          updateDraft(item.userId, { comment: e.target.value })
                        }
                        placeholder="Rahbar izohi"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => saveKpi(item.userId)}
                      disabled={savingId === item.userId}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition cursor-pointer disabled:opacity-60"
                    >
                      {savingId === item.userId ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : savedId === item.userId ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      {savedId === item.userId ? 'Saqlandi' : 'Saqlash'}
                    </button>
                  </div>
                ) : (
                  item.kpi &&
                  (item.kpi.targetNote || item.kpi.comment) && (
                    <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 flex flex-wrap gap-4">
                      {item.kpi.targetNote && (
                        <span>
                          <strong>Reja:</strong> {item.kpi.targetNote}
                        </span>
                      )}
                      {item.kpi.comment && (
                        <span>
                          <strong>Izoh:</strong> {item.kpi.comment}
                        </span>
                      )}
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
