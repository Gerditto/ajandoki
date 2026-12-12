'use client';
import { useState } from 'react';
import { removeMember } from './actions';

/** Kétlépéses eltávolítás, hogy ne történjen véletlenül. */
export function RemoveMember({ groupId, profileId, name }: { groupId: string; profileId: string; name: string }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <button type="button" onClick={() => setConfirm(true)} className="min-h-11 px-1 text-sm text-muted underline">
        Eltávolítás
      </button>
    );
  }
  return (
    <form action={removeMember} className="flex flex-wrap items-center gap-2 text-sm">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="profile_id" value={profileId} />
      <span>Biztosan eltávolítod a csoportból: <strong>{name}</strong>?</span>
      <button className="min-h-11 rounded-full border border-red-300 px-3 text-red-700 dark:text-red-300">Igen, eltávolítom</button>
      <button type="button" onClick={() => setConfirm(false)} className="min-h-11 px-2 text-muted underline">Mégse</button>
    </form>
  );
}
