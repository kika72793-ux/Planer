import { describe, expect, it } from 'vitest';
import { nasluchuj, popros } from '@/app/pokazPunkt';

describe('pokazPunkt (E21-05d)', () => {
  it('prośba bez nasłuchu czeka i jest doręczona raz przy pierwszym nasłuchu', () => {
    popros({ etapId: 'projekt', punktId: 'a' });
    const odebrane: string[] = [];
    const wypisz = nasluchuj((p) => odebrane.push(p.punktId));
    expect(odebrane).toEqual(['a']);
    const drugi: string[] = [];
    nasluchuj((p) => drugi.push(p.punktId))();
    expect(drugi).toEqual([]);
    popros({ etapId: 'projekt', punktId: 'b' });
    expect(odebrane).toEqual(['a', 'b']);
    wypisz();
    popros({ etapId: 'projekt', punktId: 'c' });
    expect(odebrane).toEqual(['a', 'b']);
    const pozniej: string[] = [];
    nasluchuj((p) => pozniej.push(p.punktId))();
    expect(pozniej).toEqual(['c']);
  });
});
