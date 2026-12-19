import Link from 'next/link';
import { requireProfile } from '@/lib/auth';
import { Card } from '@/components/ui';
import { InstallHint } from '@/components/install-hint';
import { Button, SecretBadge } from '@/components/ui';
import { releaseReservation, setReservationStatus } from '../szemely/[id]/actions';
import { formatMonthDay, namesOn, nextOccurrence, todayInBudapest } from '@/lib/nameday';

export const metadata = { title: 'Ma – Súgj!' };

type Upcoming = { id: string; name: string; kind: 'születésnap' | 'névnap'; mmdd: string; days: number; age?: number };

function when(days: number) {
  if (days === 0) return 'ma';
  if (days === 1) return 'holnap';
  return `${days} nap múlva`;
}

export default async function TodayPage({ searchParams }: PageProps<'/ma'>) {
  const showBought = (await searchParams).megvett === '1';
  const { profile, supabase, user } = await requireProfile();
  const today = todayInBudapest();
  const todayKey = today.toISOString().slice(5, 10);

  const [{ data: myDraws }, { data: people }, { data: myRes }] = await Promise.all([
    supabase.from('draw_participants').select('draws(id, name, status)').eq('profile_id', user.id),
    // RLS: csak magunkat és a közös csoportok tagjait látjuk.
    supabase.from('profiles').select('id, display_name, birthday, nameday').neq('id', user.id),
    // Saját foglalásaim (RLS: csak a sajátomat látom).
    supabase.from('reservations').select('id, status, recipient_id, expires_at, for_profiles, items(title, co_recipient_id)')
      .eq('giver_id', user.id).in('status', ['reserved', 'ordered', 'arrived', 'wrapped', 'given'])
      .order('created_at', { ascending: false }),
  ]);
  const nameById = new Map((people ?? []).map((p) => [p.id, p.display_name]));
  // Páros ajándéknál a második címzett, hacsak a foglaló nem csak az elsőnek veszi.
  const coOf = (r: { items: unknown; for_profiles: unknown }) => {
    const co = (r.items as { co_recipient_id: string | null } | null)?.co_recipient_id ?? null;
    const f = r.for_profiles as string[] | null;
    return co && (!f || f.includes(co)) ? co : null;
  };
  const forWhom = (r: { recipient_id: string; items: unknown; for_profiles: unknown }) => {
    const f = r.for_profiles as string[] | null;
    const main = !f || f.includes(r.recipient_id) ? [r.recipient_id] : [];
    const co = coOf(r);
    return [...main, ...(co ? [co] : [])];
  };
  const openRes = (myRes ?? []).filter((r) => r.status === 'reserved');
  const boughtRes = (myRes ?? []).filter((r) => r.status !== 'reserved');
  const draws = (myDraws ?? [])
    .map((r) => r.draws as unknown as { id: string; name: string; status: string } | null)
    .filter((d): d is { id: string; name: string; status: string } => !!d && d.status !== 'closed');

  const upcoming: Upcoming[] = [];
  for (const p of people ?? []) {
    if (p.birthday) {
      const mmdd = p.birthday.slice(5, 10);
      const next = nextOccurrence(mmdd, today);
      const age = next.date.getUTCFullYear() - Number(p.birthday.slice(0, 4));
      upcoming.push({ id: p.id, name: p.display_name, kind: 'születésnap', mmdd, days: next.days, age: age > 0 && age < 120 ? age : undefined });
    }
    if (p.nameday) {
      upcoming.push({ id: p.id, name: p.display_name, kind: 'névnap', mmdd: p.nameday, days: nextOccurrence(p.nameday, today).days });
    }
  }
  const soon = upcoming.filter((u) => u.days <= 60).sort((a, b) => a.days - b.days || a.name.localeCompare(b.name, 'hu'));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl">Szia, {profile.display_name}!</h1>
        <p className="mt-2 text-sm text-muted">
          Ma {formatMonthDay(todayKey)} van, {namesOn(todayKey).slice(0, 3).join(', ')} névnapja.
        </p>
      </div>

      {draws.map((d) => (
        <Link key={d.id} href={`/sorsolas/${d.id}`}>
          <Card className="border-gold/60 bg-secret-soft hover:border-gold">
            <p className="text-xs uppercase tracking-[0.25em] text-gold">Titkos Mikulás</p>
            <p className="mt-1 font-display text-xl">{d.name}</p>
            <p className="mt-1 text-sm text-muted">{d.status === 'drawn' ? 'Megtörtént a sorsolás. Nézd meg, kit húztál →' : 'Hamarosan sorsolás.'}</p>
          </Card>
        </Link>
      ))}

      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xl">Foglalásaim</h2>
          <SecretBadge>csak te látod</SecretBadge>
        </div>
        {openRes.length === 0 && <p className="text-sm text-muted">Most nincs nyitott foglalásod.</p>}
        <ul className="flex flex-col gap-2">
          {openRes.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-2">
                <div>
                  <p className="font-medium">{(r.items as unknown as { title: string } | null)?.title ?? 'ajándék'}</p>
                  <p className="text-sm text-muted">
                    {forWhom(r).map((pid, i) => (
                      <span key={pid}>{i > 0 && ' és '}<Link href={`/szemely/${pid}`} className="underline">{nameById.get(pid) ?? 'valaki'}</Link></span>
                    ))} részére
                    {r.expires_at && ` · lejár: ${new Date(r.expires_at).toLocaleDateString('hu-HU')}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <form action={setReservationStatus}>
                    <input type="hidden" name="reservation_id" value={r.id} />
                    <input type="hidden" name="recipient_id" value={r.recipient_id} />
                    <input type="hidden" name="status" value="ordered" />
                    <Button type="submit">Megvettem</Button>
                  </form>
                  <form action={releaseReservation}>
                    <input type="hidden" name="reservation_id" value={r.id} />
                    <input type="hidden" name="recipient_id" value={r.recipient_id} />
                    <button className="min-h-11 text-sm text-muted underline">Visszavonom a foglalást</button>
                  </form>
                </div>
              </Card>
            </li>
          ))}
        </ul>
        {boughtRes.length > 0 && (
          <Link href={showBought ? '/ma' : '/ma?megvett=1'} className="w-fit text-sm text-muted underline">
            {showBought ? 'Megvett ajándékok elrejtése' : `Megvett ajándékok mutatása (${boughtRes.length})`}
          </Link>
        )}
        {showBought && (
          <ul className="flex flex-col gap-2">
            {boughtRes.map((r) => (
              <li key={r.id}>
                <Card className="flex flex-wrap items-center justify-between gap-2 opacity-80">
                  <span className="text-sm">
                    ✓ {(r.items as unknown as { title: string } | null)?.title ?? 'ajándék'} · {forWhom(r).map((pid) => nameById.get(pid) ?? 'valaki').join(' és ')}
                  </span>
                  <form action={setReservationStatus}>
                    <input type="hidden" name="reservation_id" value={r.id} />
                    <input type="hidden" name="recipient_id" value={r.recipient_id} />
                    <input type="hidden" name="status" value="reserved" />
                    <button className="min-h-11 text-sm text-muted underline">Mégsem vettem meg</button>
                  </form>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl">Közelgő alkalmak</h2>
        {soon.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {soon.map((u) => (
              <li key={`${u.id}-${u.kind}`}>
                <Link href={`/szemely/${u.id}`}>
                  <Card className={`flex items-center justify-between gap-3 hover:border-gold ${u.days === 0 ? 'border-gold bg-secret-soft' : ''}`}>
                    <div>
                      <p className="font-medium">{u.name}</p>
                      <p className="text-sm text-muted">
                        {u.kind === 'születésnap' && u.age ? `${u.age}. születésnap` : u.kind} · {formatMonthDay(u.mmdd)}
                      </p>
                    </div>
                    <span className={`shrink-0 text-sm ${u.days <= 7 ? 'font-semibold text-gold' : 'text-muted'}`}>{when(u.days)}</span>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Card>
            <p className="text-muted">A következő két hónapban nincs születés- vagy névnap a csoportjaidban. Ha a többiek megadják a profiljukban, itt látod majd.</p>
          </Card>
        )}
      </section>

      <Card>
        <p className="font-semibold">Kezdd a listáddal</p>
        <p className="mt-1 text-muted">Ha mások tudják, minek örülnél, nem kapsz duplán ugyanazt.</p>
        <Link href="/listam/uj" className="mt-3 inline-block text-primary underline">Kívánság felvétele</Link>
      </Card>

      <InstallHint />
    </div>
  );
}
