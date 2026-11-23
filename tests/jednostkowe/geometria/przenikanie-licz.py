#!/usr/bin/env python3
"""Niezależne obliczenie U przegród (E22-06a) — bez kodu aplikacji, na fractions.Fraction.

Jednostki: grubość mm, λ mW/(m·K), rs w 1e-4 m²·K/W, U w mW/(m²·K).
R = Σ d/λ + rs/10000 [m²·K/W];  U = 1000 / R;  zaokrąglenie połówkowo w górę (floor(x + 1/2)).
Uruchomienie: python3 -I przenikanie-licz.py > przenikanie.oczekiwane.json
"""
import json
import math
import random
from fractions import Fraction


def polowkowo(x: Fraction) -> int:
    return math.floor(x + Fraction(1, 2))


def licz(warstwy, rs):
    r = sum((Fraction(d, l) for d, l in warstwy), Fraction(0)) + Fraction(rs, 10000)
    return {
        "uMW": polowkowo(Fraction(1000) / r),
        "rDziesiecioTysiecznych": polowkowo(r * 10000),
    }


# Przypadki ręczne (granice) + deterministyczne losowe do 30.
PRZYPADKI = [
    ([(1, 1)], 1),
    ([(1, 5000)], 1),
    ([(2000, 1)], 100000),
    ([(2000, 5000)], 100000),
    ([(1, 1), (1, 5000)], 1),
    ([(250, 40)], 1700),
    ([(120, 770), (200, 40), (10, 800)], 1300),
    ([(1, 1)] * 12, 100000),
    ([(2000, 1)] * 12, 1),
    ([(1, 5000)] * 12, 1),
    ([(3, 7), (11, 13), (17, 19)], 7),
    ([(100, 3)], 2),  # R = 100/3 + 0.0002 — dolne zaokrąglenie
    ([(1, 3), (1, 3), (1, 3)], 10000),  # suma = 1
    ([(500, 1000)], 5000),  # d/λ = 0,5; R = 1,0 -> U = 1000 dokładnie
    ([(1, 2000)], 5000),  # blisko połówki
]
rng = random.Random(2206)
while len(PRZYPADKI) < 30:
    n = rng.randint(1, 12)
    PRZYPADKI.append(
        ([(rng.randint(1, 2000), rng.randint(1, 5000)) for _ in range(n)], rng.randint(1, 100000))
    )

wynik = [
    {"warstwy": [{"gruboscMm": d, "lambdaMW": l} for d, l in w], "rs": rs, **licz(w, rs)}
    for w, rs in PRZYPADKI
]
print(json.dumps(wynik, indent=1))
