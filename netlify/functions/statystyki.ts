import funkcja from '../../api/statystyki.ts';

/** Opakowanie funkcji Vercela dla Netlify (E23-07): ta sama obsługa, ścieżka /api/statystyki. */
export default (zadanie: Request): Promise<Response> => funkcja.fetch(zadanie);

export const config = { path: '/api/statystyki' };
