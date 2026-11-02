import { Texture } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SWIATLO_NOCNE,
  ustawSrodowisko,
  ustawSzczegol,
  zarejestrujPowierzchnie,
  zastosujPowierzchnie,
  zwolnijTekstury,
} from '@/scena3d/grafika/materialPowierzchni';

const nowy = () => new MeshStandardNodeMaterial({ color: '#8fb56b' });

afterEach(() => {
  ustawSrodowisko(null);
  ustawSzczegol(0);
  zwolnijTekstury();
});

describe('rejestr materiałów powierzchni (E9-01, poprawka po recenzji)', () => {
  it('podwójny montaż efektów (StrictMode): materiał z `useMemo` zostaje w rejestrze', () => {
    // Materiał powstaje raz (`useMemo`), a efekt: rejestracja → sprzątanie → rejestracja.
    const m = nowy();
    let wyrejestruj = zarejestrujPowierzchnie(m);
    wyrejestruj();
    wyrejestruj = zarejestrujPowierzchnie(m);

    ustawSzczegol(1);
    expect(m.colorNode, 'teren bez tekstur po ponownym montażu').not.toBeNull();
    expect(m.roughnessNode).not.toBeNull();
    ustawSzczegol(2);
    expect(m.normalNode).not.toBeNull();
    ustawSzczegol(0);
    expect(m.colorNode).toBeNull();
    expect(m.normalNode).toBeNull();
    wyrejestruj();
  });

  it('wyrejestrowany materiał nie reaguje na zmianę trybu szczegółu', () => {
    const m = nowy();
    zarejestrujPowierzchnie(m)();
    ustawSzczegol(1);
    expect(m.colorNode).toBeNull();
  });

  it('rejestracja w trybie > 0 od razu nadaje węzły', () => {
    ustawSzczegol(1);
    const m = nowy();
    const wyrejestruj = zarejestrujPowierzchnie(m);
    expect(m.colorNode).not.toBeNull();
    wyrejestruj();
  });

  it('materiał modułowy: `dispose` wyrejestrowuje go przed zwolnieniem', () => {
    const m = zastosujPowierzchnie(nowy());
    ustawSzczegol(1);
    expect(m.colorNode).not.toBeNull();
    m.dispose();
    ustawSzczegol(0);
    expect(m.colorNode, 'po dispose nie jest już przebudowywany').not.toBeNull();
  });

  it('środowisko: tylko zarejestrowane z `srodowisko: true`, tylko do wyrejestrowania', () => {
    const z = nowy();
    const bez = nowy();
    const wyrejestruj = zarejestrujPowierzchnie(z, { srodowisko: true });
    const wyrejestrujBez = zarejestrujPowierzchnie(bez);
    ustawSrodowisko(new Texture());
    expect(z.envNode).not.toBeNull();
    expect(bez.envNode).toBeNull();
    // Materiał dodany po ustawieniu środowiska dostaje je od razu.
    const pozniej = nowy();
    const wyrejestrujPozniej = zarejestrujPowierzchnie(pozniej, { srodowisko: true });
    expect(pozniej.envNode).not.toBeNull();
    wyrejestruj();
    ustawSrodowisko(null);
    expect(z.envNode, 'wyrejestrowany nie traci środowiska').not.toBeNull();
    expect(pozniej.envNode).toBeNull();
    wyrejestrujBez();
    wyrejestrujPozniej();
  });
});

describe('światło własne nocą (E9-10)', () => {
  it('uniform nocy zaczyna od 0 (dzień), a materiał ze `swiecenie` dostaje węzeł emisji w każdym trybie', () => {
    expect(SWIATLO_NOCNE.value).toBe(0);
    const swieci = nowy();
    const zwykly = nowy();
    const wyrejestruj = zarejestrujPowierzchnie(swieci, { swiecenie: true });
    const wyrejestrujZwykly = zarejestrujPowierzchnie(zwykly);
    for (const tryb of [0, 1, 2] as const) {
      ustawSzczegol(tryb);
      expect(swieci.emissiveNode, `tryb ${tryb}`).not.toBeNull();
      expect(zwykly.emissiveNode, `tryb ${tryb}`).toBeNull();
    }
    wyrejestruj();
    wyrejestrujZwykly();
  });

  it('wyrejestrowany materiał zostaje z dotychczasowym węzłem emisji (nie jest już przebudowywany)', () => {
    const m = nowy();
    const wyrejestruj = zarejestrujPowierzchnie(m, { swiecenie: true });
    const przed = m.emissiveNode;
    wyrejestruj();
    ustawSzczegol(1);
    expect(m.emissiveNode).toBe(przed);
  });

  it('materiał modułowy ze `swiecenie` (zastosujPowierzchnie) ma emisję od razu', () => {
    const m = zastosujPowierzchnie(nowy(), { swiecenie: true });
    expect(m.emissiveNode).not.toBeNull();
    m.dispose();
  });
});
