#!/usr/bin/env python3
"""Niezależny rachunek listy zakupów wzorca `ceny-dom` (E18-02b) — NIE używa kodu aplikacji.

Wejście: ceny-dom.zakupy-wejscie.json (przedmiar wpisany ręcznie, decyzje zakupowe, scenariusze),
ceny-dom.materialy-fikcyjne.json, ceny-dom.planer.json (sklepy, notowania). Żadnych sieci.
Reguły: ilość materiału = ceil(Σ miara·ilosc·(10⁴+zapas) / (na·dzielnik·10⁴)) na liczbach całkowitych
(dzielnik: mm 10³, mm² 10⁶, mm³ 10⁹, szt 1); `usage` zastępuje normę, `quantity` — całą ilość.
Ceny: najnowsze notowanie ≤ dzień w sklepie, nieaktualne > 90 dni, brutto netto + (2·k·st+10⁴)//2·10⁴,
inna jednostka lub netto bez stawki → brak ceny. Koszyki: jeden sklep; najtaniej = pełny przegląd
podzbiorów sklepów (remis: mniej sklepów, potem mniejsza maska użytych); ręczny = purchases[].shopId.
Uruchomienie: python3 -I tests/wzorcowe/zakupy-licz.py [wzorzec]; potem prettier --write na wyniku.
Wzorzec: `ceny-dom` (domyślnie; materiały fikcyjne, przedmiar w wejściu) albo `ceny-dom-pietrowy` (E18-04; materiały
prawdziwe z dane/ceny/materialy.json, normy tylko wpisane przez użytkownika, przedmiar z kosztorys-dom-pietrowy.oczekiwane.json).
"""
import datetime, itertools, json, os, sys
K = os.path.dirname(os.path.abspath(__file__))
L = lambda *s: json.load(open(os.path.join(K, *s), encoding='utf8'))
NAZWA = sys.argv[1] if len(sys.argv) > 1 else 'ceny-dom'
W = L(NAZWA + '.zakupy-wejscie.json')
MAT = L(W.get('materialy', 'ceny-dom.materialy-fikcyjne.json'))['materialy']
POZ = W['pozycje'] if 'pozycje' in W else L(W['przedmiarZ'])['przedmiar']['pozycje']
costs = L(NAZWA + '.planer.json')['costs']
PROG = L('..', '..', 'dane', 'ceny', 'baza-cen.json')['dniAktualnosci']
SHOPS = costs['shops']
SID = [s['id'] for s in SHOPS]
DZ = dict(dlugoscMm=1000, poleMm2=10**6, objetoscMm3=10**9, sztuki=1)
dni = lambda a: datetime.date.fromisoformat(a).toordinal()
st = W['stawki']['vat-podstawowa']
vat = lambda k: (2 * k * st + 10000) // 20000


def ilosc_materialu(m, zk):
    num, den, znaleziono, bez = 0, 1, False, []
    pokryte = 0
    for z in m['zrodla']:
        s = sum(p['miary'][z['miara']] for p in POZ if p['element'] == z['element'] and z['miara'] in p['miary'])
        if not any(p['element'] == z['element'] and z['miara'] in p['miary'] for p in POZ):
            continue
        znaleziono = True
        n = {'ilosc': zk['usage']['qty'], 'na': zk['usage']['per']} if 'usage' in zk else z.get('zuzycie')
        if not n:
            bez.append(m['id'] + '-' + z['element'])
            continue
        pokryte += 1
        l = s * n['ilosc'] * (10000 + m.get('zapasBp', 0))
        d = n['na'] * DZ[z['miara']] * 10000
        num, den = num * d + l * den, den * d
    if not znaleziono and 'quantity' not in zk:
        return None
    if 'quantity' in zk:
        return dict(zrodlo='ilosc-wpisana', ilosc=zk['quantity'], bez=[])
    if pokryte:
        return dict(zrodlo='norma-wpisana' if 'usage' in zk else 'norma-z-danych', ilosc=-(-num // den), bez=bez)
    return dict(zrodlo='brak-normy', ilosc=None, bez=bez)


def dostawa(s):
    d = s.get('delivery')
    if not d:
        return 0
    return d['amount'] if d['includesVat'] else d['amount'] + vat(d['amount'])


def scenariusz(sc):
    dzien, takze = sc['dzien'], sc['takzeNieaktualne']
    lista = []
    for m in MAT:
        zk = W['purchases'].get(m['id'], {})
        r = ilosc_materialu(m, zk)
        if r is None:
            continue
        lista.append(dict(m=m, zk=zk, **r))
    por = []
    for p in lista:
        m = p['m']
        ceny = []
        naj = {}
        for n in sorted([n for n in costs['quotes'] if n['target'] == dict(kind='material', id=m['id']) and n['date'] <= dzien],
                        key=lambda n: (-dni(n['date']), n['id'])):
            naj.setdefault(n['shopId'], n)
        for sid in SID:
            if sid not in naj:
                continue
            n = naj[sid]
            wiek = dni(dzien) - dni(n['date'])
            powod, brutto = None, None
            if n['unit'] != m['jednostkaZakupu']:
                powod = 'inna-jednostka'
            else:
                brutto = n['amount'] if n['includesVat'] else n['amount'] + vat(n['amount'])
            wartosc = None if brutto is None or p['ilosc'] is None else str(p['ilosc'] * brutto)
            ceny.append(dict(sklepId=sid, notowanieId=n['id'], nieaktualne=wiek > PROG, bruttoGr=brutto,
                             powodBraku=powod, wartoscGr=wartosc))
        uzyteczne = [c for c in ceny if c['bruttoGr'] is not None and (takze or not c['nieaktualne'])]
        naj_c = min(uzyteczne, key=lambda c: c['bruttoGr']) if uzyteczne else None  # min → pierwszy przy remisie
        roz = max(c['bruttoGr'] for c in uzyteczne) - naj_c['bruttoGr'] if len(uzyteczne) > 1 else None
        por.append(dict(materialId=m['id'], ceny=ceny, najtanszy=naj_c['sklepId'] if naj_c else None,
                        najtanszyGr=naj_c['bruttoGr'] if naj_c else None, roznicaGr=roz,
                        roznicaWartosciGr=str(p['ilosc'] * roz) if roz is not None and p['ilosc'] is not None else None,
                        brakNotowania=len(ceny) == 0))
    byid = {c['materialId']: c for c in por}
    lid = {p['m']['id']: p for p in lista}
    doK = [p for p in lista if not p['zk'].get('bought') and p['ilosc'] is not None]
    kupione = [p['m']['id'] for p in lista if p['zk'].get('bought')]
    bez_ilosci = [p['m']['id'] for p in lista if not p['zk'].get('bought') and p['ilosc'] is None]

    def cena(mid, sid, dowolna=False):
        for c in byid[mid]['ceny']:
            if c['sklepId'] == sid and c['bruttoGr'] is not None and (dowolna or takze or not c['nieaktualne']):
                return c
        return None

    def koszyk(sid, mids, dost, brak):
        poz = [(mid, lid[mid]['ilosc'] * cena(mid, sid, True)['bruttoGr']) for mid in mids]
        sp = sum(w for _, w in poz)
        return dict(sklepId=sid, pozycje=[a for a, _ in poz], sumaPozycjiGr=str(sp), dostawaGr=dost,
                    suma=None if dost is None else str(sp + dost), brakujace=brak, komplet=len(brak) == 0)

    wynik = {}
    # jeden sklep
    ks, bez_ceny = [], [p['m']['id'] for p in doK if not any(cena(p['m']['id'], s) for s in SID)]
    for s in SHOPS:
        ok = [p['m']['id'] for p in doK if cena(p['m']['id'], s['id'])]
        if ok:
            ks.append(koszyk(s['id'], ok, dostawa(s), [p['m']['id'] for p in doK if p['m']['id'] not in ok]))
    wynik['jeden-sklep'] = dict(koszyki=ks, bezCeny=bez_ceny, bezIlosci=bez_ilosci, nieprzypisane=[], kupione=kupione, sumaDoKupienia=None)
    # najtaniej: pełny przegląd podzbiorów
    dost = [s for s in SHOPS if any(cena(p['m']['id'], s['id']) for p in doK)]
    podzial = [p['m']['id'] for p in doK if any(cena(p['m']['id'], s['id']) for s in dost)]
    najlepszy = None
    for r in range(1, len(dost) + 1):
        for podz in itertools.combinations(range(len(dost)), r):
            przy, ok = {}, True
            for mid in podzial:
                opcje = [j for j in podz if cena(mid, dost[j]['id'])]
                if not opcje:
                    ok = False
                    break
                przy[mid] = min(opcje, key=lambda j: (cena(mid, dost[j]['id'])['bruttoGr'], j))
            if not ok:
                continue
            uzyte = sorted(set(przy.values()))
            koszt = sum(lid[mid]['ilosc'] * cena(mid, dost[j]['id'])['bruttoGr'] for mid, j in przy.items()) + sum(dostawa(dost[j]) for j in uzyte)
            maska = sum(1 << j for j in uzyte)
            klucz = (koszt, len(uzyte), maska)
            if najlepszy is None or klucz < najlepszy[0]:
                najlepszy = (klucz, przy)
    kn = []
    if najlepszy:
        for j, s in enumerate(dost):
            mids = [mid for mid in podzial if najlepszy[1][mid] == j]
            if mids:
                kn.append(koszyk(s['id'], mids, dostawa(s), []))
    wynik['najtaniej'] = dict(koszyki=kn, bezCeny=[p['m']['id'] for p in doK if p['m']['id'] not in podzial],
                              bezIlosci=bez_ilosci, nieprzypisane=[], kupione=kupione,
                              sumaDoKupienia=str(sum(int(k['suma']) for k in kn)) if kn else str(0))
    # ręczny
    kr, nieprz, grupy = [], [], {}
    for p in doK:
        sid = p['zk'].get('shopId')
        if sid not in SID:
            nieprz.append(p['m']['id'])
        else:
            grupy.setdefault(sid, []).append(p['m']['id'])
    for s in SHOPS:
        if s['id'] in grupy:
            ok = [m for m in grupy[s['id']] if cena(m, s['id'], True)]
            kr.append(koszyk(s['id'], ok, dostawa(s) if ok else 0, [m for m in grupy[s['id']] if m not in ok]))
    wynik['reczny'] = dict(koszyki=kr, bezCeny=[], bezIlosci=bez_ilosci, nieprzypisane=nieprz, kupione=kupione,
                           sumaDoKupienia=str(sum(int(k['suma']) for k in kr)))
    return dict(
        nazwa=sc['nazwa'], dzien=dzien, takzeNieaktualne=takze,
        lista=[dict(materialId=p['m']['id'], zrodloIlosci=p['zrodlo'], ilosc=p['ilosc'], bezNormy=p['bez'],
                    kupione=bool(p['zk'].get('bought')), sklepId=p['zk'].get('shopId')) for p in lista],
        porownanie=por, koszyki=wynik)


wyn = dict(opis=W.get('opisWyniku', 'Oczekiwania listy zakupów wzorca ceny-dom (zakupy-licz.py; materiały fikcyjne, próg z dane/ceny/baza-cen.json). Kwoty-wartości jako tekst (BigInt).'),
           scenariusze=[scenariusz(s) for s in W['scenariusze']])
json.dump(wyn, open(os.path.join(K, NAZWA + '.zakupy-oczekiwane.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=2)
print(len(wyn['scenariusze']), 'scenariuszy')
