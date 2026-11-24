import { useId, useState, type FormEvent } from 'react';
import type { EtapIndeksu } from '@/budowa/listy';
import type { PunktWlasny } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { RODZAJE_WLASNEGO } from './listyUi';

const POLE =
  'w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/** Formularz punktu własnego (dodanie i edycja — E21-05a): tytuł, etap, rodzaj, „dlaczego”. */
export function PanelListFormularz({
  etapy,
  poczatkowy,
  etapDomyslny,
  naZapisz,
  naAnuluj,
}: {
  etapy: readonly EtapIndeksu[];
  poczatkowy?: PunktWlasny;
  etapDomyslny: string;
  naZapisz: (zmiany: Pick<PunktWlasny, 'title' | 'stageId' | 'kind' | 'why'>) => void;
  naAnuluj: () => void;
}) {
  const id = useId();
  const [tytul, ustawTytul] = useState(poczatkowy?.title ?? '');
  const [etap, ustawEtap] = useState(poczatkowy?.stageId ?? etapDomyslny);
  const [rodzaj, ustawRodzaj] = useState<NonNullable<PunktWlasny['kind']>>(
    poczatkowy?.kind ?? 'task',
  );
  const [dlaczego, ustawDlaczego] = useState(poczatkowy?.why ?? '');
  const edycja = poczatkowy !== undefined;
  const wyslij = (e: FormEvent) => {
    e.preventDefault();
    const t = tytul.trim();
    if (t === '') return;
    const w = dlaczego.trim();
    naZapisz({ title: t, stageId: etap, kind: rodzaj, ...(w === '' ? {} : { why: w }) });
  };
  return (
    <form
      onSubmit={wyslij}
      aria-label={edycja ? 'Edycja punktu własnego' : 'Nowy punkt własny'}
      data-testid="formularz-punktu"
      className="mb-2 flex flex-col gap-2 rounded-pole border border-obramowanie p-2"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-t`} className="text-sm text-tekst-slaby">
          Tytuł punktu
        </label>
        <input
          id={`${id}-t`}
          value={tytul}
          maxLength={200}
          required
          onChange={(e) => ustawTytul(e.target.value)}
          className={POLE}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <label htmlFor={`${id}-e`} className="text-sm text-tekst-slaby">
            Etap punktu
          </label>
          <select
            id={`${id}-e`}
            value={etap}
            onChange={(e) => ustawEtap(e.target.value)}
            className={POLE}
          >
            {etapy.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nazwa}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-32 flex-1 flex-col gap-1">
          <label htmlFor={`${id}-r`} className="text-sm text-tekst-slaby">
            Rodzaj punktu
          </label>
          <select
            id={`${id}-r`}
            value={rodzaj}
            onChange={(e) => ustawRodzaj(e.target.value as typeof rodzaj)}
            className={POLE}
          >
            {RODZAJE_WLASNEGO.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-w`} className="text-sm text-tekst-slaby">
          Dlaczego to ważne (opcjonalnie)
        </label>
        <textarea
          id={`${id}-w`}
          value={dlaczego}
          maxLength={500}
          rows={2}
          onChange={(e) => ustawDlaczego(e.target.value)}
          className={POLE}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Przycisk
          type="submit"
          wariant="podstawowy"
          className="max-sm:min-h-11"
          disabled={tytul.trim() === ''}
        >
          {edycja ? 'Zapisz punkt' : 'Dodaj punkt'}
        </Przycisk>
        <Przycisk className="max-sm:min-h-11" onClick={naAnuluj}>
          Anuluj
        </Przycisk>
      </div>
    </form>
  );
}
