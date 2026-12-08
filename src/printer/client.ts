/**
 * High-level printer operations built on the IPP codec.
 * No React Native imports here, so this file can be exercised with Node.
 */
import {
  GroupTag,
  Operation,
  ValueTag,
  decodeResponse,
  encodeRequest,
  firstBoolean,
  firstNumber,
  firstString,
  groupAttributes,
  isSuccess,
  statusName,
  strings,
  type IppAttributeInput,
  type IppAttributes,
  type IppResponse,
} from './ipp';

export interface Printer {
  /** Hostname or IP address, e.g. "192.168.1.42" or "printer.local". */
  host: string;
  /** IPP port; 631 on practically every network printer. */
  port: number;
  /** Resource path from the printer's `rp` record, normally "ipp/print". */
  path: string;
  /** Friendly name shown in the UI. */
  name: string;
}

export type PrinterState = 'idle' | 'processing' | 'stopped' | 'unknown';

export interface PrinterInfo {
  name: string;
  model: string;
  uuid?: string;
  state: PrinterState;
  /** Raw IPP keywords such as "media-empty-warning"; "none" is filtered out. */
  stateReasons: string[];
  acceptingJobs: boolean;
  queuedJobs: number;
  formats: string[];
  mediaSupported: string[];
  mediaDefault?: string;
  colorModes: string[];
  /** IPP print-quality enums: 3 draft, 4 normal, 5 high. */
  qualities: number[];
  scalings: string[];
  maxCopies: number;
  /** Largest JPEG the printer accepts, in bytes (0 when not reported). */
  maxJpegBytes: number;
  iconUrl?: string;
  /** The printer's own web page (HP Embedded Web Server). */
  webUrl: string;
}

export type ColorMode = 'color' | 'monochrome';
export type Quality = 'draft' | 'normal' | 'high';
export type Scaling = 'fit' | 'fill' | 'none' | 'auto';

export interface PrintOptions {
  jobName: string;
  copies: number;
  colorMode: ColorMode;
  quality: Quality;
  /** IPP media keyword, e.g. "na_letter_8.5x11in" or "iso_a4_210x297mm". */
  media: string;
  scaling: Scaling;
}

export type JobState =
  | 'pending'
  | 'held'
  | 'processing'
  | 'stopped'
  | 'canceled'
  | 'aborted'
  | 'completed'
  | 'unknown';

export interface JobStatus {
  id: number;
  state: JobState;
  reasons: string[];
}

export class PrinterError extends Error {
  readonly statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'PrinterError';
    this.statusCode = statusCode;
  }
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

export type IppTransport = (url: string, body: Uint8Array, timeoutMs: number) => Promise<Uint8Array>;

/**
 * XMLHttpRequest is used on the phone because React Native's XHR reliably
 * supports binary request bodies and `arraybuffer` responses.
 */
const xhrTransport: IppTransport = (url, body, timeoutMs) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.responseType = 'arraybuffer';
    xhr.timeout = timeoutMs;
    xhr.setRequestHeader('Content-Type', 'application/ipp');
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
        resolve(new Uint8Array(xhr.response as ArrayBuffer));
      } else {
        reject(new PrinterError(`The printer answered with HTTP ${xhr.status}.`));
      }
    };
    xhr.onerror = () => reject(new PrinterError('Could not reach the printer.'));
    xhr.ontimeout = () => reject(new PrinterError('The printer took too long to answer.'));
    xhr.send(body);
  });

const missingTransport: IppTransport = async () => {
  throw new PrinterError('No network transport is available; call setTransport() first.');
};

/**
 * Note for anyone swapping this out: HP's built-in web server only recognises
 * the `Content-Length` header with exactly that capitalisation. Android's
 * OkHttp (behind XMLHttpRequest) sends it that way; Node's `fetch` lowercases
 * it and the printer then waits forever for a body it thinks never arrives.
 */
let transport: IppTransport =
  typeof XMLHttpRequest !== 'undefined' ? xhrTransport : missingTransport;

/** Lets tests substitute the network layer. */
export function setTransport(next: IppTransport) {
  transport = next;
}

// ---------------------------------------------------------------------------
// Request plumbing
// ---------------------------------------------------------------------------

let nextRequestId = 1;

/** Brackets are required around IPv6 literals in URLs. */
function urlHost(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

export function httpUrl(printer: Printer): string {
  return `http://${urlHost(printer.host)}:${printer.port}/${printer.path.replace(/^\/+/, '')}`;
}

export function printerUri(printer: Printer): string {
  return `ipp://${urlHost(printer.host)}:${printer.port}/${printer.path.replace(/^\/+/, '')}`;
}

export function webUrl(printer: Printer): string {
  return `http://${urlHost(printer.host)}/`;
}

function baseAttributes(printer: Printer): IppAttributeInput[] {
  // RFC 8011 requires exactly this order for the first three attributes.
  return [
    { tag: ValueTag.Charset, name: 'attributes-charset', value: 'utf-8' },
    { tag: ValueTag.NaturalLanguage, name: 'attributes-natural-language', value: 'en' },
    { tag: ValueTag.Uri, name: 'printer-uri', value: printerUri(printer) },
    { tag: ValueTag.Name, name: 'requesting-user-name', value: 'printitHP' },
  ];
}

async function send(
  printer: Printer,
  operation: number,
  operationAttributes: IppAttributeInput[],
  options: { jobAttributes?: IppAttributeInput[]; data?: Uint8Array; timeoutMs?: number } = {},
): Promise<IppResponse> {
  const body = encodeRequest({
    operation,
    requestId: nextRequestId++,
    operationAttributes: [...baseAttributes(printer), ...operationAttributes],
    jobAttributes: options.jobAttributes,
    data: options.data,
  });
  const raw = await transport(httpUrl(printer), body, options.timeoutMs ?? 10_000);
  const response = decodeResponse(raw);
  if (!isSuccess(response.statusCode)) {
    const detail = firstString(groupAttributes(response, GroupTag.Operation), 'status-message');
    throw new PrinterError(
      `The printer refused the request (${statusName(response.statusCode)}${detail ? `: ${detail}` : ''}).`,
      response.statusCode,
    );
  }
  return response;
}

// ---------------------------------------------------------------------------
// Printer status
// ---------------------------------------------------------------------------

const PRINTER_STATES: Record<number, PrinterState> = { 3: 'idle', 4: 'processing', 5: 'stopped' };

const INFO_ATTRIBUTES = [
  'printer-name',
  'printer-info',
  'printer-dns-sd-name',
  'printer-make-and-model',
  'printer-uuid',
  'printer-state',
  'printer-state-reasons',
  'printer-is-accepting-jobs',
  'queued-job-count',
  'document-format-supported',
  'media-supported',
  'media-default',
  'print-color-mode-supported',
  'print-quality-supported',
  'print-scaling-supported',
  'copies-supported',
  'jpeg-k-octets-supported',
  'printer-icons',
];

export function parsePrinterInfo(printer: Printer, attributes: IppAttributes): PrinterInfo {
  const copies = attributes['copies-supported']?.[0];
  const jpegLimit = attributes['jpeg-k-octets-supported']?.[0];
  const icons = strings(attributes, 'printer-icons');
  return {
    name:
      firstString(attributes, 'printer-dns-sd-name') ||
      firstString(attributes, 'printer-info') ||
      firstString(attributes, 'printer-name') ||
      printer.name,
    model: firstString(attributes, 'printer-make-and-model') ?? 'Printer',
    uuid: firstString(attributes, 'printer-uuid')?.replace(/^urn:uuid:/, ''),
    state: PRINTER_STATES[firstNumber(attributes, 'printer-state') ?? 0] ?? 'unknown',
    stateReasons: strings(attributes, 'printer-state-reasons').filter((reason) => reason !== 'none'),
    acceptingJobs: firstBoolean(attributes, 'printer-is-accepting-jobs') ?? true,
    queuedJobs: firstNumber(attributes, 'queued-job-count') ?? 0,
    formats: strings(attributes, 'document-format-supported'),
    mediaSupported: strings(attributes, 'media-supported'),
    mediaDefault: firstString(attributes, 'media-default'),
    colorModes: strings(attributes, 'print-color-mode-supported'),
    qualities: (attributes['print-quality-supported'] ?? []).filter(
      (v): v is number => typeof v === 'number',
    ),
    scalings: strings(attributes, 'print-scaling-supported'),
    maxCopies:
      copies && typeof copies === 'object' && 'upper' in copies ? (copies.upper as number) : 1,
    maxJpegBytes:
      jpegLimit && typeof jpegLimit === 'object' && 'upper' in jpegLimit
        ? (jpegLimit.upper as number) * 1024
        : 0,
    // Icons are listed smallest first; the middle one suits a list row.
    iconUrl: icons[Math.min(1, icons.length - 1)],
    webUrl: webUrl(printer),
  };
}

export async function getPrinterInfo(printer: Printer, timeoutMs = 6_000): Promise<PrinterInfo> {
  const response = await send(
    printer,
    Operation.GetPrinterAttributes,
    [{ tag: ValueTag.Keyword, name: 'requested-attributes', value: INFO_ATTRIBUTES }],
    { timeoutMs },
  );
  return parsePrinterInfo(printer, groupAttributes(response, GroupTag.Printer));
}

/** Makes the printer blink its lights so you can tell which one it is. */
export async function identifyPrinter(printer: Printer): Promise<void> {
  await send(printer, Operation.IdentifyPrinter, []);
}

// ---------------------------------------------------------------------------
// Printing
// ---------------------------------------------------------------------------

const QUALITY_ENUM: Record<Quality, number> = { draft: 3, normal: 4, high: 5 };

function jobAttributes(options: PrintOptions): IppAttributeInput[] {
  return [
    { tag: ValueTag.Integer, name: 'copies', value: Math.max(1, Math.round(options.copies)) },
    { tag: ValueTag.Keyword, name: 'media', value: options.media },
    { tag: ValueTag.Keyword, name: 'print-color-mode', value: options.colorMode },
    { tag: ValueTag.Enum, name: 'print-quality', value: QUALITY_ENUM[options.quality] },
    { tag: ValueTag.Keyword, name: 'print-scaling', value: options.scaling },
  ];
}

function documentAttributes(options: PrintOptions, format: string): IppAttributeInput[] {
  return [
    { tag: ValueTag.Name, name: 'job-name', value: options.jobName.slice(0, 200) },
    { tag: ValueTag.MimeMediaType, name: 'document-format', value: format },
  ];
}

/** Asks the printer whether it would accept this job, without printing it. */
export async function validateJob(
  printer: Printer,
  options: PrintOptions,
  format = 'image/jpeg',
): Promise<void> {
  await send(printer, Operation.ValidateJob, documentAttributes(options, format), {
    jobAttributes: jobAttributes(options),
  });
}

/**
 * Sends one document (one JPEG = one sheet side) and returns the job id.
 * The timeout is generous because the upload itself can take a while on Wi-Fi.
 */
export async function printDocument(
  printer: Printer,
  data: Uint8Array,
  options: PrintOptions,
  format = 'image/jpeg',
): Promise<number> {
  const response = await send(printer, Operation.PrintJob, documentAttributes(options, format), {
    jobAttributes: jobAttributes(options),
    data,
    timeoutMs: 120_000,
  });
  const jobId = firstNumber(groupAttributes(response, GroupTag.Job), 'job-id');
  if (jobId === undefined) throw new PrinterError('The printer accepted the page but gave no job id.');
  return jobId;
}

const JOB_STATES: Record<number, JobState> = {
  3: 'pending',
  4: 'held',
  5: 'processing',
  6: 'stopped',
  7: 'canceled',
  8: 'aborted',
  9: 'completed',
};

function parseJob(attributes: IppAttributes): JobStatus {
  return {
    id: firstNumber(attributes, 'job-id') ?? 0,
    state: JOB_STATES[firstNumber(attributes, 'job-state') ?? 0] ?? 'unknown',
    reasons: strings(attributes, 'job-state-reasons').filter((reason) => reason !== 'none'),
  };
}

export async function getJob(printer: Printer, jobId: number): Promise<JobStatus> {
  const response = await send(printer, Operation.GetJobAttributes, [
    { tag: ValueTag.Integer, name: 'job-id', value: jobId },
    {
      tag: ValueTag.Keyword,
      name: 'requested-attributes',
      value: ['job-id', 'job-state', 'job-state-reasons'],
    },
  ]);
  return { ...parseJob(groupAttributes(response, GroupTag.Job)), id: jobId };
}

/** Jobs that are still waiting or printing. */
export async function getActiveJobs(printer: Printer): Promise<JobStatus[]> {
  const response = await send(printer, Operation.GetJobs, [
    { tag: ValueTag.Keyword, name: 'which-jobs', value: 'not-completed' },
    {
      tag: ValueTag.Keyword,
      name: 'requested-attributes',
      value: ['job-id', 'job-state', 'job-state-reasons'],
    },
  ]);
  return response.groups
    .filter((group) => group.tag === GroupTag.Job)
    .map((group) => parseJob(group.attributes));
}

export async function cancelJob(printer: Printer, jobId: number): Promise<void> {
  await send(printer, Operation.CancelJob, [
    { tag: ValueTag.Integer, name: 'job-id', value: jobId },
  ]);
}

export function isJobFinished(state: JobState): boolean {
  return state === 'completed' || state === 'canceled' || state === 'aborted';
}

// ---------------------------------------------------------------------------
// Human-readable status
// ---------------------------------------------------------------------------

const REASON_TEXT: [prefix: string, text: string][] = [
  ['media-empty', 'Out of paper'],
  ['media-needed', 'Load paper'],
  ['media-jam', 'Paper jam'],
  ['media-low', 'Paper is low'],
  ['door-open', 'A door is open'],
  ['cover-open', 'A cover is open'],
  ['marker-supply-empty', 'Out of ink'],
  ['marker-supply-low', 'Ink is low'],
  ['marker-supply-missing', 'Ink cartridge missing'],
  ['input-tray-missing', 'Paper tray missing'],
  ['output-area-full', 'Output tray is full'],
  ['offline', 'Printer is offline'],
  ['paused', 'Printer is paused'],
  ['shutdown', 'Printer is shutting down'],
  ['spool-area-full', 'Printer memory is full'],
  ['connecting-to-device', 'Connecting'],
  ['cups-waiting-for-job-completed', 'Finishing the previous page'],
  ['job-printing', 'Printing'],
  ['job-completed-successfully', 'Done'],
  ['job-canceled-by-user', 'Canceled'],
  ['job-canceled-at-device', 'Canceled on the printer'],
];

/** Turns "media-empty-warning" into "Out of paper"; unknown keywords are tidied. */
export function describeReason(reason: string): string {
  const match = REASON_TEXT.find(([prefix]) => reason.startsWith(prefix));
  if (match) return match[1];
  const tidy = reason.replace(/-(report|warning|error)$/, '').replace(/-/g, ' ');
  return tidy.charAt(0).toUpperCase() + tidy.slice(1);
}

/** Severity is encoded in the keyword suffix; no suffix means error. */
export function reasonSeverity(reason: string): 'info' | 'warning' | 'error' {
  if (reason.endsWith('-report')) return 'info';
  if (reason.endsWith('-warning')) return 'warning';
  return 'error';
}
