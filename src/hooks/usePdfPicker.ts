/** Opens Android's file picker and returns the PDF the user chose. */
import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useState } from 'react';

export interface PickedPdf {
  uri: string;
  name: string;
}

export interface PdfPicker {
  picking: boolean;
  /** True when the last file chosen could not be opened. */
  failed: boolean;
  /** Resolves to null when the user backs out or the file cannot be opened. */
  pick: () => Promise<PickedPdf | null>;
}

export function usePdfPicker(): PdfPicker {
  const [picking, setPicking] = useState(false);
  const [failed, setFailed] = useState(false);

  const pick = useCallback(async () => {
    setPicking(true);
    setFailed(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      const asset = result.canceled ? undefined : result.assets[0];
      return asset ? { uri: asset.uri, name: asset.name } : null;
    } catch {
      setFailed(true);
      return null;
    } finally {
      setPicking(false);
    }
  }, []);

  return { picking, failed, pick };
}
