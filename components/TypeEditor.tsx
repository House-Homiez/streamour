'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import TypePicker from './TypePicker';
import { api, errorMessage } from '@/lib/api-client';
import type { TitleType } from '@/lib/title-types';

/** Owners: says on a title's page whether it is a movie or a TV show, and corrects it. */
export default function TypeEditor({ showName, type }: { showName: string; type: TitleType }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = async (next: TitleType) => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/admin/titles?${new URLSearchParams({ show: showName })}`, { method: 'PUT', body: { type: next } });
      startRefresh(() => router.refresh());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3">
      <TypePicker value={type} onChange={save} disabled={saving || refreshing} size="sm" />
      {error && (
        <p className="mt-2 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
