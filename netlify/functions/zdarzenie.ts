import funkcja from '../../api/zdarzenie.ts';

/** Opakowanie funkcji Vercela dla Netlify (E23-07): ta sama obsługa, ścieżka /api/zdarzenie. */
export default (zadanie: Request): Promise<Response> => funkcja.fetch(zadanie);

export const config = { path: '/api/zdarzenie' };
