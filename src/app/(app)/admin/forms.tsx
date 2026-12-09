'use client';
import { useActionState, useState } from 'react';
import { sendPasswordReset, setUserPassword, type AdminState } from './actions';
import { Button } from '@/components/ui';

export function UserActions({ userId, email }: { userId: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [pwState, pwAction, pwPending] = useActionState<AdminState, FormData>(setUserPassword, {});
  const [rsState, rsAction, rsPending] = useActionState<AdminState, FormData>(sendPasswordReset, {});
  const state = pwState.ok || pwState.error ? pwState : rsState;
  return (
    <div className="flex flex-col gap-2">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 w-fit text-sm text-primary underline">Jelszó kezelése</button>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-bg p-3">
          <form action={rsAction} className="flex flex-col gap-1">
            <input type="hidden" name="email" value={email} />
            <Button variant="ghost" type="submit" disabled={rsPending}>Visszaállító kód küldése emailben</Button>
            <p className="text-xs text-muted">Ajánlott: ő maga ad meg új jelszót, te nem ismered.</p>
          </form>
          <form action={pwAction} className="flex flex-col gap-2">
            <input type="hidden" name="user_id" value={userId} />
            <label className="text-sm font-medium" htmlFor={`pw-${userId}`}>Vagy új jelszó beállítása</label>
            <input id={`pw-${userId}`} name="password" type="text" minLength={8} required autoComplete="off"
              className="min-h-11 rounded-xl border border-border bg-surface px-3 outline-none focus:border-gold" placeholder="legalább 8 karakter" />
            <Button type="submit" disabled={pwPending}>Beállítom</Button>
          </form>
        </div>
      )}
      {state.ok && <p role="status" className="text-sm text-success">{state.ok}</p>}
      {state.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
    </div>
  );
}
