import type { Dom, Projekt } from '@/projekt/schemat';

/** Pierwszy dom w projekcie (w testach projekt demo ma jeden dom „dom-1”). */
export function pierwszyDom(p: Projekt | undefined): Dom | undefined {
  const o = p?.objects.find((x) => x.type === 'house');
  return o?.type === 'house' ? o : undefined;
}
