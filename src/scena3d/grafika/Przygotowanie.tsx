import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type { WebGPURenderer } from 'three/webgpu';
import { znacznik } from '@/scena3d/znaczniki';

/** Po tym czasie (ms) scena rysuje się mimo niedokończonej kompilacji (zgubiony kontekst, błąd). */
const LIMIT_KOMPILACJI_MS = 20_000;

/**
 * Przygotowanie sceny przed pierwszą klatką (E9-12): kompilacja shaderów przez
 * `renderer.compileAsync` (równoległa kompilacja `KHR_parallel_shader_compile` albo asynchroniczne
 * potoki WebGPU — wątek strony pozostaje wolny), po niej `frameloop="demand"` i jedno
 * `invalidate()`. Do tego czasu `Canvas` ma `frameloop="never"` (ustawiony na stałe we właściwości,
 * więc późniejsze renderowania `Canvas` go nie resetują). Po pierwszej klatce woła `naNarysowana`
 * (chowa napis „Przygotowuję scenę…”). Montować jako ostatni element `Canvas`, żeby scena była już
 * zbudowana. Nie trzyma stanu Reacta: ponowne renderowanie sceny w trakcie startu rodziłoby dodatkowe
 * klatki.
 */
export function PrzygotowanieSceny({ naNarysowana }: { naNarysowana: () => void }) {
  const pobierz = useThree((s) => s.get);

  useEffect(() => {
    let zywy = true;
    let animacja = 0;
    const koniec = () => {
      if (!zywy) return;
      zywy = false;
      clearTimeout(limit);
      znacznik('kompilacja-koniec');
      const { frameloop, setFrameloop, invalidate } = pobierz();
      // Przelot kamery (E9-05) uruchomiony przed końcem kompilacji zostawia pętlę ciągłą.
      setFrameloop(frameloop === 'always' ? 'always' : 'demand');
      invalidate();
      // Pętla R3F rysuje w najbliższym odświeżeniu (zamówionym przez `invalidate`), kolejne to
      // pierwsze po jej zakończeniu — wtedy klatka jest już widoczna.
      animacja = requestAnimationFrame(() => {
        animacja = requestAnimationFrame(() => {
          znacznik('pierwsza-klatka');
          naNarysowana();
        });
      });
    };
    const limit = setTimeout(koniec, LIMIT_KOMPILACJI_MS);
    const { gl, scene, camera } = pobierz();
    znacznik('kompilacja-start');
    (gl as unknown as WebGPURenderer).compileAsync(scene, camera).then(koniec, (blad: unknown) => {
      // Bez wstępnej kompilacji scena i tak się narysuje (shadery powstaną w pierwszej klatce).
      console.warn('Wstępna kompilacja shaderów nie powiodła się', blad);
      koniec();
    });
    return () => {
      // Wyjście z efektu (np. podwójny efekt w StrictMode) kończy tę próbę; kolejna zaczyna od nowa.
      zywy = false;
      clearTimeout(limit);
      cancelAnimationFrame(animacja);
    };
  }, [pobierz, naNarysowana]);

  return null;
}
