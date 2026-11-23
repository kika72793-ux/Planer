#!/usr/bin/env python3
"""Niezależne obliczenie wzorca energia-dom (E22-06b) — bez kodu aplikacji, na fractions.Fraction.

Zapisuje energia-dom.planer.json (schemat 19, 5 przegród), energia-dom.oczekiwane.json
(U, granica, odległość, status) i szkielet zestawu FIKCYJNEGO (akt TEST, granice zmyślone — nie
prawo) do energia-dom.reguly-fikcyjne.json. Pole `regulyFikcyjne` tego pliku (ocena reguł
działki na pustym projekcie) jest wpisane jednorazowo z wyniku silnika i skrypt je zachowuje.
Jednostki: mm, λ mW/(m·K), rs 1e-4 m²·K/W, U mW/(m²·K); U = 1000/(Σ d/λ + rs/1e4), połówkowo w górę.
Uruchomienie z katalogu tests/wzorcowe: python3 -I energia-licz.py
"""
import json
import math
import os
from fractions import Fraction

KAT = os.path.dirname(os.path.abspath(__file__))
DZIEN = "2027-03-01"


def polowkowo(x):
    return math.floor(x + Fraction(1, 2))


def u(warstwy, rs):
    r = sum((Fraction(d, l) for d, l in warstwy), Fraction(0)) + Fraction(rs, 10000)
    return polowkowo(Fraction(1000) / r)


def w(nazwa, d, l):
    return {"name": nazwa, "thickness": d, "lambda": l}


# id, rodzaj, nazwa, warstwy (mm, mW/(m·K)), rs, uValue, granica u-max (None — brak reguły)
PRZEGRODY = [
    ("sciana-zew", "wall", "Ściana zewnętrzna", [("Tynk", 15, 700), ("Mur", 120, 770), ("Ocieplenie", 150, 40)], 1300, None, 300),
    ("dach", "roof", "Dach", [("Krokwie", 200, 130), ("Wełna", 200, 40)], 1000, None, 150),
    ("podloga-grunt", "floor-ground", "Podłoga na gruncie", [("Beton", 100, 1000), ("Styropian", 80, 35)], 1700, None, None),
    ("strop-nieogrzewany", "ceiling-unheated", "Strop pod nieogrzewanym", [("Płyta", 180, 1700)], None, None, None),
    ("okno-1", "window", "Okno", None, None, 1100, 1100),
]

partitions, przegrody = [], []
for pid, kind, nazwa, warstwy, rs, uv, umax in PRZEGRODY:
    p = {"id": pid, "kind": kind, "name": nazwa}
    if rs is not None:
        p["rs"] = rs
    if warstwy is not None:
        p["layers"] = [w(n, d, l) for n, d, l in warstwy]
    if uv is not None:
        p["uValue"] = uv
    partitions.append(p)
    uu = uv if uv is not None else (u([(d, l) for _, d, l in warstwy], rs) if rs is not None else None)
    o = {"przegrodaId": pid, "uMW": uu, "uMaxMW": umax}
    if uu is None:
        o.update(status="brak-danych", powod="brak-rs", odlegloscMW=None)
    elif umax is None:
        o.update(status="brak-danych", powod="czeka-na-tekst", odlegloscMW=None)
    else:
        o.update(status="spelnia" if uu <= umax else "nie-spelnia", odlegloscMW=umax - uu)
    przegrody.append(o)

projekt = {
    "schemaVersion": 19,
    "units": "mm",
    "site": {
        "source": "manual",
        "boundary": [[0, 0], [20000, 0], [20000, 30000], [0, 30000]],
        "north": 0,
        "road": {"edge": 0},
        "rules": {"preset": "WT-2024", "overrides": {}},
    },
    "objects": [],
    "dimensions": [],
    "history": [],
    "procedures": {},
    "energy": {"partitions": partitions},
}
AKT = {"publikator": "Dz.U.", "rok": 2000, "pozycja": 9999, "tytul": "Akt TEST (fikcyjny)"}


def regula(kind, umax):
    return {
        "id": f"u-{kind}-v1", "klucz": f"u-{kind}", "nazwa": f"U {kind} (fikcyjne)",
        "rodzaj": "przenikanie-przegrody", "akt": AKT, "jednostka": {"paragraf": "2", "ustep": "1"},
        "cytat": "Przykładowy tekst testowy, który nie jest przepisem prawa.",
        "progi": [{"nazwa": "u-max", "wartosc": umax, "jednostka": "mW-m2K"}],
        "warunki": {"przegrody": [kind]}, "obowiazujeOd": "2001-01-01", "obowiazujeDo": None,
        "weryfikacja": {"status": "zweryfikowana", "data": "2026-01-01", "kto": "test", "tekstJednolity": AKT},
    }


sciezka_reg = os.path.join(KAT, "energia-dom.reguly-fikcyjne.json")
poprzednie = []
if os.path.exists(sciezka_reg):
    poprzednie = json.load(open(sciezka_reg, encoding="utf-8")).get("regulyFikcyjne", [])
reguly = {
    "opis": "Zestaw FIKCYJNY (akt TEST, granice U zmyślone — nie są prawem) dla energia-dom; regulyFikcyjne — ocena reguł działki (tests/fikstury/reguly/zestaw-fikcyjny.json, bez obiektów).",
    "zestaw": {
        "id": "TEST-U", "nazwa": "Zestaw testowy U", "wersja": "1.0.0", "stanPrawnyNa": "2026-01-01",
        "tekstyJednolite": [AKT],
        "doUzupelnienia": [{
            "klucz": "wt-u-floor-ground", "opis": "U podłogi na gruncie — czeka na tekst jednolity",
            "zadanie": "E22-06d", "rodzaj": "przenikanie-przegrody",
            "progiDoWpisania": [{"nazwa": "u-max", "jednostka": "mW-m2K"}],
        }],
        "reguly": [regula(k, m) for _, k, _, _, _, _, m in PRZEGRODY if m is not None],
    },
    "regulyFikcyjne": poprzednie,
}
oczekiwane = {
    "opis": "U 5 przegród policzone niezależnie od kodu (fractions, energia-licz.py); granice z zestawu fikcyjnego.",
    "dzien": DZIEN,
    "przegrody": przegrody,
}
for nazwa, dane in (("planer", projekt), ("reguly-fikcyjne", reguly), ("oczekiwane", oczekiwane)):
    with open(os.path.join(KAT, f"energia-dom.{nazwa}.json"), "w", encoding="utf-8") as f:
        json.dump(dane, f, ensure_ascii=False, indent=2)
        f.write("\n")
