// Klient ULDK, import granicy i podgląd działki w jednym kawałku — doczytywany przy pierwszym
// szukaniu działki (`ZnajdzDzialke`), poza budżetem JS startowego (E9-11b). Jeden plik = jeden
// adres kawałka, więc ponowienie po błędzie (`wczytajKawalek`) działa jak dla innych sekcji.
export { importujGraniceUldk } from '@/projekt/importUldk';
export { pobierzDzialke } from '@/uslugi/uldk';
export { PodgladDzialki } from './PodgladDzialki';
export { importujDzialke } from './importDzialki';
