export type PaperKey = 'letter' | 'a4';

export interface Paper {
  key: PaperKey;
  label: string;
  /** IPP media keyword understood by the printer. */
  media: string;
  widthInches: number;
  heightInches: number;
}

export const PAPERS: Record<PaperKey, Paper> = {
  letter: {
    key: 'letter',
    label: 'Letter',
    media: 'na_letter_8.5x11in',
    widthInches: 8.5,
    heightInches: 11,
  },
  a4: {
    key: 'a4',
    label: 'A4',
    media: 'iso_a4_210x297mm',
    widthInches: 210 / 25.4,
    heightInches: 297 / 25.4,
  },
};

/** The printer's native resolution; rendering finer than this gains nothing. */
export const PRINT_DPI = 300;

export function pixelSize(paper: Paper, dpi = PRINT_DPI): { width: number; height: number } {
  return {
    width: Math.round(paper.widthInches * dpi),
    height: Math.round(paper.heightInches * dpi),
  };
}

/**
 * Parses "1-3, 5, 8-" into zero-based page indexes, in the order written.
 * An empty string means every page. Throws an Error with a readable message.
 */
export function parsePageRange(input: string, pageCount: number): number[] {
  // "1 - 3" and "1–3" both mean 1-3.
  const text = input.trim().replace(/\s*[-–]\s*/g, '-');
  if (text === '') return Array.from({ length: pageCount }, (_, index) => index);

  const pages: number[] = [];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d*)-(\d*)$/.exec(part) ?? /^(\d+)$/.exec(part);
    if (!match || part === '-') throw new Error(`"${part}" is not a page number or range.`);

    const isRange = match.length === 3;
    const first = match[1] ? Number(match[1]) : 1;
    const last = isRange ? (match[2] ? Number(match[2]) : pageCount) : first;
    if (first < 1 || last < 1 || first > pageCount || last > pageCount) {
      throw new Error(`This document has pages 1 to ${pageCount}.`);
    }
    if (last < first) throw new Error(`"${part}" runs backwards.`);
    for (let page = first; page <= last; page++) {
      if (!pages.includes(page - 1)) pages.push(page - 1);
    }
  }
  if (pages.length === 0) throw new Error('Choose at least one page.');
  return pages;
}
