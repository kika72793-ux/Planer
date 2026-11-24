/** Dzień oceny (RRRR-MM-DD, czas lokalny). */
export function dzisiaj(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dz = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dz}`;
}
