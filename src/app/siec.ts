import { useSyncExternalStore } from 'react';

/** Stan sieci z `navigator.onLine` i zdarzeń online/offline (E5-03). */
const naZmiane = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

export function useOnline(): boolean {
  return useSyncExternalStore(
    naZmiane,
    () => navigator.onLine,
    () => true,
  );
}
