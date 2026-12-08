/** The "Add by address" form: checks that a printer answers at a typed address. */
import { useCallback, useState } from 'react';

import { probe, type FoundPrinter } from '../printer/discovery';

export interface AddPrinterByAddress {
  address: string;
  setAddress: (text: string) => void;
  busy: boolean;
  /** True when the last address tried did not answer like a printer. */
  failed: boolean;
  canSubmit: boolean;
  submit: () => Promise<void>;
}

export function useAddPrinterByAddress(onFound: (found: FoundPrinter) => void): AddPrinterByAddress {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const canSubmit = address.trim() !== '';

  const submit = useCallback(async () => {
    if (!canSubmit) return;
    setBusy(true);
    setFailed(false);
    try {
      onFound(await probe(address));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [address, canSubmit, onFound]);

  return { address, setAddress, busy, failed, canSubmit, submit };
}
