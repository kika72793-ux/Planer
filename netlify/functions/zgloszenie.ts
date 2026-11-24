import funkcja from '../../api/zgloszenie.ts';

/** Opakowanie funkcji Vercela dla Netlify (E23-07): ta sama obsługa, ścieżka /api/zgloszenie. */
export default (zadanie: Request): Promise<Response> => funkcja.fetch(zadanie);

export const config = { path: '/api/zgloszenie' };
