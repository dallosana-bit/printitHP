/** Opens the PDF chosen for printing and removes its temporary files afterwards. */
import { useEffect, useState } from 'react';

import PdfPages, { type OpenedPdf } from '../../modules/pdf-pages';

export interface PdfDocument {
  /** The opened file, or null while opening, after a failure, or in Expo Go. */
  doc: OpenedPdf | null;
  opening: boolean;
  error: string | null;
}

/**
 * `sourceUri` must stay the same for the life of the component; give the
 * component a `key` of the uri so a different file starts fresh.
 */
export function usePdfDocument(sourceUri: string): PdfDocument {
  const [doc, setDoc] = useState<OpenedPdf | null>(null);
  const [opening, setOpening] = useState(PdfPages !== null && sourceUri !== '');
  const [error, setError] = useState<string | null>(null);

  // Make a private, readable copy of the PDF and count its pages.
  useEffect(() => {
    if (!PdfPages || !sourceUri) return;
    let stale = false;
    PdfPages.open(sourceUri)
      .then((opened) => {
        if (!stale) setDoc(opened);
      })
      .catch((reason: unknown) => {
        if (!stale) setError(reason instanceof Error ? reason.message : 'This file could not be opened.');
      })
      .finally(() => {
        if (!stale) setOpening(false);
      });
    return () => {
      stale = true;
    };
  }, [sourceUri]);

  // Leaving the screen removes the copy and the rendered pages.
  useEffect(
    () => () => {
      PdfPages?.clearCache().catch(() => undefined);
    },
    [],
  );

  return { doc, opening, error };
}
