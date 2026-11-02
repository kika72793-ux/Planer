import { DoubleSide } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { afterEach, describe, expect, it } from 'vitest';
import { POZIOMY_JAKOSCI, poziomJakosci, promienTrawy, wymuszenieTrawy } from '@/scena3d/jakosc';
import { ustawSzczegol, zarejestrujPowierzchnie } from '@/scena3d/grafika/materialPowierzchni';
import {
  makroTerenu,
  materialKorony,
  materialTrawy,
  WIATR,
  zanikTrawy,
} from '@/scena3d/grafika/materialRoslin';
import { RODZAJE_KORON } from '@/scena3d/grafika/roslinnosc';

const R = POZIOMY_JAKOSCI.map((p) => p.roslinnosc);

describe('roślinność i teren w poziomach jakości (E9-04)', () => {
  it('tabela: bogate bryły, wiatr, trawa, makro szum, obrzeże', () => {
    expect(R.map((r) => r.bogate)).toEqual([true, true, true, false, false]);
    expect(R.map((r) => r.wiatr)).toEqual([true, true, true, false, false]);
    expect(R.map((r) => r.trawaPromienM)).toEqual([15, 10, 0, 0, 0]);
    expect(R.map((r) => r.makro)).toEqual([true, true, true, false, false]);
    expect(R.map((r) => r.obrzeze)).toEqual([true, true, true, true, false]);
  });

  it('każdy efekt da się wyłączyć poziomem; poziom 4 wraca do wyglądu sprzed E9-04', () => {
    expect(R.at(-1)).toEqual({
      bogate: false,
      lodProg: 0,
      wiatr: false,
      trawaPromienM: 0,
      trawaKomorkaM: 0,
      makro: false,
      obrzeze: false,
    });
  });

  it('niższy poziom nigdy nie włącza efektu, którego wyższy nie ma (monotonicznie)', () => {
    for (let i = 1; i < R.length; i++) {
      const [w, n] = [R[i - 1], R[i]] as [(typeof R)[number], (typeof R)[number]];
      for (const k of ['bogate', 'wiatr', 'makro', 'obrzeze'] as const) {
        expect(!n[k] || w[k], `${k}: poziom ${i}`).toBe(true);
      }
      expect(n.trawaPromienM).toBeLessThanOrEqual(w.trawaPromienM);
    }
  });

  it('zależności: wiatr tylko z bogatymi bryłami, trawa ma gęstość, bogate bryły mają próg LOD', () => {
    for (const r of R) {
      if (r.wiatr) expect(r.bogate).toBe(true);
      if (r.trawaPromienM > 0) expect(r.trawaKomorkaM).toBeGreaterThan(0);
      if (r.bogate) expect(r.lodProg).toBeGreaterThan(0);
    }
  });

  it('LOD: na niższych poziomach pełna bryła tylko bliżej (próg rośnie), trawa rzadsza', () => {
    expect(R[0]?.lodProg).toBeLessThan(R[1]?.lodProg as number);
    expect(R[1]?.lodProg).toBeLessThan(R[2]?.lodProg as number);
    expect(R[0]?.trawaKomorkaM).toBeLessThan(R[1]?.trawaKomorkaM as number);
  });

  it('numer poziomu spoza tabeli → najbliższy poziom', () => {
    expect(poziomJakosci(-1).roslinnosc).toBe(R[0]);
    expect(poziomJakosci(9).roslinnosc).toBe(R[4]);
  });
});

describe('trawa a renderowanie programowe (E9-04)', () => {
  const sprzet = { programowy: false, reczny: false, wymuszenie: null };

  it('na prawdziwym GPU promień z tabeli poziomu, niezależnie od trybu', () => {
    expect([0, 1, 2, 3, 4].map((p) => promienTrawy(p, sprzet))).toEqual([15, 10, 0, 0, 0]);
    expect(promienTrawy(0, { ...sprzet, reczny: true })).toBe(15);
  });

  it('renderowanie programowe w trybie Auto: bez trawy; ręczny wybór poziomu znosi ograniczenie', () => {
    const programowy = { programowy: true, reczny: false, wymuszenie: null };
    expect([0, 1, 2].map((p) => promienTrawy(p, programowy))).toEqual([0, 0, 0]);
    expect([0, 1, 2, 3, 4].map((p) => promienTrawy(p, { ...programowy, reczny: true }))).toEqual([
      15, 10, 0, 0, 0,
    ]);
  });

  it('?trawa=1 znosi ograniczenie (poziom nadal decyduje o promieniu), ?trawa=0 wyłącza trawę zawsze', () => {
    const programowy = { programowy: true, reczny: false, wymuszenie: true };
    expect([0, 1, 2].map((p) => promienTrawy(p, programowy))).toEqual([15, 10, 0]);
    expect(promienTrawy(0, { ...sprzet, wymuszenie: false })).toBe(0);
    expect(promienTrawy(0, { programowy: true, reczny: true, wymuszenie: false })).toBe(0);
  });

  it('wymuszenieTrawy czyta tylko wartości 1 i 0', () => {
    expect(wymuszenieTrawy('?trawa=1')).toBe(true);
    expect(wymuszenieTrawy('?diagnostyka=1&trawa=0')).toBe(false);
    for (const q of ['', '?trawa=', '?trawa=2', '?trawa=tak', '?inne=1']) {
      expect(wymuszenieTrawy(q), q).toBeNull();
    }
  });
});

describe('materiały roślinności (E9-04)', () => {
  afterEach(() => ustawSzczegol(0));

  it('materiał korony: jeden na rodzaj, z pozycją (LOD, kształt, wiatr) i cieniem bez wiatru', () => {
    for (const r of RODZAJE_KORON) {
      const m = materialKorony(r);
      expect(materialKorony(r)).toBe(m);
      expect(m.vertexColors).toBe(true);
      expect(m.positionNode).not.toBeNull();
      expect(m.castShadowPositionNode).not.toBeNull();
      // Cień statyczny nie może zapamiętać chwilowego wychylenia: inny węzeł niż w widoku.
      expect(m.castShadowPositionNode).not.toBe(m.positionNode);
    }
    expect(materialKorony('korona-lisciasta')).not.toBe(materialKorony('krzew'));
  });

  it('odcień drzewa zostaje w każdym trybie szczegółu (kolor materiału ma węzeł)', () => {
    const m = materialKorony('korona-lisciasta');
    for (const tryb of [0, 1, 2] as const) {
      ustawSzczegol(tryb);
      expect(m.colorNode, `tryb ${tryb}`).not.toBeNull();
    }
  });

  it('mnożnik koloru dotyczy tylko materiału, który go ma', () => {
    const zwykly = new MeshStandardNodeMaterial();
    const zMnoznikiem = new MeshStandardNodeMaterial();
    const w1 = zarejestrujPowierzchnie(zwykly);
    const w2 = zarejestrujPowierzchnie(zMnoznikiem, { mnoznik: makroTerenu });
    expect(zwykly.colorNode).toBeNull();
    expect(zMnoznikiem.colorNode).not.toBeNull();
    ustawSzczegol(1);
    expect(zwykly.colorNode).not.toBeNull();
    expect(zMnoznikiem.colorNode).not.toBe(zwykly.colorNode);
    // Po wyrejestrowaniu materiał nie jest przebudowywany (mnożnik też znika).
    w2();
    const stary = zMnoznikiem.colorNode;
    ustawSzczegol(2);
    expect(zMnoznikiem.colorNode).toBe(stary);
    w1();
  });

  it('materiał trawy: jeden na promień, dwustronny, z normalną w górę i pozycją z zanikiem', () => {
    const m = materialTrawy(15);
    expect(materialTrawy(15)).toBe(m);
    expect(materialTrawy(10)).not.toBe(m);
    expect(m.side).toBe(DoubleSide);
    expect(m.vertexColors).toBe(true);
    expect(m.normalNode).not.toBeNull();
    expect(m.positionNode).not.toBeNull();
    expect(m.colorNode).not.toBeNull();
    expect(zanikTrawy(15)).toBeDefined();
  });

  it('wiatr: uniformy startują wyłączone (siła 0), więc scena w orbicie jest deterministyczna', () => {
    expect(WIATR.sila.value).toBe(0);
    expect(WIATR.czas.value).toBe(0);
  });
});
