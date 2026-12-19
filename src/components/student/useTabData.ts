'use client';

/**
 * O'quvchi profili bo'limi ma'lumotini bir marta olib keladi (`/api/students/[id]/tabs/[tab]`).
 * Holat so'rov kaliti bilan saqlanadi: bo'lim yoki o'quvchi almashganda "yuklanmoqda" o'zi hosil bo'ladi
 * (effekt ichida sinxron setState yo'q).
 */
import { useEffect, useState } from 'react';
import { fetchJson } from '@/lib/fetch-json';

interface State<T> {
  key: string;
  data: T | null;
  error: string;
}

export function useTabData<T>(studentId: string, tab: string): { loading: boolean; data: T | null; error: string } {
  const [state, setState] = useState<State<T> | null>(null);
  const key = `${studentId}:${tab}`;

  useEffect(() => {
    let ignore = false;
    fetchJson<T & { error?: string }>(`/api/students/${encodeURIComponent(studentId)}/tabs/${tab}`).then(({ ok, data }) => {
      if (ignore) return;
      setState({
        key,
        data: ok ? (data as T) : null,
        error: ok ? '' : ((data as { error?: string }).error ?? "Ma'lumotni yuklab bo'lmadi"),
      });
    });
    return () => {
      ignore = true;
    };
  }, [key, studentId, tab]);

  const ready = state !== null && state.key === key;
  return { loading: !ready, data: ready ? state.data : null, error: ready ? state.error : '' };
}
