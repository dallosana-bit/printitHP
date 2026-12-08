/** Searches the Wi-Fi for printers while the screen using it is open. */
import { useCallback, useEffect, useRef, useState } from 'react';

import { localSubnet, scanSubnet, type FoundPrinter, type ScanHandle } from '../printer/discovery';

export type ScanState = 'scanning' | 'finished' | 'no-network';

export interface PrinterScan {
  /** Printers that have answered so far, in the order they answered. */
  found: FoundPrinter[];
  state: ScanState;
  /** How much of the network has been checked, from 0 to 1. */
  progress: number;
  searchAgain: () => void;
  /** Ends the search early, for example once a printer has been chosen. */
  stop: () => void;
}

export function usePrinterScan(): PrinterScan {
  const [found, setFound] = useState<FoundPrinter[]>([]);
  const [state, setState] = useState<ScanState>('scanning');
  const [progress, setProgress] = useState(0);
  // Bumping this number starts a fresh scan (see the effect below).
  const [round, setRound] = useState(0);
  const scan = useRef<ScanHandle | null>(null);

  useEffect(() => {
    let cancelled = false;
    let handle: ScanHandle | null = null;

    localSubnet().then((subnet) => {
      if (cancelled) return;
      if (!subnet) {
        setState('no-network');
        return;
      }
      handle = scanSubnet(subnet, {
        onFound: (printer) =>
          setFound((list) =>
            list.some((item) => item.printer.host === printer.printer.host)
              ? list
              : [...list, printer],
          ),
        onProgress: (checked, total) => setProgress(checked / total),
      });
      scan.current = handle;
      handle.done.then(() => {
        if (!cancelled) setState('finished');
      });
    });

    return () => {
      cancelled = true;
      handle?.cancel();
    };
  }, [round]);

  const searchAgain = useCallback(() => {
    setFound([]);
    setProgress(0);
    setState('scanning');
    setRound((value) => value + 1);
  }, []);

  const stop = useCallback(() => scan.current?.cancel(), []);

  return { found, state, progress, searchAgain, stop };
}
