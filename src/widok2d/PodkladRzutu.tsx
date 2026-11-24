import { macierzObrazu, type Podklad } from '@/ui/podklad';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';

/** Obraz podkładu pod granicą i obiektami (leniwy kawałek poza JS startowym). */
export default function PodkladRzutu({
  podklad,
  kamera,
  rozmiar,
}: {
  podklad: Podklad;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  return (
    <image
      href={podklad.obraz}
      width={podklad.szerokoscPx}
      height={podklad.wysokoscPx}
      transform={`matrix(${macierzObrazu(podklad, (p) => swiatNaEkran(kamera, rozmiar, p)).join(' ')})`}
      opacity={podklad.przezroczystosc}
      preserveAspectRatio="none"
      pointerEvents="none"
      data-testid="podklad-rzutu"
      data-skala={podklad.skala}
    />
  );
}
