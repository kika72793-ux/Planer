import { formatujKat, type SetneStopnia } from '@/wspolne/jednostki';
import { PoleLiczbowe, type WlasciwosciPolaLiczbowego } from './PoleLiczbowe';
import { parsujLeniwie } from './wyrazeniaLeniwe';

type Wlasciwosci = Pick<WlasciwosciPolaLiczbowego, 'etykieta' | 'etykietaWidoczna' | 'dalej'> & {
  wartosc: SetneStopnia;
  naZatwierdz: (kat: SetneStopnia) => string | null;
};

/** Pole kąta: pokazuje „90°”, przyjmuje „90”, „87,5”, „87,25°” (dokładność 0,01°) i wyrażenia („45+45”). */
export function PoleKata(wlasciwosci: Wlasciwosci) {
  return (
    <PoleLiczbowe
      {...wlasciwosci}
      formatuj={formatujKat}
      doEdycji={(k) => formatujKat(k).replace('°', '')}
      parsuj={(t) => parsujLeniwie(t, true)}
    />
  );
}
