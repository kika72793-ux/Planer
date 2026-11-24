import { magazynZEnv } from './_analityka/magazyn.ts';
import { utworzObslugeStatystyk } from './_analityka/statystyki.ts';

/** GET /api/statystyki — sumy z 30 dni; Authorization: Bearer PLANER_PANEL_TOKEN (ADR-037). */
const obsluga = utworzObslugeStatystyk({
  magazyn: magazynZEnv(process.env, (url, init) => fetch(url, init)),
  token: process.env['PLANER_PANEL_TOKEN'],
  origin: process.env['PLANER_ORIGIN'],
});

export default { fetch: (z: Request): Promise<Response> => obsluga(z) };
