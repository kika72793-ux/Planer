import { magazynZEnv } from './_analityka/magazyn.ts';
import { utworzObslugeZdarzenia } from './_analityka/zdarzenie.ts';

/** Analityka bez śledzenia (E5-05, ADR-037): POST /api/zdarzenie {rodzaj}. */
const pobierz = (url: string, init: RequestInit) => fetch(url, init);
const obsluga = utworzObslugeZdarzenia({
  magazyn: magazynZEnv(process.env, pobierz),
  origin: process.env['PLANER_ORIGIN'],
});

export default { fetch: (z: Request): Promise<Response> => obsluga(z) };
