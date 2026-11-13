"""Niezależne liczenie wskazówek „co dalej?” (bez kodu aplikacji; predykaty liczone na JSON projektu).
Uruchom z katalogu głównego: python3 tests/wzorcowe/co-dalej-licz.py > tests/wzorcowe/asystent.co-dalej.json
Wskazówka pasuje, gdy wszystkie `gdy` są spełnione i żadne `niegdy`; kolejność: priorytet, potem id."""
import json
import os

W = 'tests/wzorcowe/'
KAT = W + 'scenariusze-fikcyjne/'
PROJEKTY = {
    'demo': KAT + 'projekt-demo.planer.json',
    'pusty': KAT + 'projekt-pusty.planer.json',
    'uldk-bez-domu': KAT + 'projekt-uldk-bez-domu.planer.json',
    'dom-bez-planu': KAT + 'projekt-dom-bez-planu.planer.json',
    'kosztorys-dom': W + 'kosztorys-dom.planer.json',
    'budowa-dom-pietrowy': W + 'budowa-dom-pietrowy.planer.json',
    'geoportal-dzialka': W + 'geoportal-dzialka.planer.json',
    'constructor': KAT + 'projekt-constructor.planer.json',
}
ID_PRZYKLADU = {o['id'] for o in json.load(open(PROJEKTY['demo']))['objects']}

GRANICA_DEMO = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scenariusze-fikcyjne', 'projekt-demo.planer.json')))['site']['boundary']


def predykaty(p, ostrzezenia):
    s = p['site']
    domy = [o for o in p['objects'] if o['type'] == 'house']
    przyklad = s['source'] == 'demo' and len(p['objects']) > 0 and all(o['id'] in ID_PRZYKLADU for o in p['objects'])
    return {
        'jest-przykladem': przyklad,
        'ma-dzialke-z-ewidencji': s['source'] == 'uldk',
        'ma-wlasna-granice': s['source'] in ('manual', 'uldk') or s['boundary'] != GRANICA_DEMO,
        'ma-droge': not przyklad and 'road' in s,
        'ma-plan-miejscowy': not przyklad and 'local' in s['rules'],
        'ma-dom': not przyklad and len(domy) > 0,
        'ma-pokoje': not przyklad and (any(o['type'] == 'partition' for o in p['objects']) or any(len(f['rooms']) > 0 for d in domy for f in d['floors'])),
        'ma-plan-budowy': 'construction' in p,
        'ma-kosztorys': 'costs' in p,
        'ma-ostrzezenia-regul': ostrzezenia > 0,
    }

wskazowki = json.load(open(W + 'pomoc-fikcyjna/co-dalej.json'))['wskazowki']
wynik = {}
for nazwa, sciezka in PROJEKTY.items():
    p = json.load(open(sciezka))
    for ostrzezenia in (0, 3):
        pr = predykaty(p, ostrzezenia)
        pasuje = [w for w in wskazowki if all(pr[x] for x in w['gdy']) and not any(pr[x] for x in w.get('niegdy', []))]
        pasuje.sort(key=lambda w: (w['priorytet'], w['id']))
        wynik[nazwa + '|ostrzezenia-' + str(ostrzezenia)] = [w['id'] for w in pasuje]
print(json.dumps(wynik, ensure_ascii=False, indent=1, sort_keys=True))
