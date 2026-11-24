/**
 * Zaznaczanie w 3D (ADR-026) — część czysta, bez Reacta i Three.js.
 * `idTrafienia`: id obiektu z trafionego węzła; `RozpoznawanieKlikniecia`: odróżnia kliknięcie
 * od przeciągnięcia orbity i od szczypania.
 */

/**
 * Największe przesunięcie (px CSS) od wciśnięcia, które nadal jest kliknięciem. Dotyk jak na rzucie 2D
 * (E20-01d): ruch < 8 px = stuknięcie, ≥ 8 px już nie.
 * Mysz i pióro: ruch ≤ próg = kliknięcie.
 */
export const PROG_KLIKU_PX = { mysz: 6, pioro: 6, dotyk: 8 } as const;

/**
 * Id obiektu trafionego węzła: `userData.idObiektu` (zwykły model) albo
 * `userData.idObiektow[instanceId]` (instancje, ADR-025). Brak id albo `instanceId` poza
 * zakresem → `null`.
 */
export function idTrafienia(
  userData: Readonly<Record<string, unknown>>,
  instanceId?: number,
): string | null {
  const lista = userData['idObiektow'];
  if (Array.isArray(lista)) {
    if (instanceId === undefined || !Number.isInteger(instanceId)) return null;
    const id: unknown = lista[instanceId];
    return typeof id === 'string' && instanceId >= 0 ? id : null;
  }
  const id = userData['idObiektu'];
  return typeof id === 'string' ? id : null;
}

export interface WskaznikZdarzenia {
  pointerId: number;
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
}

interface Poczatek {
  x: number;
  y: number;
  typ: keyof typeof PROG_KLIKU_PX;
  /** Największe dotąd oddalenie od punktu wciśnięcia (px). */
  maks: number;
}

const typWskaznika = (t: string): keyof typeof PROG_KLIKU_PX =>
  t === 'touch' ? 'dotyk' : t === 'pen' ? 'pioro' : 'mysz';

/**
 * Śledzi wskaźniki kontenera sceny. `gora` zwraca `true`, gdy zakończony gest to kliknięcie:
 * przycisk główny, w trakcie gestu tylko jeden wskaźnik, największe przesunięcie w trakcie gestu w granicach progu typu wskaźnika.
 */
export class RozpoznawanieKlikniecia {
  private readonly aktywne = new Map<number, Poczatek>();
  private wielu = false;

  dol(e: WskaznikZdarzenia): void {
    if (this.aktywne.size === 0) this.wielu = false;
    this.aktywne.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      typ: e.button === 0 ? typWskaznika(e.pointerType) : 'mysz',
      maks: 0,
    });
    // Inny przycisk niż główny nie jest kliknięciem: oznaczamy przez `wielu`.
    if (e.button !== 0 || this.aktywne.size > 1) this.wielu = true;
  }

  /** Wywoływać z pointermove: zapamiętuje największe oddalenie od startu (ruch tam i z powrotem). */
  ruch(e: WskaznikZdarzenia): void {
    const p = this.aktywne.get(e.pointerId);
    if (p) p.maks = Math.max(p.maks, Math.hypot(e.clientX - p.x, e.clientY - p.y));
  }

  gora(e: WskaznikZdarzenia): boolean {
    const p = this.aktywne.get(e.pointerId);
    if (!p) return false;
    this.aktywne.delete(e.pointerId);
    const ok = !this.wielu && e.button === 0;
    if (this.aktywne.size === 0) this.wielu = false;
    if (!ok) return false;
    const d = Math.max(p.maks, Math.hypot(e.clientX - p.x, e.clientY - p.y));
    return p.typ === 'dotyk' ? d < PROG_KLIKU_PX.dotyk : d <= PROG_KLIKU_PX[p.typ];
  }

  anuluj(pointerId: number): void {
    this.aktywne.delete(pointerId);
    this.wielu = true;
    if (this.aktywne.size === 0) this.wielu = false;
  }
}
