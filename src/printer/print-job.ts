/**
 * Prints a PDF on a printer that only understands images.
 *
 * The printer in this project accepts one JPEG per job and no multi-document
 * jobs, so a document is sent as a sequence of single-page jobs: render the
 * page, upload it, wait for the sheet to come out, repeat.
 */
import { File } from 'expo-file-system';

import PdfPages from '../../modules/pdf-pages';
import {
  PrinterError,
  cancelJob,
  describeReason,
  getJob,
  getPrinterInfo,
  isJobFinished,
  printDocument,
  type ColorMode,
  type Printer,
  type Quality,
} from './client';
import { pixelSize, type Paper } from './paper';

export type PrintPhase = 'preparing' | 'sending' | 'printing' | 'done' | 'canceled' | 'failed';

export interface PrintProgress {
  phase: PrintPhase;
  /** 1-based position of the sheet being handled, counting copies. */
  sheet: number;
  totalSheets: number;
  /** 1-based page number within the document. */
  page: number;
  /** Something the user should act on while waiting, e.g. "Out of paper". */
  notice?: string;
  /** Why the run failed, when phase is "failed". */
  error?: string;
}

export interface PrintRequest {
  printer: Printer;
  /** file:// URI returned by PdfPages.open(). */
  pdfUri: string;
  documentName: string;
  /** Zero-based page indexes in print order. */
  pages: number[];
  copies: number;
  colorMode: ColorMode;
  quality: Quality;
  paper: Paper;
  onProgress: (progress: PrintProgress) => void;
}

export interface PrintRun {
  /** Resolves with the final progress (done, canceled or failed); never rejects. */
  finished: Promise<PrintProgress>;
  cancel: () => void;
}

const POLL_MS = 1500;
const MAX_POLL_FAILURES = 12;
const JPEG_QUALITY: Record<Quality, number> = { draft: 80, normal: 90, high: 95 };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const canPrintDirectly = PdfPages !== null;

export function startPrint(request: PrintRequest): PrintRun {
  let cancelRequested = false;

  const { printer, pages, paper } = request;
  const copies = Math.max(1, Math.round(request.copies));
  const totalSheets = pages.length * copies;
  const { width, height } = pixelSize(paper);
  const rendered = new Map<number, string>();

  let progress: PrintProgress = { phase: 'preparing', sheet: 1, totalSheets, page: pages[0] + 1 };
  const report = (patch: Partial<PrintProgress>) => {
    progress = { ...progress, notice: undefined, ...patch };
    request.onProgress(progress);
    return progress;
  };

  const renderPage = async (pageIndex: number): Promise<Uint8Array> => {
    if (!PdfPages) throw new Error('Direct printing needs the full app build.');
    let uri = rendered.get(pageIndex);
    if (!uri) {
      const image = await PdfPages.renderPage(
        request.pdfUri,
        pageIndex,
        width,
        height,
        JPEG_QUALITY[request.quality],
        true,
      );
      uri = image.uri;
      // Only worth keeping when the same page will be needed for another copy.
      if (copies > 1) rendered.set(pageIndex, uri);
    }
    const file = new File(uri);
    try {
      return await file.bytes();
    } finally {
      if (copies === 1) safeDelete(uri);
    }
  };

  const waitForSheet = async (jobId: number) => {
    let failures = 0;
    for (;;) {
      await sleep(POLL_MS);
      if (cancelRequested) {
        await cancelJob(printer, jobId).catch(() => undefined);
        return 'canceled' as const;
      }
      try {
        const job = await getJob(printer, jobId);
        failures = 0;
        if (job.state === 'completed') return 'completed' as const;
        if (job.state === 'canceled') return 'canceled' as const;
        if (job.state === 'aborted') {
          throw new PrinterError(
            `The printer gave up on this page${job.reasons.length ? ` (${describeReason(job.reasons[0])})` : ''}.`,
          );
        }
        if (isJobFinished(job.state)) return 'completed' as const;

        // While the sheet is not moving, tell the user why (paper, cover, ink).
        const info = await getPrinterInfo(printer).catch(() => null);
        const blocking = info?.stateReasons.find((reason) => !reason.endsWith('-report'));
        const notice = blocking ? describeReason(blocking) : undefined;
        if (notice !== progress.notice) report({ notice });
      } catch (error) {
        if (error instanceof PrinterError && error.statusCode === undefined && ++failures < MAX_POLL_FAILURES) {
          // A dropped Wi-Fi packet; the job is still on the printer.
          report({ notice: 'Waiting for the printer to answer' });
          continue;
        }
        throw error;
      }
    }
  };

  const run = async (): Promise<PrintProgress> => {
    try {
      let sheet = 0;
      for (let copy = 0; copy < copies; copy++) {
        for (const pageIndex of pages) {
          sheet++;
          if (cancelRequested) return report({ phase: 'canceled' });

          report({ phase: 'preparing', sheet, page: pageIndex + 1 });
          const jpeg = await renderPage(pageIndex);
          if (cancelRequested) return report({ phase: 'canceled' });

          report({ phase: 'sending' });
          const jobId = await printDocument(printer, jpeg, {
            jobName: `${request.documentName} (${pageIndex + 1})`,
            copies: 1,
            colorMode: request.colorMode,
            quality: request.quality,
            media: paper.media,
            scaling: 'fit',
          });

          report({ phase: 'printing' });
          const outcome = await waitForSheet(jobId);
          if (outcome === 'canceled') return report({ phase: 'canceled' });
        }
      }
      return report({ phase: 'done', sheet: totalSheets });
    } catch (error) {
      return report({
        phase: 'failed',
        error: error instanceof Error ? error.message : 'Something went wrong while printing.',
      });
    } finally {
      rendered.forEach(safeDelete);
    }
  };

  return {
    finished: run(),
    cancel: () => {
      cancelRequested = true;
    },
  };
}

function safeDelete(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Cache files are cleaned up by the system eventually anyway.
  }
}
