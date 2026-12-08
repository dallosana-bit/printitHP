/** Hands a PDF to Android's own print screen, as a fallback to printing directly. */
import * as Print from 'expo-print';
import { useCallback, useState } from 'react';

export interface SystemPrint {
  busy: boolean;
  /** Resolves to false when Android could not open the file. */
  print: (uri: string) => Promise<boolean>;
}

export function useSystemPrint(): SystemPrint {
  const [busy, setBusy] = useState(false);

  const print = useCallback(async (uri: string) => {
    setBusy(true);
    try {
      await Print.printAsync({ uri });
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, print };
}
