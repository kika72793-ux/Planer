#!/usr/bin/env python3
"""Niezależny wzorzec linków „sprawdź w sklepie” (E18-02a): kodowanie frazy jak encodeURIComponent
(bez znaków -_.!~*'()). Uruchomienie: python3 tests/wzorcowe/linki-licz.py > tests/wzorcowe/linki.oczekiwane.json"""
import json
from urllib.parse import quote

FRAZY = ["bloczek 24 & cement/?#", "płyta gipsowo-kartonowa", "a+b=c%d", "tynk (gipsowy) *!'~", "  cegła  "]
SZABLONY = ["https://sklep.example/szukaj?q={q}", "https://sklep.example/s/{q}/wyniki"]

wynik = []
for sz in SZABLONY:
    for f in FRAZY:
        kod = quote(f.strip(), safe="-_.!~*'()")
        wynik.append({"szablon": sz, "fraza": f, "link": sz.replace("{q}", kod)})
print(json.dumps(wynik, ensure_ascii=False, indent=2))
