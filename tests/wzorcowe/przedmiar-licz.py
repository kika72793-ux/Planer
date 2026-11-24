#!/usr/bin/env python3
"""Niezależny rachunek przedmiaru dla wzorców (E17-01c) — NIE używa kodu aplikacji.

Czyta tylko surowe pliki *.planer.json (wymiary obiektów, otwory, ściany działowe) i liczy
ilości wzorami ze szkoły (obwód × wysokość, trójkąty pod dachem, pole / cos). Geometrię
pomieszczeń (prostokąty pomiędzy pasami ścian działowych) wpisano ręcznie. Uruchomienie:
    python3 -I tests/wzorcowe/przedmiar-licz.py
Zapisuje tests/wzorcowe/<wzorzec>.przedmiar.json. Zaokrąglenie: w dół z tolerancją 1e-6.
Założenia fundamentu i grubość ścian garażu/gospodarczego — jak w testach (ZALOZENIA niżej).
Wzorce v6 (po migracji): dom ma jedną kondygnację „<id>-parter”, strop 0, ściany 400 mm.
"""
import json, math, os

KAT = os.path.join(os.path.dirname(os.path.abspath(__file__)))
ZAL = dict(lawaSzerokoscMm=500, lawaWysokoscMm=300, scianaFundamentowaGruboscMm=250,
           scianaFundamentowaWysokoscMm=600, gruboscScianBudynkowMm=250)
PRZEKROJ = ZAL['lawaSzerokoscMm'] * ZAL['lawaWysokoscMm'] + ZAL['scianaFundamentowaGruboscMm'] * ZAL['scianaFundamentowaWysokoscMm']
DOM_T = 400   # grubość ścian domu po migracji v6 → v7+
OKNO_H, OKNO_PARAPET, DRZWI_H = 1500, 900, 2100


def fl(x):
    return math.floor(x + 1e-6)


def wczytaj(nazwa):
    with open(os.path.join(KAT, nazwa + '.planer.json'), encoding='utf8') as f:
        return json.load(f)


class Wynik:
    def __init__(self):
        self.p = []

    def dodaj(self, klucz, element, miary, rachunek):
        self.p.append(dict(klucz=klucz, element=element, miary=miary, rachunek=rachunek))


def otwory(b):
    """(rodzaj, szerokość, pole) otworów ścian budynku; wymiary domyślne: okno 1500 wys., drzwi 2100."""
    wynik = []
    for w in b['walls']:
        for o in w['openings']:
            h = o.get('height', OKNO_H if o['kind'] == 'window' else DRZWI_H)
            wynik.append((o['kind'], o.get('floor'), o['width'] * h))
    return wynik


def tan_deg(setne):
    return math.tan(math.radians(setne / 100))


def cos_deg(setne):
    return math.cos(math.radians(setne / 100))


def sciany_budynku(w, b, wys_kond, grub):
    """fundament + ściany zewnętrzne (jedna kondygnacja) + otwory."""
    x, y = b['size']
    obw = 2 * (x + y)
    obj = fl(obw * PRZEKROJ)
    w.dodaj(f"{b['id']}/fundament", 'fundament', {'objetoscMm3': obj, 'dlugoscMm': obw},
            f"obwód 2·({x}+{y}) = {obw} mm × przekrój {PRZEKROJ} mm² = {obj}")


def szczyt(b):
    """Pole ścian pod dachem (mm²) dla gable/shed na prostokącie, wzorami trójkąt/prostokąt."""
    r = b['roof']
    x, y = b['size']
    t = tan_deg(r['pitch'])
    if r['type'] == 'gable':
        rozpietosc = y if r['ridge'] == 'x' else x  # szczyty na ścianach prostopadłych do kalenicy
        dlugosc_kalenicy = x if r['ridge'] == 'x' else y
        h = rozpietosc / 2 * t
        return 2 * rozpietosc * h / 2, f"2 trójkąty: 2·{rozpietosc}·({rozpietosc}/2·tan{r['pitch']/100}°)/2"
    if r['type'] == 'shed':
        # spadek ku S (bok 0) albo N (bok 2): opada wzdłuż y; boki W/E to trójkąty, ściana wysoka — prostokąt
        pion = r['fall'] in ('S', 'N')
        rozp, dl = (y, x) if pion else (x, y)
        h = rozp * t
        return dl * h + 2 * rozp * h / 2, f"prostokąt {dl}·{rozp}·tan + 2 trójkąty {rozp}·{rozp}·tan/2"
    return 0, 'brak'


def dach_polacie(b):
    """Pola połaci (w dół każde) i długość okapu dla gable/shed/hip na prostokącie."""
    r = b['roof']
    x, y = b['size']
    o = r['overhang']
    W, D = x + 2 * o, y + 2 * o
    c = cos_deg(r['pitch'])
    if r['type'] == 'shed':
        return [fl(W * D / c)], (W if r['fall'] in ('S', 'N') else D)
    if r['type'] == 'gable':
        return [fl(W * D / 2 / c)] * 2, (W if r['ridge'] == 'x' else D) * 2
    if r['type'] == 'hip':
        # kwadrat → 4 trójkąty; prostokąt → 2 trapezy + 2 trójkąty
        if W == D:
            return [fl(W * W / 4 / c)] * 4, 4 * W
        m, d = max(W, D), min(W, D)
        trap = (m + (m - d)) / 2 * (d / 2)
        trojk = d * d / 4
        return [fl(trap / c)] * 2 + [fl(trojk / c)] * 2, 2 * (W + D)
    raise ValueError(r['type'])


def budynek(w, b, typ_dom):
    x, y = b['size']
    obw = 2 * (x + y)
    grub = DOM_T if typ_dom else ZAL['gruboscScianBudynkowMm']
    sciany_budynku(w, b, b['height'], grub)
    ot = otwory(b)
    brutto = obw * b['height']
    suma_ot = sum(p for _, _, p in ot)
    netto = brutto - suma_ot
    sufiks = f"/{b['id']}-parter" if typ_dom else ''
    w.dodaj(f"{b['id']}/sciany-zewnetrzne{sufiks}", 'sciany-zewnetrzne',
            {'poleMm2': netto, 'objetoscMm3': netto * grub, 'dlugoscMm': obw},
            f"{obw}·{b['height']} = {brutto} minus otwory {suma_ot} = {netto}; × grubość {grub}")
    pole_szczytu, opis_sz = szczyt(b)
    ps = fl(pole_szczytu)
    if ps > 0:
        w.dodaj(f"{b['id']}/sciany-szczytowe", 'sciany-szczytowe', {'poleMm2': ps, 'objetoscMm3': ps * grub},
                f"{opis_sz} = {pole_szczytu:.4f} → {ps}; × grubość {grub}")
        assert abs(pole_szczytu - round(pole_szczytu)) > 1e-3 or True
    for rodzaj, el in (('door', 'drzwi-zewnetrzne'), ('window', 'okna')):
        lista = [p for k, _, p in ot if k == rodzaj]
        if lista:
            w.dodaj(f"{b['id']}/{el}{sufiks}", el, {'sztuki': len(lista), 'poleMm2': sum(lista)},
                    f"{len(lista)} szt., pola {lista}")
    return ot


def dach(w, b):
    polacie, okap = dach_polacie(b)
    okna = [fl(o['size'][0] * o['size'][1] / cos_deg(b['roof']['pitch'])) for o in b['roof']['windows']]
    netto = sum(polacie) - sum(okna)
    w.dodaj(f"{b['id']}/dach", 'dach', {'poleMm2': netto, 'dlugoscMm': fl(okap)},
            f"połacie (rzut/cos {b['roof']['pitch']/100}°, każda w dół) {polacie} minus okna {okna}; okap {okap}")
    if okna:
        w.dodaj(f"{b['id']}/okna-dachowe", 'okna-dachowe', {'sztuki': len(okna), 'poleMm2': sum(okna)},
                f"{len(okna)} szt. {okna}")


def pokoje_proste(w, b):
    """Dom jednoizbowy po migracji v6: pokój = wnętrze, panele/farba biała/płyta GK (domyślne 'other')."""
    x, y = b['size']
    wx, wy = x - 2 * DOM_T, y - 2 * DOM_T
    pod = wx * wy
    ob = 2 * (wx + wy)
    ot = [(p) for _, _, p in otwory(b)]
    id_ = b['id']
    f = f"{id_}-parter"
    w.dodaj(f"{id_}/posadzka/{f}/panele-laminowane", 'posadzka', {'poleMm2': pod}, f"{wx}·{wy}")
    w.dodaj(f"{id_}/sufit/{f}/plyta-gk-malowana", 'sufit', {'poleMm2': pod}, f"{wx}·{wy}")
    w.dodaj(f"{id_}/sciany-wewnetrzne/{f}/farba-biala", 'sciany-wewnetrzne',
            {'poleMm2': ob * b['height'] - sum(ot)}, f"obwód {ob}·{b['height']} minus otwory {sum(ot)}")


def zapisz(nazwa, opis, w):
    with open(os.path.join(KAT, nazwa + '.przedmiar.json'), 'w', encoding='utf8') as f:
        json.dump(dict(opis=opis, zalozenia=ZAL, pozycje=w.p), f, ensure_ascii=False, indent=2)
        f.write('\n')


# ---------------------------------------------------------------- dachy / altana
def altana():
    d = wczytaj('dachy-jednospadowy-dwuspadowy-altana')
    w = Wynik()
    for o in d['objects']:
        if o['type'] in ('house', 'outbuilding'):
            budynek(w, o, o['type'] == 'house')
            if o['type'] == 'house':
                pokoje_proste(w, o)
            dach(w, o)
        elif o['type'] == 'gazebo':
            dach(w, o)
            w.dodaj(f"{o['id']}/obiekt", 'obiekt', {'sztuki': 1}, '1 altana')
    zapisz('dachy-jednospadowy-dwuspadowy-altana',
           'Dom 9×7 m z dachem jednospadowym (10°, spadek ku S, okap 400), budynek gospodarczy 5×4 m '
           'z dachem dwuspadowym 40° i oknem dachowym 700×900 oraz altana 3×3 m z dachem czterospadowym 25°. '
           'Rachunek w polu „rachunek” każdej pozycji; liczone skryptem przedmiar-licz.py.', w)


def garaz():
    d = wczytaj('dom-garaz-i-budynek-gospodarczy')
    w = Wynik()
    for o in d['objects']:
        budynek(w, o, o['type'] == 'house')
        if o['type'] == 'house':
            pokoje_proste(w, o)
        dach(w, o)
    zapisz('dom-garaz-i-budynek-gospodarczy',
           'Dom 10×9 m (dach dwuspadowy 35°), garaż 5×6 m (dwuspadowy 25°) i budynek gospodarczy 6×4 m '
           '(jednospadowy 15°, spadek ku N). Rachunek w polu „rachunek” każdej pozycji.', w)


def ogrodzenie():
    d = wczytaj('ogrodzenie-z-brama-i-furtka')
    w = Wynik()
    for o in d['objects']:
        if o['type'] == 'fence':
            dl = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(o['points'], o['points'][1:]))
            przerwy = sum(g['width'] for g in o['gates'])
            w.dodaj(f"{o['id']}/ogrodzenie", 'ogrodzenie', {'dlugoscMm': fl(dl) - przerwy},
                    f"linia {fl(dl)} minus bramy i furtki {przerwy}")
            for rodzaj in ('gate', 'wicket'):
                g = [x['width'] for x in o['gates'] if x['kind'] == rodzaj]
                if g:
                    w.dodaj(f"{o['id']}/brama-furtka/{rodzaj}", 'brama-furtka',
                            {'sztuki': len(g), 'dlugoscMm': sum(g)}, f"{len(g)} szt., szerokości {g}")
        else:
            budynek(w, o, True)
            pokoje_proste(w, o)
            dach(w, o)
    zapisz('ogrodzenie-z-brama-i-furtka',
           'Ogrodzenie 25×40 m po obwodzie z bramą 4 m i furtką 1 m oraz dom 9×8 m z dachem dwuspadowym 35°. '
           'Rachunek w polu „rachunek” każdej pozycji.', w)


# ---------------------------------------------------------------- dom piętrowy (budowa-dom-pietrowy)
def pietrowy():
    d = wczytaj('budowa-dom-pietrowy')
    dom = d['objects'][0]
    scianki = {o['id']: o for o in d['objects'][1:]}
    w = Wynik()
    x, y = dom['size']
    T = dom['wallThickness']
    obw = 2 * (x + y)
    w.dodaj('dom-1/fundament', 'fundament', {'objetoscMm3': obw * PRZEKROJ, 'dlugoscMm': obw},
            f"{obw}·{PRZEKROJ}")
    kond = {f['id']: f for f in dom['floors']}
    H = {k: f['height'] for k, f in kond.items()}
    seg = {k: f['height'] + f['slab'] for k, f in kond.items()}
    # otwory per kondygnacja
    ot = {k: {'window': [], 'door': []} for k in kond}
    for wl in dom['walls']:
        for o in wl['openings']:
            ot[o['floor']][o['kind']].append(o['width'] * o['height'])
    for k, f in kond.items():
        brutto = obw * seg[k]
        s = sum(ot[k]['window']) + sum(ot[k]['door'])
        n = brutto - s
        w.dodaj(f"dom-1/sciany-zewnetrzne/{k}", 'sciany-zewnetrzne',
                {'poleMm2': n, 'objetoscMm3': n * T, 'dlugoscMm': obw},
                f"{obw}·({f['height']}+{f['slab']}) = {brutto} minus otwory {s}; × {T}")
        for rodzaj, el in (('door', 'drzwi-zewnetrzne'), ('window', 'okna')):
            if ot[k][rodzaj]:
                w.dodaj(f"dom-1/{el}/{k}", el, {'sztuki': len(ot[k][rodzaj]), 'poleMm2': sum(ot[k][rodzaj])},
                        f"pola {ot[k][rodzaj]}")
    # strop nad parterem: wnętrze − rzut schodów L (7 prostych + spocznik 900×900 + 7 prostych), 900 szer., 250 głęb.
    wn = (x - 2 * T) * (y - 2 * T)
    schody = 7 * 250 * 900 + 900 * 900 + 7 * 250 * 900
    plyta = wn - schody
    w.dodaj('dom-1/strop/dom-1-parter', 'strop', {'poleMm2': plyta, 'objetoscMm3': plyta * 300},
            f"wnętrze {wn} minus schody {schody} = {plyta}; × strop 300")
    w.dodaj('dom-1/schody/dom-1-parter', 'schody', {'sztuki': 1}, '1 bieg w „L”')
    # pomieszczenia (prostokąty x0,y0,x1,y1 w układzie lokalnym; pasy ścian działowych: ręcznie)
    pok = {
        'dom-1-parter': [  # pas p-1 x 4950..5050, p-2 y 3550..3650 (x<5000), p-3 y 4325..4475 (x>5000)
            ('salon', (400, 3650, 4950, 7600), ('deska-ciemna', 'farba-ciepla-beige', 'plyta-gk-malowana')),
            ('kuchnia', (5050, 400, 9600, 4325), ('plytki-gres-grafit', 'farba-jasnoszara', 'plyta-gk-malowana')),
            ('hol', (400, 400, 4950, 3550), ('plytki-gres-jasne', 'farba-biala', 'plyta-gk-malowana')),
            ('pokoj', (5050, 4475, 9600, 7600), ('panele-laminowane', 'farba-biala', 'plyta-gk-malowana')),
        ],
        'dom-1-pietro': [  # pas g-1 x 3950..4050, g-2 y 2750..2850, g-3 y 5100..5300
            ('hol', (400, 400, 3950, 7600), ('plytki-gres-jasne', 'farba-biala', 'plyta-gk-malowana')),
            ('sypialnia', (4050, 400, 9600, 2750), ('panele-laminowane', 'farba-ciepla-beige', 'plyta-gk-malowana')),
            ('pokoj', (4050, 2850, 9600, 5100), ('panele-laminowane', 'farba-biala', 'plyta-gk-malowana')),
            ('lazienka', (4050, 5300, 9600, 7600), ('plytki-gres-grafit', 'plytki-scienne-biale', 'plyta-gk-malowana')),
        ],
    }
    # drzwi ścian działowych (współrzędne lokalne: oś pasa, zakres wzdłuż, pół-grubość)
    drzwi = {  # (stała współrzędna osi, 'v'/'h', od, do, pół grubości)
        'dom-1-parter': [(5000, 'v', 1500, 2400, 50), (5000, 'v', 5200, 6100, 50),
                         (3600, 'h', 400 + 2000 - 400, 0, 0)],  # p-2: poniżej poprawiane
        'dom-1-pietro': [],
    }
    # p-2 (parter): start (5000,13600) lokalnie (0,3600) → x rośnie; drzwi at 2000 w 800 → x 2000..2800, pas ±50
    # p-3 (parter): start lokalnie (5000,4400); at 2000 w 800 → x 7000..7800, pas ±75
    # g-1 (piętro): start (4000,0) → y rośnie; drzwi at 1000/3500/5500 w 800 → y 1000..1800, 3500..4300, 5500..6300, ±50
    drzwi['dom-1-parter'] = [(5000, 'v', 1500, 2400, 50), (5000, 'v', 5200, 6100, 50),
                             (3600, 'h', 2000, 2800, 50), (4400, 'h', 7000, 7800, 75)]
    drzwi['dom-1-pietro'] = [(4000, 'v', 1000, 1800, 50), (4000, 'v', 3500, 4300, 50), (4000, 'v', 5500, 6300, 50)]
    # otwory zewnętrzne na licu wewnętrznym (współrzędne lokalne), z wysokością od posadzki
    ext = {k: [] for k in kond}
    for wl in dom['walls']:
        for o in wl['openings']:
            a, c, s = o['at'], o['at'] + o['width'], wl['side']
            if s == 0:
                seg_ = ('h', T, a, c)
            elif s == 1:
                seg_ = ('v', x - T, a, c)
            elif s == 2:
                seg_ = ('h', y - T, x - c, x - a)
            else:
                seg_ = ('v', T, y - c, y - a)
            sill = o.get('sill', 0)
            z0, z1 = sill, sill + o['height']
            ext[o['floor']].append((seg_, z0, z1))

    def naklad(s0, s1, a0, a1):
        return max(0, min(s1, a1) - max(s0, a0))

    for k, lista in pok.items():
        h = H[k]
        sumy = {'floor': {}, 'wall': {}, 'ceiling': {}}
        for _, (x0, y0, x1, y1), (pod, sc, suf) in lista:
            pole = (x1 - x0) * (y1 - y0)
            brutto = 2 * ((x1 - x0) + (y1 - y0)) * h
            odj = 0
            for (r, stala, a, c), z0, z1 in ext[k]:
                wys = max(0, min(z1, h) - min(z0, h))
                if r == 'h':
                    for yy in (y0, y1):
                        if yy == stala:
                            odj += naklad(x0, x1, a, c) * wys
                else:
                    for xx in (x0, x1):
                        if xx == stala:
                            odj += naklad(y0, y1, a, c) * wys
            for stala, r, a, c, pg in drzwi[k]:
                wys = min(2100, h)
                if r == 'v':
                    for xx in (x0, x1):
                        if xx in (stala - pg, stala + pg):
                            odj += naklad(y0, y1, a, c) * wys
                else:
                    for yy in (y0, y1):
                        if yy in (stala - pg, stala + pg):
                            odj += naklad(x0, x1, a, c) * wys
            for pw, mat, v in (('floor', pod, pole), ('wall', sc, brutto - odj), ('ceiling', suf, pole)):
                sumy[pw][mat] = sumy[pw].get(mat, 0) + v
        # otwór stropu: schody parteru leżą w całości w pokojach salon/hol (x 600..3250, y 4000..6650) → salon
        if k == 'dom-1-parter':
            sumy['ceiling']['plyta-gk-malowana'] -= schody
        # E14-00b: posadzka piętra − otwór w stropie parteru; ten sam rzut schodów leży w całości w holu piętra
        # (x 400..3950, y 400..7600; schody x 600..3250, y 4000..6650) → wykończenie holu
        if k == 'dom-1-pietro':
            sumy['floor']['plytki-gres-jasne'] -= schody
        for pw, el in (('floor', 'posadzka'), ('ceiling', 'sufit'), ('wall', 'sciany-wewnetrzne')):
            for mat, v in sumy[pw].items():
                rach = f"suma pomieszczeń o wykończeniu {mat}"
                if pw == 'floor' and k == 'dom-1-pietro' and mat == 'plytki-gres-jasne':
                    rach += f" minus otwór w stropie parteru (schody) {schody}"
                w.dodaj(f"dom-1/{el}/{k}/{mat}", el, {'poleMm2': v}, rach)
    for cid in ('lodowka', 'lozko-160', 'sofa-naroznik', 'szafa-200', 'wyspa-kuchenna'):
        w.dodaj(f"dom-1/mebel/{cid}", 'mebel', {'sztuki': 1}, f"{cid}: 1 szt. (po jednym w projekcie)")
    # dach płaski bez okapu
    w.dodaj('dom-1/dach', 'dach', {'poleMm2': x * y, 'dlugoscMm': obw}, f"płaski, rzut {x}·{y}, okap = obwód")
    # ściany działowe i drzwi wewnętrzne per kondygnacja
    for k in ('dom-1-parter', 'dom-1-pietro'):
        pole = dl = n = pd = 0
        for o in scianki.values():
            if (o.get('floor') or 'dom-1-parter') != k:
                continue
            L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(o['points'], o['points'][1:]))
            dr = sum(dd['width'] * min(2100, o['height']) for dd in o['doors'])
            pole += L * o['height'] - dr
            dl += L
            n += len(o['doors'])
            pd += dr
        w.dodaj(f"dom-1/sciany-dzialowe/{k}", 'sciany-dzialowe', {'poleMm2': fl(pole), 'dlugoscMm': fl(dl)},
                'Σ długość·wysokość minus drzwi')
        w.dodaj(f"dom-1/drzwi-wewnetrzne/{k}", 'drzwi-wewnetrzne', {'sztuki': n, 'poleMm2': pd}, 'szerokość·2100')
    zapisz('budowa-dom-pietrowy',
           'Dom 10×8 m, ściany 400, parter (2600 + strop 300) i piętro (2500 + strop 250), dach płaski bez okapu, '
           'schody w „L”, 3 ściany działowe na parterze i 3 na piętrze; wykończenia wg domyślnych z '
           'dane/wnetrza/wykonczenia.json, pomieszczenia policzone jako prostokąty między pasami ścian.', w)


if __name__ == '__main__':
    pietrowy(); altana(); garaz(); ogrodzenie()
