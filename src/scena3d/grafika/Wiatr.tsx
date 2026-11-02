import { useFrame } from '@react-three/fiber';
import { WIATR } from './materialRoslin';

/**
 * Wiatr (E9-04): ustawia wspólne uniformy materiałów roślinności — czas i siłę. Siła 1 tylko w
 * spacerze na poziomach z wiatrem (`aktywny`); poza spacerem 0, więc scena w orbicie jest
 * deterministyczna (zrzuty, testy) i nie ma powodu do dodatkowych klatek. Wiatr **nie zamawia
 * klatek** (`frameloop="demand"`): koronie i trawie porusza się tyle, ile klatek powstaje przy ruchu
 * pieszego; w bezruchu scena stoi (oszczędność baterii, ADR-025).
 */
export function Wiatr({ aktywny }: { aktywny: boolean }) {
  useFrame(() => {
    WIATR.czas.value = (performance.now() / 1000) % 3600;
    WIATR.sila.value = aktywny ? 1 : 0;
  });
  return null;
}
