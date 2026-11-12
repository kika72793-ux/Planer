import type { ComponentProps, ReactNode } from 'react';
import { fabryka, Leniwie } from './Leniwe';
import { poradnikiWlaczone } from './poradnikiFlaga';
import type { PoradnikiOdnosnik } from './PoradnikiOdnosnik';

const pojecie = fabryka(
  'Pojecie',
  () => import('./Pojecie'),
  (m) => m.Pojecie,
);

/**
 * `<Pojecie id="sso">SSO</Pojecie>` w panelach leniwych (E19-02c): do czasu wczytania kawałka
 * podpowiedzi pokazuje sam tekst. Słownik i okno poradników nie wchodzą do kawałków paneli.
 */
export function Pojecie({ id, children }: { id: string; children: ReactNode }) {
  if (!poradnikiWlaczone()) return <>{children}</>;
  return (
    <Leniwie opis="podpowiedź" cicho zastepczy={children}>
      {(proba) => {
        const P = pojecie(proba);
        return <P id={id}>{children}</P>;
      }}
    </Leniwie>
  );
}

const odnosnik = fabryka(
  'PoradnikiOdnosnik',
  () => import('./PoradnikiOdnosnik'),
  (m) => m.PoradnikiOdnosnik,
);

/**
 * Odnośnik „Poradnik” (E19-01f) przy etapie, kroku albo grupie wariantów: osobny leniwy kawałek
 * z własnym oknem; bez poradnika o widocznym statusie nie pokazuje nic.
 */
export function OdnosnikPoradnika(w: ComponentProps<typeof PoradnikiOdnosnik>) {
  return (
    <Leniwie opis="poradnik" cicho zastepczy="">
      {(proba) => {
        const O = odnosnik(proba);
        return <O {...w} />;
      }}
    </Leniwie>
  );
}
