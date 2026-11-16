#!/usr/bin/env python3
"""Niezależny rachunek wzorca `kosztorys-dom-pietrowy` (E17-06, test akceptacyjny etapu 17).

NIE używa kodu aplikacji. Wejście (pliki ręczne i dane):
  kosztorys-dom-pietrowy.planer.json            — projekt (dom piętrowy z meblami, garaż, ogrodzenie, plan budowy, costs),
  kosztorys-dom-pietrowy.ceny-fikcyjne.json     — cennik FIKCYJNY (furtka i okno trzyszybowe celowo bez ceny),
  kosztorys-dom-pietrowy.warianty-fikcyjne.json — 3 grupy wariantów (2 wybrane w projekcie, 1 domyślna),
  budowa-dom-pietrowy.przedmiar.json            — ręczny przedmiar domu (E17-01c; dom w tym wzorcu jest identyczny),
  budowa-dom-pietrowy.oczekiwane.json           — ręczny stan etapów na 2027-09-15 (E16-05: postęp i daty planu),
  dane/budowa/proces.json                       — kolejność etapów i przynależność kroków.
Wyjście: kosztorys-dom-pietrowy.oczekiwane.json (przedmiar, kosztorys, budżet, warianty) oraz
  kosztorys-dom-pietrowy.{kosztorys,wydatki,budzet}.csv (UTF-8 z BOM, `;`, CRLF, przecinek dziesiętny).

Zasady (ADR-042), arytmetyka całkowita Pythona:
  przedmiar garażu: obwód × wysokość − otwory; szczyty dachu dwuspadowego = 2 trójkąty; połać = rzut z okapem / cos;
    (jedyne liczby zmiennoprzecinkowe: tan/cos kąta dachu garażu — zaokrąglenie w dół, z kontrolą odstępu od całkowitej);
  ogrodzenie: długość łamanej − bramy i furtki; bramy i furtki w sztukach per rodzaj;
  wartość pozycji = (2·q·(10⁴+zapas)·cena + D) // (2D), D = 10⁴·dzielnik jednostki (połowa w górę, raz na pozycję);
  cena z VAT:  netto = (2·10⁴·brutto + (10⁴+st)) // (2(10⁴+st)); cena bez VAT: VAT = (2·netto·st + 10⁴) // (2·10⁴);
  cena: nadpisanie użytkownika → najnowsza cena regionu → najnowsza cena „PL” → brak (pozycja 0 gr, kosztorys niepełny);
  wariant: element grupy liczony tylko z pozycji wybranego wariantu (brak wyboru → domyślny);
  budżet: plan = budget[etap] albo brutto etapu z kosztorysu (> 0); wydatek netto → brutto wg costs.vatRates
    (brak stawki → bez zmiany, etap „niepełny”); zwrot odejmuje; odchylenie = wydatki − plan,
    w pb: znak·((2·|odch|·10⁴ + plan) // (2·plan)); etap zakończony = zrobione == obowiązujące (E16-05).
Uruchomienie: python3 -I tests/wzorcowe/kosztorys-dom-pietrowy-licz.py [wzorzec]
  a potem: npx prettier --write tests/wzorcowe/kosztorys-dom-pietrowy.oczekiwane.json
Wzorzec `ceny-dom-pietrowy` (E18-04): ten sam dom, cennik, warianty i plan budowy (pliki `kosztorys-dom-pietrowy.*`), ale projekt
  `ceny-dom-pietrowy.planer.json` z 6 cenami „Użyj w kosztorysie” (z notowań) — wyniki trafiają do `ceny-dom-pietrowy.*`.
"""
import csv, io, json, math, os, sys

K = os.path.dirname(os.path.abspath(__file__))
N = 'kosztorys-dom-pietrowy'
W = sys.argv[1] if len(sys.argv) > 1 else N
L = lambda n: json.load(open(os.path.join(K, n), encoding='utf8'))
proj = L(W + '.planer.json')
cennik = L(N + '.ceny-fikcyjne.json')['pozycje']
grupy = L(N + '.warianty-fikcyjne.json')['grupy']
dom_przedmiar = L('budowa-dom-pietrowy.przedmiar.json')
e16 = L('budowa-dom-pietrowy.oczekiwane.json')
proces = json.load(open(os.path.join(K, '..', '..', 'dane', 'budowa', 'proces.json'), encoding='utf8'))
costs = proj['costs']
DZIS = e16['dzis']
ZAL = dom_przedmiar['zalozenia']

# Dom, ściany działowe i plan budowy tego wzorca są identyczne z `budowa-dom-pietrowy` — stąd wolno
# wziąć ręczny przedmiar domu i ręczny stan etapów z tamtego wzorca.
baza = L('budowa-dom-pietrowy.planer.json')
assert [o for o in proj['objects'] if o['id'] not in ('garaz-1', 'ogrodzenie-1')] == baza['objects']
assert proj['construction'] == baza['construction'] and proj['checklist'] == baza['checklist']
assert proj['procedures'] == baza['procedures'] and proj['site'] == baza['site']
assert [o['id'] for o in proj['objects']][-2:] == ['garaz-1', 'ogrodzenie-1']

# ------------------------------------------------------------------ 1. przedmiar
# Kolejność jak w opisie `przedmiar()`: obiekty w kolejności projektu, w obiekcie od dołu do góry
# (fundament, ściany zewnętrzne, szczytowe, otwory — drzwi przed oknami, strop, schody, wykończenia,
# meble, dach), na końcu ściany działowe i drzwi wewnętrzne.
PODSTAWA = {'fundament': 0, 'sciany-zewnetrzne': 1, 'sciany-szczytowe': 2, 'drzwi-zewnetrzne': 3, 'okna': 3, 'strop': 4,
            'schody': 5, 'posadzka': 6, 'sufit': 6, 'sciany-wewnetrzne': 6, 'mebel': 7, 'dach': 8, 'okna-dachowe': 9,
            'sciany-dzialowe': 10, 'drzwi-wewnetrzne': 10}
PW = {'posadzka': 0, 'sufit': 1, 'sciany-wewnetrzne': 2}
KOND = {'dom-1-parter': 0, 'dom-1-pietro': 1}
# Pomieszczenia od największego pola (kolejność grup wykończeń): (posadzka, sufit, ściany).
POKOJE = {
    'dom-1-parter': [('deska-ciemna', 'plyta-gk-malowana', 'farba-ciepla-beige'),  # salon 17 972 500
                     ('plytki-gres-grafit', 'plyta-gk-malowana', 'farba-jasnoszara'),  # kuchnia 17 858 750
                     ('plytki-gres-jasne', 'plyta-gk-malowana', 'farba-biala'),  # hol 14 332 500
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-biala')],  # pokój 14 218 750
    'dom-1-pietro': [('plytki-gres-jasne', 'plyta-gk-malowana', 'farba-biala'),  # hol 25 560 000
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-ciepla-beige'),  # sypialnia 13 042 500
                     ('plytki-gres-grafit', 'plyta-gk-malowana', 'plytki-scienne-biale'),  # łazienka 12 765 000
                     ('panele-laminowane', 'plyta-gk-malowana', 'farba-biala')],  # pokój 12 487 500
}


def kolejnosc(p):
    e = p['element']
    cz = p['klucz'].split('/')
    kond = KOND.get(cz[2], 0) if len(cz) > 2 else 0
    if e in ('drzwi-zewnetrzne', 'okna'):
        return (PODSTAWA[e], kond, 0 if e == 'drzwi-zewnetrzne' else 1, p['klucz'])
    if e in PW:
        pierwszy = next(i for i, r in enumerate(POKOJE[cz[2]]) if r[PW[e]] == cz[3])
        return (PODSTAWA[e], kond, PW[e], pierwszy)
    if e in ('sciany-dzialowe', 'drzwi-wewnetrzne'):
        return (PODSTAWA[e], kond, 0 if e == 'sciany-dzialowe' else 1, p['klucz'])
    return (PODSTAWA[e], kond, 0, p['klucz'])


dom = sorted(dom_przedmiar['pozycje'], key=kolejnosc)
dom_glowne = [p for p in dom if PODSTAWA[p['element']] < 10]
dom_dzialowe = [p for p in dom if PODSTAWA[p['element']] == 10]


def w_dol(x):
    """Zaokrąglenie w dół; wynik musi być daleko od granicy liczby całkowitej (wtedy float nie ma znaczenia)."""
    f = math.floor(x)
    assert 1e-3 < x - f < 1 - 1e-3, x
    return f


def poz(klucz, element, miary, rachunek):
    return dict(klucz=klucz, element=element, miary=miary, rachunek=rachunek)


g = next(o for o in proj['objects'] if o['id'] == 'garaz-1')
gx, gy = g['size']
gobw = 2 * (gx + gy)
PRZEKROJ = ZAL['lawaSzerokoscMm'] * ZAL['lawaWysokoscMm'] + ZAL['scianaFundamentowaGruboscMm'] * ZAL['scianaFundamentowaWysokoscMm']
GT = ZAL['gruboscScianBudynkowMm']
got = {'door': [], 'window': []}
for s in g['walls']:
    for o in s['openings']:
        got[o['kind']].append(o['width'] * o['height'])
gnetto = gobw * g['height'] - sum(got['door']) - sum(got['window'])
r = g['roof']
assert r['type'] == 'gable' and r['ridge'] == 'y' and g['rot'] == 0
kat = math.radians(r['pitch'] / 100)
# kalenica wzdłuż y → szczyty na ścianach o długości x; wysokość szczytu = x/2 · tan
szczyt = w_dol(2 * gx * (gx / 2 * math.tan(kat)) / 2)
GW, GD = gx + 2 * r['overhang'], gy + 2 * r['overhang']
polac = w_dol(GW * GD / 2 / math.cos(kat))
garaz = [
    poz('garaz-1/fundament', 'fundament', {'objetoscMm3': gobw * PRZEKROJ, 'dlugoscMm': gobw}, f'obwód {gobw} × przekrój {PRZEKROJ}'),
    poz('garaz-1/sciany-zewnetrzne', 'sciany-zewnetrzne', {'poleMm2': gnetto, 'objetoscMm3': gnetto * GT, 'dlugoscMm': gobw},
        f"{gobw}·{g['height']} minus otwory {sum(got['door']) + sum(got['window'])} = {gnetto}; × {GT}"),
    poz('garaz-1/sciany-szczytowe', 'sciany-szczytowe', {'poleMm2': szczyt, 'objetoscMm3': szczyt * GT},
        f"2 trójkąty {gx}·({gx}/2·tan {r['pitch'] / 100}°)/2 → {szczyt}; × {GT}"),
    poz('garaz-1/drzwi-zewnetrzne', 'drzwi-zewnetrzne', {'sztuki': len(got['door']), 'poleMm2': sum(got['door'])}, f"pola {got['door']}"),
    poz('garaz-1/okna', 'okna', {'sztuki': len(got['window']), 'poleMm2': sum(got['window'])}, f"pola {got['window']}"),
    poz('garaz-1/dach', 'dach', {'poleMm2': 2 * polac, 'dlugoscMm': 2 * GD},
        f"2 połacie ({GW}·{GD}/2)/cos {r['pitch'] / 100}° → 2·{polac}; okapy 2·{GD}"),
]
f = next(o for o in proj['objects'] if o['id'] == 'ogrodzenie-1')
linia = sum(abs(b[0] - a[0]) + abs(b[1] - a[1]) for a, b in zip(f['points'], f['points'][1:]))  # odcinki równoległe do osi
assert all(a[0] == b[0] or a[1] == b[1] for a, b in zip(f['points'], f['points'][1:]))
przerwy = sum(b['width'] for b in f['gates'])
plot = [poz('ogrodzenie-1/ogrodzenie', 'ogrodzenie', {'dlugoscMm': linia - przerwy}, f'linia {linia} minus bramy i furtki {przerwy}')]
for rodzaj in ('gate', 'wicket'):
    sz = [b['width'] for b in f['gates'] if b['kind'] == rodzaj]
    plot.append(poz(f'ogrodzenie-1/brama-furtka/{rodzaj}', 'brama-furtka', {'sztuki': len(sz), 'dlugoscMm': sum(sz)}, f'{len(sz)} szt., szerokości {sz}'))
przedmiar = dom_glowne + garaz + plot + dom_dzialowe

# ------------------------------------------------------------------ 2. kosztorys
DZ = {'m': 1000, 'm2': 10**6, 'm3': 10**9, 'szt': 1, 'kpl': 1}
MIARA = {'m': 'dlugoscMm', 'm2': 'poleMm2', 'm3': 'objetoscMm3', 'szt': 'sztuki'}


def wartosc(q, j, zapas, cena):
    D = 10000 * DZ[j]
    return (2 * q * (10000 + zapas) * cena + D) // (2 * D)


def rozlicz(w, z_vat, st):
    if st is None:
        return w, 0, w
    if z_vat:
        n = (2 * 10000 * w + (10000 + st)) // (2 * (10000 + st))
        return n, w - n, w
    v = (2 * w * st + 10000) // 20000
    return w, v, w + v


def cena_pozycji(c, costs):
    """(kwota, zawiera VAT, data, opis źródła do CSV) albo None."""
    if c['id'] in costs['prices']:
        u = costs['prices'][c['id']]
        return u['amount'], u['includesVat'], u['date'], 'Twoja' + (': ' + u['source'] if u.get('source') else '')
    reg = [x for x in c['ceny'] if x['region'] == costs['region']]
    pl = [x for x in c['ceny'] if x['region'] == 'PL']
    if not reg and not pl:
        return None
    x = max(reg or pl, key=lambda x: x['data'])
    zr = ('cennik (region)' if reg else 'cennik (cała Polska)') + ', przykładowa — sprawdź: ' + x['zrodlo']['opis']
    return x['kwotaGr'], x['zawieraVat'], x['data'], zr


def kategoria(p):
    return p['klucz'].split('/')[-1] if p['element'] == 'brama-furtka' else None


def licz_kosztorys(wybory, costs=costs):
    """wybory: grupa → wariant (brak → domyślny). Zwraca listę wierszy (z polami pomocniczymi do CSV)."""
    dozw = {}
    for gr in grupy:
        w = next((x for x in gr['warianty'] if x['id'] == wybory.get(gr['id'])), None) or next(x for x in gr['warianty'] if x.get('domyslny'))
        dozw[gr['element']] = set(w['pozycje'])
    out = []
    for p in przedmiar:
        rodzaje = set()
        for c in cennik:
            if c['element'] != p['element']:
                continue
            if p['element'] in dozw:
                if c['id'] not in dozw[p['element']]:
                    continue
            elif c.get('wariant'):
                continue
            kat_c = c.get('dopasowanie', {}).get('kategoria')
            if kat_c is not None and kat_c != kategoria(p):
                continue
            assert c['rodzaj'] not in rodzaje, 'najwyżej jedna pozycja cennika na rodzaj'
            rodzaje.add(c['rodzaj'])
            j = c['jednostka']
            q = p['miary'].get('sztuki', 1) if j == 'kpl' else p['miary'][MIARA[j]]
            st = costs['vatRates'].get(c['stawkaVat'])
            cp = cena_pozycji(c, costs)
            n, v, b = (0, 0, 0) if cp is None else rozlicz(wartosc(q, j, c.get('zapasBp', 0), cp[0]), cp[1], st)
            out.append(dict(klucz=p['klucz'] + '|' + c['id'], etap=c['etap'], ilosc=q, cenaGr=None if cp is None else cp[0],
                            nettoGr=n, vatGr=v, bruttoGr=b, _c=c, _cp=cp, _st=st, _el=p['element']))
        assert rodzaje, p['klucz']
    for it in costs['items']:
        st = costs['vatRates'].get(it.get('vatKey', ''))
        n, v, b = rozlicz(wartosc(it['quantity'], it['unit'], 0, it['unitPrice']), it['includesVat'], st)
        out.append(dict(klucz='wlasna/' + it['id'], etap=it['stageId'], ilosc=it['quantity'], cenaGr=it['unitPrice'],
                        nettoGr=n, vatGr=v, bruttoGr=b, _it=it, _st=st, _el=None))
    return out


def publiczne(w):
    return {k: v for k, v in w.items() if not k.startswith('_')}


def sumy(wiersze):
    etapy = {}
    for o in wiersze:
        e = etapy.setdefault(o['etap'], dict(nettoGr=0, vatGr=0, bruttoGr=0, pozycji=0))
        for k in ('nettoGr', 'vatGr', 'bruttoGr'):
            e[k] += o[k]
        e['pozycji'] += 1
    return etapy, {k: sum(o[k] for o in wiersze) for k in ('nettoGr', 'vatGr', 'bruttoGr')}


wiersze = licz_kosztorys(costs['variants'])
etapy_k, razem_k = sumy(wiersze)
bez_ceny = [w['klucz'] for w in wiersze if w['cenaGr'] is None]
bez_stawki = [w['klucz'] for w in wiersze if w['cenaGr'] is not None and w['_st'] is None]
kosztorys = dict(niepelny=bool(bez_ceny or bez_stawki), bezCeny=bez_ceny, bezStawki=bez_stawki,
                 pozycje=[publiczne(w) for w in wiersze], etapy=etapy_k, razem=razem_k)

# ------------------------------------------------------------------ 3. warianty
warianty = []
for gr in grupy:
    wybrany = costs['variants'].get(gr['id']) or next(x['id'] for x in gr['warianty'] if x.get('domyslny'))
    wyn = []
    for w in gr['warianty']:
        el = [x for x in licz_kosztorys({**costs['variants'], gr['id']: w['id']}) if x['_el'] == gr['element']]
        brak = sum(1 for x in el if x['cenaGr'] is None)
        wyn.append(dict(wariantId=w['id'], bruttoGr=None if brak else sum(x['bruttoGr'] for x in el),
                        nettoGr=None if brak else sum(x['nettoGr'] for x in el), bezCeny=brak, wybrany=w['id'] == wybrany))
    ref = next(x['bruttoGr'] for x in wyn if x['wybrany'])
    for x in wyn:
        x['roznicaDoWybranegoGr'] = None if x['bruttoGr'] is None or ref is None else x['bruttoGr'] - ref
    # Wybór wariantu zmienia sumę całego kosztorysu dokładnie o różnicę z tabeli.
    for x in wyn:
        if x['roznicaDoWybranegoGr'] is not None:
            _, rz = sumy(licz_kosztorys({**costs['variants'], gr['id']: x['wariantId']}))
            x['sumaKosztorysuBruttoGr'] = rz['bruttoGr']
            assert rz['bruttoGr'] - razem_k['bruttoGr'] == x['roznicaDoWybranegoGr']
    warianty.append(dict(grupaId=gr['id'], element=gr['element'], wybranyWProjekcie=gr['id'] in costs['variants'], warianty=wyn))

# ------------------------------------------------------------------ 4. budżet (na DZIS)
etap_kroku = {k['id']: e['id'] for e in proces['etapy'] for k in e['kroki']}
znane = [e['id'] for e in proces['etapy']]
stan_e16 = {e['id']: e for e in e16['etapy']}
znane_pozycje = {w['_c']['id'] for w in wiersze if '_c' in w} | {it['id'] for it in costs['items']}


def brutto_wydatku(w):
    if w['includesVat']:
        return w['amount'], False
    st = costs['vatRates'].get(w.get('vatKey', ''))
    if st is None:
        return w['amount'], True
    return w['amount'] + (2 * w['amount'] * st + 10000) // 20000, False


def bp(dev, plan):
    s = -1 if dev < 0 else 1
    return s * ((2 * abs(dev) * 10000 + plan) // (2 * plan))


def licz_budzet(zakonczone_dodatkowo=()):
    wyd, ostrz, bez_pozycji = {}, {}, 0
    for w in costs['expenses']:
        x = wyd.setdefault(w['stageId'], dict(wydatki=0, n=0, zwrotow=0, niepelny=False))
        b, bez_st = brutto_wydatku(w)
        x['niepelny'] |= bez_st
        x['wydatki'] += -b if w['kind'] == 'refund' else b
        x['n'] += 1
        x['zwrotow'] += w['kind'] == 'refund'
        o = lambda r: ostrz.setdefault(r, []).append(w['id'])
        if bez_st:
            o('netto-bez-stawki')
        if w['stageId'] not in znane:
            o('nieznany-etap')
        if 'stepId' in w:
            if w['stepId'] not in etap_kroku:
                o('nieznany-krok')
            elif etap_kroku[w['stepId']] != w['stageId']:
                o('krok-z-innego-etapu')
        if 'itemId' not in w:
            bez_pozycji += 1
        elif w['itemId'] not in znane_pozycje:
            o('nieznana-pozycja')
        start = stan_e16.get(w['stageId'], {}).get('plan', [None])[0]
        if start is not None and w['date'] < start:
            o('przed-planem')
    ostrz['bez-pozycji'] = bez_pozycji
    etapy = []
    for s in znane + [s for s in wyd if s not in znane]:
        if s in costs['budget']:
            plan, zr = costs['budget'][s], 'reczny'
        elif etapy_k.get(s, {}).get('bruttoGr', 0) > 0:
            plan, zr = etapy_k[s]['bruttoGr'], 'kosztorys'
        else:
            plan = zr = None
        if plan is None and s not in wyd:
            continue
        w = wyd.get(s, dict(wydatki=0, n=0, zwrotow=0, niepelny=False))
        st = stan_e16.get(s)
        if st is None or (st['obowiazujace'] == 0 and st['pominiete'] == 0):
            zak = None
        else:
            zak = st['zrobione'] == st['obowiazujace'] or s in zakonczone_dodatkowo
        dev = None if plan is None else w['wydatki'] - plan
        etapy.append(dict(etap=s, planGr=plan, planZrodlo=zr, wydatkiGr=w['wydatki'], wydatkow=w['n'], zwrotow=w['zwrotow'],
                          odchylenieGr=dev, odchylenieBp=None if plan is None else bp(dev, plan), zakonczony=zak, niepelny=w['niepelny']))
    plan_r = sum(e['planGr'] or 0 for e in etapy)
    wyd_r = sum(e['wydatkiGr'] for e in etapy)
    osz = sorted([dict(etap=e['etap'], planGr=e['planGr'], wydatkiGr=e['wydatkiGr'], oszczednoscGr=e['planGr'] - e['wydatkiGr'])
                  for e in etapy if e['zakonczony'] is True and e['planGr'] is not None and e['wydatkow'] > 0 and e['wydatkiGr'] < e['planGr']],
                 key=lambda x: -x['oszczednoscGr'])
    return dict(etapy=etapy, razem=dict(planGr=plan_r, wydatkiGr=wyd_r, odchylenieGr=wyd_r - plan_r, odchylenieBp=bp(wyd_r - plan_r, plan_r),
                                        niepelny=any(e['niepelny'] for e in etapy)), oszczednosci=osz, ostrzezenia=ostrz)


budzet = licz_budzet()
# Wariant „co by było”: brakujący krok etapu „Działka i formalności” (warunki-przylaczenia) zrobiony → etap
# zakończony → trafia do „Gdzie zaoszczędziłem” (test jednostkowy wykonuje to operacją setConstructionStep).
nie_zrobione = stan_e16['dzialka-formalnosci']['obowiazujace'] - stan_e16['dzialka-formalnosci']['zrobione']
assert nie_zrobione == 1 and e16['kroki']['warunki-przylaczenia']['status'] != 'done'
budzet['poZakonczeniuEtapu'] = dict(krok='warunki-przylaczenia', etap='dzialka-formalnosci',
                                    oszczednosci=licz_budzet(('dzialka-formalnosci',))['oszczednosci'])

# ------------------------------------------------------------------ 4b. ścieżka e2e (kosztorys tworzony od zera)
# Kroki testu e2e na tym samym domu bez `costs`: „Utwórz kosztorys” (region PL, bez stawek → wszystko w netto),
# region 14, stawki 11 % i 7 %, dwie ceny wpisane w panelu (netto: drzwi zewnętrzne 1 234,56 zł; furtka 950 zł
# — po niej nie ma już pozycji bez ceny), wybór wariantu dachu „blacha”.
def krok_sciezki(opis, c):
    w = licz_kosztorys(c['variants'], c)
    _, rz = sumy(w)
    return dict(opis=opis, razem=rz, bezCeny=sum(1 for x in w if x['cenaGr'] is None),
                bezStawki=sum(1 for x in w if x['cenaGr'] is not None and x['_st'] is None), pozycji=len(w))


sc = dict(priceSetId=costs['priceSetId'], region='PL', prices={}, vatRates={}, variants={}, budget={}, items=[], expenses=[])
sciezka = {'poUtworzeniu': krok_sciezki('Utwórz kosztorys: region PL, bez stawek VAT', sc)}
sc['region'] = '14'
sciezka['poRegionie'] = krok_sciezki('region 14 (mazowieckie)', sc)
sc['vatRates'] = dict(costs['vatRates'])
sciezka['poStawkach'] = krok_sciezki('stawki wpisane: vat-podstawowa 11 %, vat-obnizona-budownictwo 7 %', sc)
CENA_DRZWI, CENA_FURTKI = 123456, 95000
sc['prices'] = {'drzwi-zewnetrzne-material': dict(amount=CENA_DRZWI, includesVat=False, date=DZIS)}
sciezka['poCenieDrzwi'] = dict(krok_sciezki('cena „Drzwi zewnętrzne — materiał” 1 234,56 zł netto', sc), cenaGr=CENA_DRZWI,
                               wiersz='garaz-1/drzwi-zewnetrzne|drzwi-zewnetrzne-material',
                               bruttoWierszaGr=next(x['bruttoGr'] for x in licz_kosztorys({}, sc)
                                                    if x['klucz'] == 'garaz-1/drzwi-zewnetrzne|drzwi-zewnetrzne-material'))
sc['prices']['furtka-komplet'] = dict(amount=CENA_FURTKI, includesVat=False, date=DZIS)
sciezka['poCenieFurtki'] = dict(krok_sciezki('cena „Furtka, komplet” 950 zł netto — koniec pozycji bez ceny', sc), cenaGr=CENA_FURTKI)
przed_wariantem = sciezka['poCenieFurtki']['razem']['bruttoGr']
sc['variants'] = {'g-dach': 'w-blacha'}
sciezka['poWariancie'] = dict(krok_sciezki('wariant dachu: blacha', sc), grupaId='g-dach', wariantId='w-blacha')
sciezka['poWariancie']['roznicaGr'] = sciezka['poWariancie']['razem']['bruttoGr'] - przed_wariantem
assert sciezka['poCenieFurtki']['bezCeny'] == 0 and sciezka['poStawkach']['bezStawki'] == 0 and sciezka['poWariancie']['roznicaGr'] != 0

# ------------------------------------------------------------------ 5. CSV
JEDN = {'m': 'm', 'm2': 'm²', 'm3': 'm³', 'szt': 'szt.', 'kpl': 'kpl.'}
RODZAJ = {'material': 'materiał', 'robocizna': 'robocizna', 'komplet': 'komplet'}
BOM = '\ufeff'
LICZBA = lambda s: ('n', s)


def zl(gr):
    return ('-' if gr < 0 else '') + '%d,%02d' % (abs(gr) // 100, abs(gr) % 100)


def proc(b):
    return '%d,%02d' % (b // 100, b % 100)


def ilosc(q, j):
    return str(q) if DZ[j] == 1 else '%d,%02d' % (q // DZ[j], (q % DZ[j]) * 100 // DZ[j])


def guard(t):
    return "'" + t if t[:1] in ('=', '+', '-', '@', '\t', '\r') else t


def zapisz_csv(nazwa, tabela):
    """Komórka: str (tekst — z ochroną przed formułami) albo ('n', str) (liczba, bez ochrony)."""
    out = io.StringIO()
    w = csv.writer(out, delimiter=';', lineterminator='\r\n', quoting=csv.QUOTE_MINIMAL)
    for r in tabela:
        w.writerow([c[1] if isinstance(c, tuple) else guard(c) for c in r])
    with open(os.path.join(K, nazwa), 'w', encoding='utf8', newline='') as fh:
        fh.write(BOM + out.getvalue())


t1 = [['Etap', 'Element', 'Pozycja', 'Rodzaj', 'Jednostka', 'Ilość', 'Ilość (mm/mm²/mm³/szt.)', 'Cena jednostkowa (zł)',
       'Cena zawiera VAT', 'Źródło ceny', 'Data ceny', 'Stawka VAT (%)', 'Netto (zł)', 'VAT (zł)', 'Brutto (zł)', 'Uwagi']]
for w in wiersze:
    st = 'brak' if w['_st'] is None else LICZBA(proc(w['_st']))
    kwoty = [LICZBA(zl(w['nettoGr'])), LICZBA(zl(w['vatGr'])), LICZBA(zl(w['bruttoGr']))]
    if '_c' in w:
        c, cp = w['_c'], w['_cp']
        j = c['jednostka']
        pocz = [w['etap'], c['element'], c['nazwa'], RODZAJ[c['rodzaj']], JEDN[j], LICZBA(ilosc(w['ilosc'], j)), LICZBA(str(w['ilosc']))]
        if cp is None:
            t1.append(pocz + ['', '', 'brak ceny', '', st] + kwoty + ['Brak ceny — wpisz swoją'])
        else:
            t1.append(pocz + [LICZBA(zl(cp[0])), 'tak' if cp[1] else 'nie', cp[3], cp[2], st] + kwoty + [''])
    else:
        it = w['_it']
        uw = '' if w['_st'] is not None else ('Cena z VAT bez znanej stawki — pozycja w netto' if it['includesVat'] else 'Brak stawki VAT — pozycja w netto')
        t1.append([w['etap'], 'pozycja własna', it['name'], 'własna', JEDN[it['unit']], LICZBA(ilosc(it['quantity'], it['unit'])),
                   LICZBA(str(it['quantity'])), LICZBA(zl(it['unitPrice'])), 'tak' if it['includesVat'] else 'nie', 'Twoja', '', st] + kwoty + [uw])
zapisz_csv(W + '.kosztorys.csv', t1)

DOK = {'invoice': 'faktura', 'receipt': 'paragon', 'other': 'inny'}
t2 = [['Data', 'Etap', 'Krok', 'Rodzaj', 'Opis', 'Płatnik', 'Dokument', 'Numer dokumentu', 'Kwota (zł)', 'Kwota zawiera VAT',
       'Klucz stawki VAT', 'Pozycja', 'Liczba skanów']]
for e in costs['expenses']:
    d = e.get('document')
    t2.append([e['date'], e['stageId'], e.get('stepId', ''), 'zwrot' if e['kind'] == 'refund' else 'wydatek', e['description'],
               e.get('payee', ''), DOK[d['kind']] if d else '', (d or {}).get('number', ''), LICZBA(zl(e['amount'])),
               'tak' if e['includesVat'] else 'nie', e.get('vatKey', ''), e.get('itemId', ''), LICZBA(str(len(e['photos'])))])
if W == N:  # te dwa pliki wzorzec ceny-dom-pietrowy dzieli z kosztorys-dom-pietrowy (wydatki i plan bez zmian)
    zapisz_csv(W + '.wydatki.csv', t2)

t3 = [['Etap', 'Plan (zł)', 'Źródło planu', 'Wydatki (zł)', 'Odchylenie (zł)', 'Odchylenie (%)', 'Etap zakończony']]
for e in budzet['etapy']:
    pl, b = e['planGr'], e['odchylenieBp']
    t3.append([e['etap'], '' if pl is None else LICZBA(zl(pl)), '' if pl is None else ('ręczny' if e['planZrodlo'] == 'reczny' else 'kosztorys'),
               LICZBA(zl(e['wydatkiGr'])), '' if pl is None else LICZBA(zl(e['odchylenieGr'])),
               '' if b is None else LICZBA(('-' if b < 0 else '') + proc(abs(b))),
               'nie wiadomo' if e['zakonczony'] is None else ('tak' if e['zakonczony'] else 'nie')])
if W == N:  # te dwa pliki wzorzec ceny-dom-pietrowy dzieli z kosztorys-dom-pietrowy (wydatki i plan bez zmian)
    zapisz_csv(W + '.budzet.csv', t3)

# ------------------------------------------------------------------ zapis
res = dict(
    opis='Wzorzec akceptacyjny etapu 17 (E17-06): dom piętrowy z meblami (jak budowa-dom-pietrowy), garaż 4×6 m z dachem '
         'dwuspadowym 30°, ogrodzenie po granicy 20×30 m z bramą i 2 furtkami, plan budowy z E16-05 (dziś = 2027-09-15), '
         'cennik FIKCYJNY (region 14; furtka bez ceny → kosztorys niepełny), 5 nadpisań cen, 3 pozycje własne (jedna bez stawki VAT), '
         '2 wybrane warianty (ściany: tylko robocizna; dach: blacha) i 1 grupa domyślna (okna; wariant trzyszybowy bez ceny), '
         'budżet ręczny 4 etapów, 15 wydatków (3 skany w 2 wydatkach, 2 zwroty, netto bez stawki, nieznany etap/krok/pozycja, '
         'krok z innego etapu, wydatki sprzed planu etapu). Stawki VAT fikcyjne (1100 i 700 pb) wpisane jako „użytkownika”. '
         'Liczone skryptem kosztorys-dom-pietrowy-licz.py — bez kodu aplikacji.',
    dzis=DZIS,
    przedmiar=dict(zalozenia=ZAL, pozycje=przedmiar),
    kosztorys=kosztorys,
    warianty=warianty,
    budzet=budzet,
    sciezkaE2e=sciezka,
    csv=dict(kosztorys=W + '.kosztorys.csv', wydatki=N + '.wydatki.csv', budzet=N + '.budzet.csv'),
)
if W != N:
    res['opis'] = ('Kosztorys wzorca akceptacyjnego etapu 18 (E18-04) po nadpisaniach cen z notowań („Użyj w kosztorysie”): dom, cennik, '
                   'warianty, plan budowy, wydatki i 5 nadpisań jak w kosztorys-dom-pietrowy + 6 cen z notowań (z quoteId). '
                   'Liczone skryptem kosztorys-dom-pietrowy-licz.py — bez kodu aplikacji.')
with open(os.path.join(K, W + '.oczekiwane.json'), 'w', encoding='utf8') as fh:
    json.dump(res, fh, ensure_ascii=False, indent=2)
    fh.write('\n')
print(razem_k, len(wiersze), 'bez ceny:', bez_ceny, 'bez stawki:', bez_stawki)
print(json.dumps(budzet['razem']), budzet['ostrzezenia'], budzet['poZakonczeniuEtapu']['oszczednosci'])
for gr in warianty:
    print(gr['grupaId'], [(x['wariantId'], x['bruttoGr'], x['roznicaDoWybranegoGr']) for x in gr['warianty']])
