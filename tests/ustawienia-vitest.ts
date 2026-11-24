import { ustawZrodloMigracji } from '@/zapis/plikLekki';

// Jak w `src/app/start.ts`: migracje doczytują się dynamicznie, gdy zapis ich wymaga (E15-06).
ustawZrodloMigracji(() => import('@/zapis/migracje'));
