export interface OpenedPdf {
  /** file:// URI of the app's private copy of the document. */
  uri: string;
  name: string;
  pageCount: number;
  /** First page size in PDF points (1/72 inch). */
  width: number;
  height: number;
}

export interface RenderedPage {
  /** file:// URI of the JPEG. */
  uri: string;
  width: number;
  height: number;
  /** JPEG size in bytes. */
  size: number;
}
