import { afterEach, describe, expect, it, vi } from 'vitest';
import { znacznik } from '@/scena3d/znaczniki';

describe('znaczniki czasu wejścia w 3D (E9-12)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ustawia performance.mark z przedrostkiem scena3d:', () => {
    const mark = vi.spyOn(performance, 'mark');
    znacznik('test-przedrostek');
    expect(mark).toHaveBeenCalledWith('scena3d:test-przedrostek');
    expect(performance.getEntriesByName('scena3d:test-przedrostek')).toHaveLength(1);
  });

  it('każda nazwa tylko raz na sesję', () => {
    const mark = vi.spyOn(performance, 'mark');
    znacznik('test-raz');
    znacznik('test-raz');
    znacznik('test-raz');
    znacznik('test-inna');
    expect(mark).toHaveBeenCalledTimes(2);
  });
});
