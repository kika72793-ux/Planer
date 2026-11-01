import { utworzObslugeZgloszenia } from './_analityka/zgloszenie.ts';

/** POST /api/zgloszenie — błąd w przepisie jako issue GitHub (E5-05, ADR-037). */
const obsluga = utworzObslugeZgloszenia({
  pobierz: (url, init) => fetch(url, init),
  token: process.env['GITHUB_TOKEN'],
  repo: process.env['GITHUB_REPO'],
  origin: process.env['PLANER_ORIGIN'],
});

export default { fetch: (z: Request): Promise<Response> => obsluga(z) };
