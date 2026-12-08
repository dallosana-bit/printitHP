/** Runs one print at a time and reports how far it has got. */
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  startPrint,
  type PrintProgress,
  type PrintRequest,
  type PrintRun,
} from '../printer/printJob';

export interface PrintRunState {
  /** Null when nothing has been printed yet or the last result was dismissed. */
  progress: PrintProgress | null;
  /** True while pages are being prepared, sent or printed. */
  printing: boolean;
  start: (request: Omit<PrintRequest, 'onProgress'>) => void;
  /** Asks the printer to stop; the result then arrives through `progress`. */
  cancel: () => void;
  /** Clears a finished result so the print button shows again. */
  dismiss: () => void;
  /** Cancels and clears in one go, for leaving the screen mid-print. */
  stop: () => void;
}

export function usePrintRun(): PrintRunState {
  const run = useRef<PrintRun | null>(null);
  const [progress, setProgress] = useState<PrintProgress | null>(null);

  // Leaving the screen stops whatever is still running.
  useEffect(
    () => () => {
      run.current?.cancel();
    },
    [],
  );

  const start = useCallback((request: Omit<PrintRequest, 'onProgress'>) => {
    const next: PrintRun = startPrint({
      ...request,
      // Only the newest run may update the screen.
      onProgress: (value) => {
        if (run.current === next) setProgress(value);
      },
    });
    run.current = next;
  }, []);

  const cancel = useCallback(() => run.current?.cancel(), []);
  const dismiss = useCallback(() => setProgress(null), []);
  const stop = useCallback(() => {
    run.current?.cancel();
    run.current = null;
    setProgress(null);
  }, []);

  const printing =
    progress !== null &&
    (progress.phase === 'preparing' || progress.phase === 'sending' || progress.phase === 'printing');

  return { progress, printing, start, cancel, dismiss, stop };
}
