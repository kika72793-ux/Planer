import type { ReactNode } from 'react';
import type { KrokProcesu } from '@/budowa/proces';
import type { Poradnik, Teza, Zrodlo } from '@/wiedza/poradnik';
import type { Haslo } from '@/wiedza/slownik';
import { Przycisk } from '@/ui/Przycisk';
import { ETYKIETA_SZACUNKU } from './budowaUi';

/**
 * Widoki treści okna „Poradniki i słownik” (E19-01f, ADR-044). Cały tekst to węzły tekstowe Reacta
 * (bez `dangerouslySetInnerHTML`); odnośniki tylko z `zrodla[].url`, w nowej karcie.
 */

/** Cele dotyku ≥ 44 px na telefonie. */
export const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

export const PLAKIETKA_ROBOCZA = 'wersja robocza — niesprawdzona przez specjalistę';
export const BRAK_ZRODLA = 'do uzupełnienia — brak sprawdzonego źródła';
const PUSTA_SEKCJA = 'Ta część czeka na sprawdzone źródła.';

const RODZAJE: Readonly<Record<Zrodlo['rodzaj'], string>> = {
  urzad: 'urząd',
  'akt-prawny': 'akt prawny',
  instytucja: 'instytucja',
  uczelnia: 'uczelnia',
  norma: 'norma',
  branza: 'branża',
  producent: 'producent',
  forum: 'forum',
};

const KLASA_LINKU = `inline-flex items-center text-akcent underline ${DOTYK}`;

/** Odnośnik do źródła: nowa karta, bez przekazywania `opener` i `referrer`. */
function LinkZrodla({
  zrodlo,
  children,
  etykieta,
}: {
  zrodlo: Zrodlo;
  children: ReactNode;
  etykieta?: string;
}) {
  return (
    <a
      href={zrodlo.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={etykieta}
      className={KLASA_LINKU}
    >
      {children}
    </a>
  );
}

export function Plakietka({ status }: { status: 'do-recenzji' | 'gotowy' | 'do-uzupelnienia' }) {
  const tekst =
    status === 'gotowy'
      ? 'sprawdzony przez specjalistę'
      : status === 'do-uzupelnienia'
        ? 'hasło do uzupełnienia — brak sprawdzonej definicji'
        : PLAKIETKA_ROBOCZA;
  const klasy =
    status === 'gotowy'
      ? 'border-info-obw bg-info-tlo'
      : 'border-ostrzezenie-obw bg-ostrzezenie-tlo text-ostrzezenie';
  return (
    <p
      data-testid="plakietka"
      className={`inline-block rounded-pole border px-2 py-0.5 text-xs font-medium ${klasy}`}
    >
      {tekst}
    </p>
  );
}

export function Zastrzezenie({ tekst }: { tekst: string | undefined }) {
  if (tekst === undefined) return null;
  return (
    <p
      data-testid="zastrzezenie"
      className="mb-3 rounded-karta border border-info-obw bg-info-tlo p-3 text-sm"
    >
      {tekst}
    </p>
  );
}

function Tezy({
  tezy,
  zrodla,
}: {
  tezy: readonly Teza[];
  zrodla: ReadonlyMap<string, { numer: number; zrodlo: Zrodlo }>;
}) {
  if (tezy.length === 0) return <p className="text-sm text-tekst-slaby">{PUSTA_SEKCJA}</p>;
  return (
    <ul className="flex flex-col gap-2 pl-5 text-sm [list-style:disc]">
      {tezy.map((t) => (
        <li key={t.tekst}>
          {t.tekst}{' '}
          <span className="whitespace-nowrap">
            {t.zrodla.map((id) => {
              const z = zrodla.get(id);
              return z ? (
                <LinkZrodla
                  key={id}
                  zrodlo={z.zrodlo}
                  etykieta={`Źródło ${z.numer}: ${z.zrodlo.tytul}`}
                >
                  [{z.numer}]
                </LinkZrodla>
              ) : null;
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Sekcja({ tytul, children }: { tytul: string; children: ReactNode }) {
  return (
    <section aria-label={tytul} className="mt-4">
      <h4 className="mb-1 text-sm font-semibold">{tytul}</h4>
      {children}
    </section>
  );
}

/** Czas typowy kroków etapu — szacunek z procesu (nie treść poradnika). */
function Czas({ kroki }: { kroki: readonly KrokProcesu[] }) {
  if (kroki.length === 0) return null;
  return (
    <Sekcja tytul="Ile to trwa">
      <ul className="flex flex-col gap-1 pl-5 text-sm [list-style:disc]" data-testid="czas-etapu">
        {kroki.map((k) => (
          <li key={k.id}>
            {k.nazwa}: {k.czasTypowyDni.min}–{k.czasTypowyDni.max} dni ({ETYKIETA_SZACUNKU})
          </li>
        ))}
      </ul>
    </Sekcja>
  );
}

export function WidokPoradnika({
  poradnik,
  zastrzezenie,
  kroki,
  maKosztorys,
  haslaPojec,
  naHaslo,
  naKosztorys,
  przepisy,
  warianty,
}: {
  przepisy?: ReactNode;
  warianty?: ReactNode;
  poradnik: Poradnik;
  zastrzezenie: string | undefined;
  /** Kroki procesu, których dotyczy poradnik (czas typowy). */
  kroki: readonly KrokProcesu[];
  maKosztorys: boolean;
  haslaPojec: readonly { id: string; termin: string }[];
  naHaslo: (id: string) => void;
  naKosztorys: () => void;
}) {
  const zrodla = new Map(poradnik.zrodla.map((z, i) => [z.id, { numer: i + 1, zrodlo: z }]));
  const s = poradnik.sekcje;
  const pm = s.plusyMinusy;
  return (
    <article aria-label={poradnik.tytul} data-testid="poradnik">
      <p className="mb-1 text-xs text-tekst-slaby">
        wersja {poradnik.wersja} · data {poradnik.data}
      </p>
      <div className="mb-3">
        <Plakietka status={poradnik.status} />
      </div>
      <Zastrzezenie tekst={zastrzezenie} />
      {poradnik.status === 'gotowy' && (poradnik.recenzja ?? []).length > 0 && (
        <p className="mb-2 text-xs text-tekst-slaby">
          Recenzja: {(poradnik.recenzja ?? []).map((r) => `${r.rola}, ${r.data}`).join('; ')}
        </p>
      )}

      <Sekcja tytul="Co to jest">
        <Tezy tezy={s.co} zrodla={zrodla} />
      </Sekcja>
      <Sekcja tytul="Po co to robić">
        <Tezy tezy={s.poCo} zrodla={zrodla} />
      </Sekcja>
      <Sekcja tytul="Częste błędy">
        <Tezy tezy={s.czesteBledy} zrodla={zrodla} />
      </Sekcja>
      <Sekcja tytul="Plusy i minusy">
        <h5 className="text-xs font-semibold text-tekst-slaby">Plusy</h5>
        <Tezy tezy={pm.plusy} zrodla={zrodla} />
        <h5 className="mt-2 text-xs font-semibold text-tekst-slaby">Minusy</h5>
        <Tezy tezy={pm.minusy} zrodla={zrodla} />
        {warianty}
      </Sekcja>
      {przepisy && <Sekcja tytul="Przepisy">{przepisy}</Sekcja>}

      {(poradnik.cytaty ?? []).length > 0 && (
        <Sekcja tytul="Cytaty ze źródeł">
          {(poradnik.cytaty ?? []).map((c) => {
            const z = zrodla.get(c.zrodlo);
            return (
              <blockquote
                key={c.tekst}
                className="mb-2 border-l-4 border-obramowanie-mocne pl-3 text-sm"
              >
                <p>„{c.tekst}”</p>
                {z && (
                  <footer className="text-xs text-tekst-slaby">
                    — <LinkZrodla zrodlo={z.zrodlo}>{z.zrodlo.tytul}</LinkZrodla>
                    {c.miejsce ? `, ${c.miejsce}` : ''}
                  </footer>
                )}
              </blockquote>
            );
          })}
        </Sekcja>
      )}

      <Sekcja tytul="Pytania do wykonawcy">
        {s.pytaniaDoWykonawcy.length === 0 ? (
          <p className="text-sm text-tekst-slaby">{PUSTA_SEKCJA}</p>
        ) : (
          <ul className="flex flex-col gap-2 pl-5 text-sm [list-style:disc]">
            {s.pytaniaDoWykonawcy.map((q) => (
              <li key={q.tekst}>
                {q.tekst}{' '}
                {(q.zrodla ?? []).map((id) => {
                  const z = zrodla.get(id);
                  return z ? (
                    <LinkZrodla
                      key={id}
                      zrodlo={z.zrodlo}
                      etykieta={`Źródło ${z.numer}: ${z.zrodlo.tytul}`}
                    >
                      [{z.numer}]
                    </LinkZrodla>
                  ) : null;
                })}
              </li>
            ))}
          </ul>
        )}
      </Sekcja>

      <Czas kroki={kroki} />

      <Sekcja tytul="Ile to kosztuje">
        <p className="mb-1 text-sm">
          {maKosztorys
            ? 'Koszt dla Twojego domu liczy panel Kosztorys — poradnik nie podaje kwot.'
            : 'Utwórz kosztorys, żeby zobaczyć koszt dla Twojego domu.'}
        </p>
        <Przycisk className={DOTYK} onClick={naKosztorys}>
          Przejdź do kosztorysu
        </Przycisk>
      </Sekcja>

      {haslaPojec.length > 0 && (
        <Sekcja tytul="Pojęcia ze słownika">
          <ul className="flex flex-wrap gap-2">
            {haslaPojec.map((h) => (
              <li key={h.id}>
                <Przycisk className={DOTYK} onClick={() => naHaslo(h.id)}>
                  {h.termin}
                </Przycisk>
              </li>
            ))}
          </ul>
        </Sekcja>
      )}

      {poradnik.doUzupelnienia.length > 0 && (
        <Sekcja tytul="Luki w tym poradniku">
          <ul className="flex flex-col gap-2 pl-5 text-sm [list-style:disc]" data-testid="luki">
            {poradnik.doUzupelnienia.map((d) => (
              <li key={d.klucz}>
                <strong>{BRAK_ZRODLA}</strong>
                {': '}
                <span>{d.opis}</span>
              </li>
            ))}
          </ul>
        </Sekcja>
      )}

      <Sekcja tytul="Źródła">
        <ol data-testid="zrodla" className="flex flex-col gap-1 pl-5 text-sm [list-style:decimal]">
          {poradnik.zrodla.map((z) => (
            <li key={z.id}>
              <LinkZrodla zrodlo={z}>{z.tytul}</LinkZrodla>
              <span className="block text-xs text-tekst-slaby">
                {z.wydawca} · {RODZAJE[z.rodzaj]} · dostęp: {z.dostep}
                {z.licencja ? ` · licencja: ${z.licencja}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </Sekcja>
    </article>
  );
}

export function WidokHasla({
  haslo,
  zrodla,
  zastrzezenie,
  poradniki,
  naPoradnik,
}: {
  haslo: Haslo;
  zrodla: readonly Zrodlo[];
  zastrzezenie: string | undefined;
  poradniki: readonly { slug: string; tytul: string }[];
  naPoradnik: (slug: string) => void;
}) {
  const def = haslo.definicja;
  const mapa = new Map(zrodla.map((z) => [z.id, z]));
  return (
    <article aria-label={haslo.termin} data-testid="haslo">
      <div className="mb-3">
        <Plakietka status={haslo.status} />
      </div>
      <Zastrzezenie tekst={zastrzezenie} />
      {(haslo.skrot || (haslo.synonimy ?? []).length > 0) && (
        <p className="mb-2 text-sm text-tekst-slaby">
          {haslo.skrot ? `Skrót: ${haslo.skrot}. ` : ''}
          {(haslo.synonimy ?? []).length > 0
            ? `Inaczej: ${(haslo.synonimy ?? []).join(', ')}.`
            : ''}
        </p>
      )}
      {def ? (
        <p className="text-sm" data-testid="definicja">
          {def.tekst}{' '}
          {def.zrodla.map((id, i) => {
            const z = mapa.get(id);
            return z ? (
              <LinkZrodla key={id} zrodlo={z} etykieta={`Źródło ${i + 1}: ${z.tytul}`}>
                [{i + 1}]
              </LinkZrodla>
            ) : null;
          })}
        </p>
      ) : (
        <p className="text-sm font-medium" data-testid="definicja-brak">
          {BRAK_ZRODLA}
        </p>
      )}
      {def && (
        <ol className="mt-2 flex flex-col gap-1 pl-5 text-sm [list-style:decimal]">
          {def.zrodla.map((id) => {
            const z = mapa.get(id);
            return z ? (
              <li key={id}>
                <LinkZrodla zrodlo={z}>{z.tytul}</LinkZrodla>
                <span className="block text-xs text-tekst-slaby">
                  {z.wydawca} · {RODZAJE[z.rodzaj]} · dostęp: {z.dostep}
                </span>
              </li>
            ) : null;
          })}
        </ol>
      )}
      {poradniki.length > 0 && (
        <Sekcja tytul="Więcej w poradnikach">
          <ul className="flex flex-wrap gap-2">
            {poradniki.map((p) => (
              <li key={p.slug}>
                <Przycisk className={DOTYK} onClick={() => naPoradnik(p.slug)}>
                  {p.tytul}
                </Przycisk>
              </li>
            ))}
          </ul>
        </Sekcja>
      )}
    </article>
  );
}
