/**
 * Zestawy odpowiedzi kreatora (E14-03c) z oczekiwanymi id propozycji na działce demo
 * (`demo-20x48.planer.json`). Wspólne dla e2e (`kreator-domu.spec.ts`: interfejs daje te same 3 id)
 * i testu jednostkowego `tests/jednostkowe/app/kreatorZestawy.test.ts` (te id zgadzają się z
 * `dobierzUklady` na prawdziwym katalogu). Moduł e2e nie może importować `src/gotowce` wprost —
 * ładowanie danych JSON przez Node nie działa — dlatego porównanie idzie dwuetapowo.
 * Przypadki tabeli 03a używają katalogu testowego 9 układów i innych id opcji, więc tu zestawy
 * odpowiadają im sensem (mały dom / rodzina z poddaszem / bliźniak z budżetem).
 */
export interface ZestawKreatora {
  nazwa: string;
  wybory: Record<string, string>;
  /** [kwota w zł, koszt 1 m² w zł] — teksty jak w polach. */
  budzet?: [string, string];
  /** Kwota i koszt 1 m² w groszach (to samo co `budzet`). */
  budzetGr?: { kwotaGr: number; stawkaGrZaM2: number };
  id: string[];
}

export const ZESTAWY_KREATORA: ZestawKreatora[] = [
  {
    nazwa: 'mały parterowy bez garażu',
    wybory: { osoby: 'jedna-dwie', kondygnacje: 'parterowy', garaz: 'nie' },
    id: [
      'parterowy-1-sypialnia-gabinet-kompakt',
      'parterowy-2-sypialnie-gabinet-dwuspadowy',
      'parterowy-2-sypialnie-jednospadowy',
    ],
  },
  {
    nazwa: 'rodzina z poddaszem, gabinet i garaż',
    wybory: { osoby: 'piec-szesc', kondygnacje: 'poddasze', garaz: 'tak', gabinet: 'tak' },
    id: [
      'poddasze-3-sypialnie-gabinet-garaz-dwuspadowy',
      'parterowy-3-sypialnie-gabinet-garaz-czterospadowy',
      'pietrowy-4-sypialnie-gabinet-garaz-czterospadowy',
    ],
  },
  {
    nazwa: 'bliźniak z budżetem 900 000 zł przy 6 000 zł/m² (najwyżej 150 m²)',
    wybory: { osoby: 'trzy-cztery', kondygnacje: 'blizniak' },
    budzet: ['900 000', '6000'],
    budzetGr: { kwotaGr: 90_000_000, stawkaGrZaM2: 600_000 },
    id: [
      'blizniak-para-parterowy-po-2-sypialnie',
      'blizniak-segment-poddasze-3-sypialnie',
      'blizniak-segment-pietrowy-3-sypialnie',
    ],
  },
];
