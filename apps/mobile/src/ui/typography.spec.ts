import { describe, expect, it } from 'vitest';
import { keepTogether, tidyChildren } from './typography';

describe('keepTogether', () => {
  it('never leaves French punctuation alone on a line', () => {
    expect(keepTogether('Quelles pièces y a-t-il ?')).toBe('Quelles pièces y a-t-il\u00a0?');
    expect(keepTogether('Suivant : « le salon »')).toBe('Suivant\u00a0: «\u00a0le salon\u00a0»');
  });

  it('keeps hyphenated words whole in titles only', () => {
    expect(keepTogether('où peut-on aller ?', true)).toBe('où peut\u2011on aller\u00a0?');
    expect(keepTogether('peut-on')).toBe('peut-on');
    expect(keepTogether('9-10 h - Jeanne', true)).toBe('9-10\u00a0h - Jeanne');
  });

  it('never separates a figure from its unit', () => {
    expect(keepTogether('activité pendant 8 min')).toBe('activité pendant 8\u00a0min');
    expect(keepTogether('de 9 h à 10 h, 45 %')).toBe('de 9\u00a0h à 10\u00a0h, 45\u00a0%');
    expect(keepTogether('3 hours, 2 windows')).toBe('3 hours, 2 windows');
  });

  it('leaves the texts of the other languages as they are', () => {
    expect(keepTogether('Which rooms are there?', true)).toBe('Which rooms are there?');
  });
});

describe('tidyChildren', () => {
  it('joins plain words and leaves anything else untouched', () => {
    expect(tidyChildren(['Lit', ' : ', 2])).toBe('Lit\u00a0: 2');
    expect(tidyChildren(['a ?', null])).toEqual(['a ?', null]);
    expect(tidyChildren(null)).toBeNull();
  });
});
