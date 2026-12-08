/** Renders one PDF page as a small image. */
import { useEffect, useState } from 'react';

import PdfPages from '../../modules/pdf-pages';

export interface PageThumbnail {
  /** The image file, or null until it is ready. */
  uri: string | null;
  failed: boolean;
}

/** `width` and `height` are the size on screen, in layout units. */
export function usePageThumbnail(
  pdfUri: string,
  pageIndex: number,
  width: number,
  height: number,
): PageThumbnail {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!PdfPages) return;
    let stale = false;
    // Rendered at 3x the on-screen size so it stays sharp on dense displays.
    PdfPages.renderPage(pdfUri, pageIndex, width * 3, height * 3, 75, true)
      .then((image) => {
        if (!stale) setUri(image.uri);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [pdfUri, pageIndex, width, height]);

  return { uri, failed };
}
