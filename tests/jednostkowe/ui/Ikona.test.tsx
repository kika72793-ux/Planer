// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import FileText from 'lucide-react/icons/file-text';
import FolderOpen from 'lucide-react/icons/folder-open';
import History from 'lucide-react/icons/history';
import Keyboard from 'lucide-react/icons/keyboard';
import Monitor from 'lucide-react/icons/monitor';
import Moon from 'lucide-react/icons/moon';
import Redo2 from 'lucide-react/icons/redo-2';
import Save from 'lucide-react/icons/save';
import Settings2 from 'lucide-react/icons/settings-2';
import Sun from 'lucide-react/icons/sun';
import Undo2 from 'lucide-react/icons/undo-2';
import { afterEach, describe, expect, it } from 'vitest';
import { Ikona, NAZWY_IKON, type NazwaIkony } from '@/ui/Ikona';

afterEach(cleanup);

/** Oryginały z lucide-react; typ `Record` wymusza dopisanie oryginału przy każdej nowej ikonie. */
const ORYGINALY: Record<NazwaIkony, typeof Sun> = {
  'undo-2': Undo2,
  'redo-2': Redo2,
  'folder-open': FolderOpen,
  save: Save,
  'file-text': FileText,
  history: History,
  keyboard: Keyboard,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  'settings-2': Settings2,
};

const svg = (el: Element) => el.querySelector('svg') as SVGSVGElement;
const ATRYBUTY = ['viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'];

describe('Ikona', () => {
  it.each(NAZWY_IKON)('„%s” ma te same kształty i styl linii co lucide-react', (nazwa) => {
    const nasza = svg(render(<Ikona nazwa={nazwa} />).container);
    const Oryginal = ORYGINALY[nazwa];
    const wzor = svg(render(<Oryginal size={16} />).container);
    expect(nasza.innerHTML).toBe(wzor.innerHTML);
    expect(nasza.innerHTML).not.toBe('');
    for (const a of ATRYBUTY) expect(nasza.getAttribute(a), a).toBe(wzor.getAttribute(a));
    expect(nasza.getAttribute('width')).toBe('16');
    expect(nasza.getAttribute('height')).toBe('16');
  });

  it('jest dekoracją: aria-hidden, bez fokusu; rozmiar i klasa z właściwości', () => {
    const el = svg(render(<Ikona nazwa="sun" rozmiar={20} className="shrink-0" />).container);
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.getAttribute('focusable')).toBe('false');
    expect(el.getAttribute('width')).toBe('20');
    expect(el.getAttribute('class')).toBe('shrink-0');
  });
});
