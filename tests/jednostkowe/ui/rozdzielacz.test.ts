import { describe, expect, it } from 'vitest';
import { czyPodzial, przytnijPodzial, procentZKlawisza, procentZPolozenia } from '@/ui/rozdzielacz';

describe('procentZPolozenia', () => {
  it('liczy i zaokrągla do całości', () => {
    expect(procentZPolozenia(500, 0, 1000)).toBe(50);
    expect(procentZPolozenia(333, 0, 1000)).toBe(33);
    expect(procentZPolozenia(1105, 100, 1100)).toBe(80);
    expect(procentZPolozenia(350, 100, 1100)).toBe(25);
  });
  it('przycina do 20…80', () => {
    expect(procentZPolozenia(-50, 0, 1000)).toBe(20);
    expect(procentZPolozenia(5000, 0, 1000)).toBe(80);
  });
  it('zdegenerowany zakres daje 50', () => {
    expect(procentZPolozenia(10, 100, 100)).toBe(50);
    expect(procentZPolozenia(10, 100, 50)).toBe(50);
    expect(procentZPolozenia(Number.NaN, 0, 100)).toBe(50);
  });
});

describe('procentZKlawisza', () => {
  it('strzałki ±5', () => {
    expect(procentZKlawisza('ArrowRight', 50)).toBe(55);
    expect(procentZKlawisza('ArrowLeft', 50)).toBe(45);
  });
  it('z niewielokrotności 5 — do najbliższej wielokrotności w kierunku', () => {
    expect(procentZKlawisza('ArrowRight', 52)).toBe(55);
    expect(procentZKlawisza('ArrowLeft', 52)).toBe(50);
    expect(procentZKlawisza('ArrowLeft', 53)).toBe(50);
    expect(procentZKlawisza('ArrowRight', 58)).toBe(60);
  });
  it('przycina na krańcach', () => {
    expect(procentZKlawisza('ArrowLeft', 20)).toBe(20);
    expect(procentZKlawisza('ArrowRight', 80)).toBe(80);
    expect(procentZKlawisza('ArrowRight', 79)).toBe(80);
  });
  it('Home, End, Enter', () => {
    expect(procentZKlawisza('Home', 60)).toBe(20);
    expect(procentZKlawisza('End', 60)).toBe(80);
    expect(procentZKlawisza('Enter', 60)).toBe(50);
  });
  it('inne klawisze — null', () => {
    expect(procentZKlawisza('a', 50)).toBeNull();
    expect(procentZKlawisza('Tab', 50)).toBeNull();
  });
});

describe('przytnijPodzial i czyPodzial', () => {
  it('przycina i zaokrągla', () => {
    expect(przytnijPodzial(10)).toBe(20);
    expect(przytnijPodzial(90)).toBe(80);
    expect(przytnijPodzial(55.5)).toBe(56);
    expect(przytnijPodzial(Number.POSITIVE_INFINITY)).toBe(50);
  });
  it('czyPodzial wymaga całkowitej 20…80', () => {
    expect(czyPodzial(20)).toBe(true);
    expect(czyPodzial(80)).toBe(true);
    expect(czyPodzial(19)).toBe(false);
    expect(czyPodzial(55.5)).toBe(false);
    expect(czyPodzial('50')).toBe(false);
  });
});
