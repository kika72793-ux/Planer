"""Tabela krok -> poradnik dla wszystkich kroków procesu (reguła: slug kroku, inaczej etapu).
Uruchom z katalogu głównego: python3 tests/wzorcowe/poradniki-licz.py > tests/wzorcowe/proces.poradniki.json
Wynik zawiera slug niezależnie od statusu; filtr widoczności robi test (status z indeksu)."""
import json

proces = json.load(open('dane/budowa/proces.json'))
tabela = {}
for e in proces['etapy']:
    for k in e['kroki']:
        tabela[k['id']] = k.get('poradnik') or e.get('poradnik')
print(json.dumps(tabela, ensure_ascii=False, indent=2, sort_keys=True))
