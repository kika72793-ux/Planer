// Panel statystyk (E5-05) — osobny plik, bo CSP nie dopuszcza skryptów wbudowanych (E23-07).
const NAZWY = {
  'projekt-nowy': 'Nowe projekty',
  'import-uldk': 'Importy ULDK',
  'eksport-pdf': 'Eksporty PDF',
};
const $ = (id) => document.getElementById(id);
const komorka = (tekst, klasa) => {
  const td = document.createElement('td');
  td.textContent = String(tekst);
  if (klasa) td.className = klasa;
  return td;
};
$('formularz').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('stan').textContent = 'Ładowanie…';
  try {
    const r = await fetch('/api/statystyki', {
      headers: { Authorization: 'Bearer ' + $('token').value },
      credentials: 'omit',
    });
    if (r.status === 401) {
      $('stan').textContent = 'Niepoprawny token.';
      return;
    }
    if (!r.ok) {
      $('stan').textContent = 'Statystyki są chwilowo niedostępne.';
      return;
    }
    const d = await r.json();
    $('sumy').replaceChildren(
      ...Object.keys(NAZWY).map((k) => {
        const tr = document.createElement('tr');
        tr.append(komorka(NAZWY[k]), komorka(d.sumy[k], 'n'));
        return tr;
      }),
    );
    $('dni').replaceChildren(
      ...d.szereg.map((w) => {
        const tr = document.createElement('tr');
        tr.append(komorka(w.dzien), ...Object.keys(NAZWY).map((k) => komorka(w[k], 'n')));
        return tr;
      }),
    );
    $('tabela').hidden = false;
    $('szereg').hidden = false;
    $('stan').textContent = 'Dane z ostatnich ' + d.dni + ' dni.';
  } catch {
    $('stan').textContent = 'Nie udało się połączyć z serwerem.';
  }
});
