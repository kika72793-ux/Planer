import { formatujMDokladnie, parsujDlugosc, type Mm } from '@/wspolne/jednostki';
import { PoleLiczbowe, type WlasciwosciPolaLiczbowego } from './PoleLiczbowe';

type Wlasciwosci = Pick<WlasciwosciPolaLiczbowego, 'etykieta' | 'etykietaWidoczna' | 'dalej'> & {
  wartosc: Mm;
  naZatwierdz: (mm: Mm) => string | null;
};

const doEdycji = (mm: Mm) => formatujMDokladnie(mm).replace(' m', '');

/**
 * Pole długości: pokazuje „4,00 m” (albo „4,005 m”, gdy wartość ma milimetry), przyjmuje
 * „4,00”, „400 cm”, „4000 mm”.
 */
export function PoleDlugosci(wlasciwosci: Wlasciwosci) {
  return (
    <PoleLiczbowe
      {...wlasciwosci}
      formatuj={formatujMDokladnie}
      doEdycji={doEdycji}
      parsuj={(t) => parsujDlugosc(t)}
    />
  );
}
