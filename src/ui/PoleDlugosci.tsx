import { formatujMDokladnie, type Mm } from '@/wspolne/jednostki';
import { parsujLeniwie } from './wyrazeniaLeniwe';
import { PoleLiczbowe, type WlasciwosciPolaLiczbowego } from './PoleLiczbowe';

type Wlasciwosci = Pick<WlasciwosciPolaLiczbowego, 'etykieta' | 'etykietaWidoczna' | 'dalej'> & {
  wartosc: Mm;
  naZatwierdz: (mm: Mm) => string | null;
};

const doEdycji = (mm: Mm) => formatujMDokladnie(mm).replace(' m', '');

/**
 * Pole długości: pokazuje „4,00 m” (albo „4,005 m”, gdy wartość ma milimetry), przyjmuje
 * „4,00”, „400 cm”, „4000 mm” i wyrażenia („22+3”, „2 m + 30 cm”; E23-09b).
 */
export function PoleDlugosci(wlasciwosci: Wlasciwosci) {
  return (
    <PoleLiczbowe
      {...wlasciwosci}
      formatuj={formatujMDokladnie}
      doEdycji={doEdycji}
      parsuj={(t) => parsujLeniwie(t, false)}
    />
  );
}
