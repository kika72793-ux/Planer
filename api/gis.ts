import { utworzObsluge } from './_gis/obsluga.ts';

/** Proxy usług GUGiK (E11-01b, ADR-045). Funkcja Vercel: GET /api/gis?usluga=orto|nmt&…. */
const obsluga = utworzObsluge({
  pobierz: (url, init) => fetch(url, init),
  origin: process.env['PLANER_ORIGIN'],
});

export default {
  fetch: (zadanie: Request): Promise<Response> => obsluga(zadanie),
};
