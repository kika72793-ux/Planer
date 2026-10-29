import { Component, Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import type { Projekt } from '@/projekt/schemat';
import { Bryly } from './Bryly';
import { HakTestowy } from './HakTestowy';
import { profilJakosci } from './jakosc';
import { Kamera } from './Kamera';
import { modelSceny } from './model';
import { Modele } from './Modele';
import { Swiatla } from './Swiatla';
import { Teren } from './Teren';

const FOV = 45;

function Komunikat({ tresc, dzialanie }: { tresc: string; dzialanie?: ReactNode }) {
  return (
    <div
      role="alert"
      data-testid="scena-3d-komunikat"
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-100 p-6 text-center text-stone-800"
    >
      <p>{tresc}</p>
      {dzialanie}
    </div>
  );
}

/** Błąd tworzenia kontekstu WebGL (R3F rzuca go z `Canvas`; treść zależy od przeglądarki). */
function czyBladWebGL(blad: unknown): boolean {
  const tresc = blad instanceof Error ? `${blad.name} ${blad.message}` : String(blad);
  return /webgl|rendering context|graphics context/i.test(tresc);
}

/** Łapie błędy sceny: osobny komunikat dla braku WebGL i dla innych błędów (z ponowieniem). */
class GranicaSceny extends Component<
  { children: ReactNode },
  { blad: unknown; jest: boolean; proba: number }
> {
  override state = { blad: null as unknown, jest: false, proba: 0 };
  static getDerivedStateFromError(blad: unknown) {
    return { blad, jest: true };
  }
  override render() {
    if (!this.state.jest) {
      return <Fragment key={this.state.proba}>{this.props.children}</Fragment>;
    }
    if (czyBladWebGL(this.state.blad)) {
      return (
        <Komunikat tresc="Nie można uruchomić widoku 3D: przeglądarka lub urządzenie nie udostępnia WebGL. Rzut 2D działa dalej." />
      );
    }
    return (
      <Komunikat
        tresc="Widok 3D przestał działać z powodu błędu. Rzut 2D działa dalej."
        dzialanie={
          <button
            type="button"
            onClick={() => this.setState((s) => ({ blad: null, jest: false, proba: s.proba + 1 }))}
            className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
          >
            Spróbuj ponownie
          </button>
        }
      />
    );
  }
}

/** Utrata kontekstu WebGL (np. brak pamięci GPU): komunikat i próba przywrócenia. */
function ObslugaKontekstu({ naZmiane }: { naZmiane: (utracony: boolean) => void }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const el = gl.domElement;
    const utrata = (e: Event) => {
      e.preventDefault();
      naZmiane(true);
    };
    const powrot = () => {
      naZmiane(false);
      invalidate();
    };
    el.addEventListener('webglcontextlost', utrata);
    el.addEventListener('webglcontextrestored', powrot);
    return () => {
      el.removeEventListener('webglcontextlost', utrata);
      el.removeEventListener('webglcontextrestored', powrot);
    };
  }, [gl, invalidate, naZmiane]);
  return null;
}

/**
 * Scena 3D projektu (ADR-021). Tylko czyta projekt (właściwość), niczego nie zapisuje.
 * Rysuje się na żądanie (`frameloop="demand"`): po zmianie projektu, ruchu kamery i rozmiaru.
 */
export default function Scena3D({
  projekt,
  kluczDopasowania = 0,
}: {
  projekt: Projekt;
  /** Zmiana (np. wczytanie pliku) dopasowuje kamerę do nowej działki. */
  kluczDopasowania?: number;
}) {
  const model = useMemo(() => modelSceny(projekt), [projekt]);
  const jakosc = useMemo(
    () => profilJakosci(window.matchMedia?.('(pointer: coarse)').matches ?? false),
    [],
  );
  const [dopasowania, ustawDopasowania] = useState(0);
  const [utracony, ustawUtracony] = useState(false);
  const [proba, ustawProbe] = useState(0);

  return (
    <GranicaSceny>
      <div
        role="region"
        aria-label="Widok 3D"
        data-testid="scena-3d"
        className="relative h-full w-full"
      >
        <Canvas
          key={proba}
          frameloop="demand"
          shadows
          dpr={jakosc.dpr}
          camera={{ fov: FOV, near: 0.1, far: 2000 }}
          style={{ touchAction: 'none' }}
        >
          <ObslugaKontekstu naZmiane={ustawUtracony} />
          <color attach="background" args={['#dbeafe']} />
          <Swiatla slonce={model.slonce} rozmiarCieni={jakosc.rozmiarCieni} />
          <Teren teren={model.teren} />
          <Modele obiekty={projekt.objects} srodek={model.srodek} />
          <Bryly bryly={model.bryly} />
          <Kamera
            obwiednia={model.obwiednia}
            srodek={model.srodek}
            dopasowania={dopasowania}
            kluczDopasowania={kluczDopasowania}
          />
          {import.meta.env.MODE === 'e2e' && (
            <HakTestowy teren={model.teren.dzialka} srodek={model.srodek} />
          )}
        </Canvas>
        <button
          type="button"
          onClick={() => ustawDopasowania((n) => n + 1)}
          className="absolute top-2 right-2 rounded border border-stone-300 bg-white/90 px-3 py-1.5 text-sm hover:bg-stone-100"
        >
          Dopasuj widok
        </button>
        {utracony && (
          <Komunikat
            tresc="Utracono kontekst grafiki (WebGL). Poczekaj chwilę albo odśwież widok."
            dzialanie={
              <button
                type="button"
                onClick={() => {
                  ustawUtracony(false);
                  ustawProbe((n) => n + 1);
                }}
                className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
              >
                Odśwież widok 3D
              </button>
            }
          />
        )}
      </div>
    </GranicaSceny>
  );
}
