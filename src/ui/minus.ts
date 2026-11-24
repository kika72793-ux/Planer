/**
 * Minus typograficzny (U+2212) w tekstach wyświetlanych (E23-14): „-3,50 m” → „−3,50 m”.
 * Tylko znak przed cyfrą na początku tekstu albo po spacji, nawiasie lub średniku — myślniki
 * w słowach i zakresach zostają. Nie dla pól edycji, CSV, nazw plików i danych (tam zwykły „-”;
 * parsery przyjmują oba znaki).
 */
export const zMinusem = (tekst: string): string => tekst.replace(/(^|[\s(;])-(?=\d)/g, '$1−');
