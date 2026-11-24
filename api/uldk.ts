import { utworzObsluge } from './_uldk/obsluga.ts';

/** Proxy ULDK GUGiK (E4-01, ADR-027). Funkcja Vercel: GET /api/uldk?zapytanie=id|nr|xy. */
const obsluga = utworzObsluge({
  pobierz: (url, init) => fetch(url, init),
  origin: process.env['PLANER_ORIGIN'],
});

export default {
  fetch: (zadanie: Request): Promise<Response> => obsluga(zadanie),
};
