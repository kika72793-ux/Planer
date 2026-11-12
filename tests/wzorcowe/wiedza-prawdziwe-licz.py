"""Niezależny wzorzec wyszukiwania (E19-04): liczy wyniki zapytań na PRAWDZIWYCH danych dane/poradniki.
Uruchom z katalogu głównego: python3 tests/wzorcowe/wiedza-prawdziwe-licz.py > tests/wzorcowe/wiedza-prawdziwe.szukaj.json
Reguły (ADR-044): wagi pól A=30, B=20, C=10; równe słowo +5; rdzeń (zapytanie >= 5 znaków bez
1-2 ostatnich liter) = waga-8; całe zapytanie równe polu A +100, polu B +50; wszystkie słowa
zapytania muszą pasować; remis: haslo < poradnik, potem id."""
import json
import re
import unicodedata

K = 'dane/poradniki/'


def slowa(t):
    t = ''.join(c for c in unicodedata.normalize('NFD', t) if not unicodedata.category(c).startswith('M'))
    t = t.replace('ł', 'l').replace('Ł', 'l').lower()
    return re.findall(r'[^\W_]+', t)


def pole(w, t):
    s = slowa(t)
    return (w, ' '.join(s), s)


wpisy = []
for p in json.load(open(K + 'indeks.json'))['poradniki']:
    if p['status'] == 'planowany':
        continue
    pola = [pole(30, p['tytul'])] + [pole(20, s) for s in p.get('slowa', [])]
    if 'krotko' in p:
        pola.append(pole(10, p['krotko']))
    wpisy.append(('poradnik', p['slug'], p['tytul'], pola))
for h in json.load(open(K + 'slownik.json'))['hasla']:
    pola = [pole(30, h['termin'])] + [pole(20, s) for s in h.get('synonimy', [])]
    if 'skrot' in h:
        pola.append(pole(30, h['skrot']))
    if 'definicja' in h:
        pola.append(pole(10, h['definicja']['tekst']))
    wpisy.append(('haslo', h['id'], h['termin'], pola))

ZAPYTANIA = [
    ('sso', 5), ('SSO', 5), ('ssz', 5), ('stan surowy', 5), ('mpzp', 5), ('MPZP', 5),
    ('warunki zabudowy', 5), ('płyta fundamentowa', 5), ('plyta fundamentowa', 5),
    ('więźba dachowa', 5), ('wiezba dachowa', 5), ('dzialka', 8), ('działka', 8),
    ('przyłącze', 5), ('przylacze', 5), ('zgłoszenie', 5), ('zgloszenie', 5),
    ('kierownik budowy', 5), ('inspektor nadzoru', 5), ('ceeb', 5), ('vat', 5),
    ('wentylacja', 5), ('Ława', 5), ('kominy', 5), ('', 5), ('   ', 5), ('xyzzy', 5),
]


def szukaj(q, limit):
    tok = slowa(q)
    if not tok:
        return []
    calosc = ' '.join(tok)
    out = []
    for rodzaj, id_, tytul, pola in wpisy:
        suma = 0
        ok = True
        for t in tok:
            r = t[:len(t) - min(2, len(t) - 4)] if len(t) >= 5 else None
            best = 0
            for w, _, ws in pola:
                for x in ws:
                    if x == t:
                        v = w + 5
                    elif x.startswith(t):
                        v = w
                    elif r and x.startswith(r):
                        v = w - 8
                    else:
                        v = 0
                    best = max(best, v)
            if best == 0:
                ok = False
                break
            suma += best
        if not ok:
            continue
        premia = 0
        for w, pelne, _ in pola:
            if pelne == calosc and w in (30, 20):
                premia = max(premia, 100 if w == 30 else 50)
        out.append((suma + premia, rodzaj, id_, tytul))
    out.sort(key=lambda x: (-x[0], 0 if x[1] == 'haslo' else 1, x[2]))
    return [{'rodzaj': r, 'id': i, 'tytul': t, 'punkty': p} for p, r, i, t in out[:limit]]


print(json.dumps([{'zapytanie': q, 'limit': l, 'wyniki': szukaj(q, l)} for q, l in ZAPYTANIA],
                 ensure_ascii=False, indent=2))
