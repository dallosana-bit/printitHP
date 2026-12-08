/** The "Pages" field: what was typed, and which pages that means. */
import { useMemo, useState } from 'react';

import { parsePageRange } from '../printer/paper';

export interface PageSelection {
  rangeText: string;
  setRangeText: (text: string) => void;
  /** Zero-based page indexes in print order; empty while the text is invalid. */
  pages: number[];
  /** The same pages as a set, for quick "is this page included?" checks. */
  selected: ReadonlySet<number>;
  /** What is wrong with the typed range, if anything. */
  error: string | null;
}

export function usePageSelection(pageCount: number): PageSelection {
  const [rangeText, setRangeText] = useState('');

  const { pages, error } = useMemo(() => {
    if (pageCount === 0) return { pages: [] as number[], error: null as string | null };
    try {
      return { pages: parsePageRange(rangeText, pageCount), error: null };
    } catch (reason) {
      return {
        pages: [],
        error: reason instanceof Error ? reason.message : 'Check the page range.',
      };
    }
  }, [pageCount, rangeText]);

  const selected = useMemo(() => new Set(pages), [pages]);

  return { rangeText, setRangeText, pages, selected, error };
}
