import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { OpenedPdf, RenderedPage } from './PdfPages.types';

declare class PdfPagesModule extends NativeModule<{}> {
  open(uri: string): Promise<OpenedPdf>;
  renderPage(
    uri: string,
    pageIndex: number,
    width: number,
    height: number,
    quality: number,
    autoRotate: boolean,
  ): Promise<RenderedPage>;
  clearCache(): Promise<void>;
}

/**
 * `null` when the native code is not in the running app — that is the case in
 * Expo Go, which only contains Expo's own modules. The app then falls back to
 * Android's system print dialog.
 */
export default requireOptionalNativeModule<PdfPagesModule>('PdfPages');
