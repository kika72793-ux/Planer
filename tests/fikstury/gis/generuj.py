#!/usr/bin/env python3
"""Generator fikstur proxy `api/gis` (E11-01b) — NIE używa kodu aplikacji; wynik jest w repozytorium.

Kafle: kafel-a.jpg, kafel-b.jpg (JPEG 16x16, różne kolory), kafel-c.png (PNG, „zły typ”).
NMT (format wg dokumentacji GetHByPointList — PRZYKŁADOWY): wpisy „x y h” rozdzielone przecinkami,
x = PÓŁNOC, y = WSCHÓD, h w m; brak danych = -9999. Siatki wierszami od południa.
Uruchomienie: python3 -I tests/fikstury/gis/generuj.py
"""
import os
from decimal import Decimal as D
from PIL import Image

K = os.path.dirname(os.path.abspath(__file__))


def kafel(nazwa, kolor, format):
    Image.new('RGB', (16, 16), kolor).save(os.path.join(K, nazwa), format)


kafel('kafel-a.jpg', (200, 40, 40), 'JPEG')
kafel('kafel-b.jpg', (40, 200, 40), 'JPEG')
kafel('kafel-c.png', (40, 40, 200), 'PNG')


def siatka(nazwa, e0, n0, krok, kolumny, wiersze, h):
    wpisy = []
    for j in range(wiersze):
        for i in range(kolumny):
            e, n = e0 + i * krok, n0 + j * krok
            wpisy.append(f'{n} {e} {h(i, j, e, n)}')
    with open(os.path.join(K, nazwa), 'w', encoding='utf-8') as f:
        f.write(','.join(wpisy) + '\n')


# Płaszczyzna 4x3, krok 2 m: spadek niesymetryczny (0,5 m na kolumnę, 0,25 m na wiersz).
siatka('nmt-plaszczyzna.txt', 500000, 400000, 2, 4, 3,
       lambda i, j, e, n: f'{D("105.37") + D("0.5") * i + D("0.25") * j:.2f}')
# Stożek 5x5, krok 1 m: szczyt 120 m w środku, 0,5 m spadku na węzeł (odległość maksimum).
siatka('nmt-stozek.txt', 500000, 400000, 1, 5, 5,
       lambda i, j, e, n: f'{D(120) - D("0.5") * max(abs(i - 2), abs(j - 2)):.2f}')
# Braki danych: 3x2, dwa węzły -9999.
siatka('nmt-braki.txt', 500000, 400000, 1, 3, 2,
       lambda i, j, e, n: '-9999' if (i, j) in ((1, 0), (2, 1)) else f'{100 + i + j}.00')
# Zaokrąglenia: 3x1.
siatka('nmt-zaokraglenie.txt', 500000, 400000, 1, 3, 1,
       lambda i, j, e, n: ['105.37', '105.3755', '-0.0004'][i])
with open(os.path.join(K, 'nmt-zly-format.txt'), 'w', encoding='utf-8') as f:
    f.write('<html><body>Błąd usługi</body></html>\n')
