import funkcja from '../../api/uldk.ts';

/** Opakowanie funkcji Vercela dla Netlify (E23-07): ta sama obsługa, ścieżka /api/uldk. */
export default (zadanie: Request): Promise<Response> => funkcja.fetch(zadanie);

export const config = { path: '/api/uldk' };
