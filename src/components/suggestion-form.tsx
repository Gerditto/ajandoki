'use client';
import { useActionState } from 'react';
import { sendSuggestion, type SuggestionState } from '@/lib/profile-actions';
import { Button, Card } from '@/components/ui';

export function SuggestionForm() {
  const [state, action, pending] = useActionState<SuggestionState, FormData>(sendSuggestion, {});
  return (
    <Card className="flex flex-col gap-3">
      <p className="font-semibold">Fejlesztési javaslat</p>
      {state.ok ? (
        <p role="status" className="text-success">Köszönjük, megkaptuk!</p>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          <label htmlFor="suggestion" className="text-sm text-muted">Mi hiányzik, mi lehetne jobb? Bármit írhatsz.</label>
          <textarea id="suggestion" name="body" rows={3} maxLength={2000} required
            className="rounded-xl border border-border bg-surface p-3 outline-none focus:border-gold" />
          {state.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{state.error}</p>}
          <Button variant="ghost" type="submit" disabled={pending}>{pending ? 'Küldés…' : 'Elküldöm'}</Button>
        </form>
      )}
    </Card>
  );
}
