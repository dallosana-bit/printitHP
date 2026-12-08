/**
 * Minimal IPP (Internet Printing Protocol, RFC 8010/8011) message codec.
 *
 * An IPP message is a small binary header followed by groups of attributes and,
 * for print operations, the document bytes. It is carried in the body of a
 * plain HTTP POST with `Content-Type: application/ipp`.
 *
 * This file has no React Native dependencies so it can be tested with Node.
 */

export const Operation = {
  PrintJob: 0x0002,
  ValidateJob: 0x0004,
  CancelJob: 0x0008,
  GetJobAttributes: 0x0009,
  GetJobs: 0x000a,
  GetPrinterAttributes: 0x000b,
  IdentifyPrinter: 0x003c,
} as const;

export const GroupTag = {
  Operation: 0x01,
  Job: 0x02,
  End: 0x03,
  Printer: 0x04,
  Unsupported: 0x05,
} as const;

export const ValueTag = {
  Unsupported: 0x10,
  Unknown: 0x12,
  NoValue: 0x13,
  Integer: 0x21,
  Boolean: 0x22,
  Enum: 0x23,
  OctetString: 0x30,
  DateTime: 0x31,
  Resolution: 0x32,
  RangeOfInteger: 0x33,
  BegCollection: 0x34,
  TextWithLanguage: 0x35,
  NameWithLanguage: 0x36,
  EndCollection: 0x37,
  Text: 0x41,
  Name: 0x42,
  Keyword: 0x44,
  Uri: 0x45,
  UriScheme: 0x46,
  Charset: 0x47,
  NaturalLanguage: 0x48,
  MimeMediaType: 0x49,
  MemberAttrName: 0x4a,
} as const;

export type IppResolution = { x: number; y: number; units: 'dpi' | 'dpcm' };
export type IppRange = { lower: number; upper: number };
export interface IppCollection {
  [member: string]: IppValue[];
}
export type IppValue =
  | string
  | number
  | boolean
  | null
  | IppResolution
  | IppRange
  | IppCollection
  | Uint8Array;

export type IppAttributes = Record<string, IppValue[]>;

export interface IppAttributeInput {
  tag: number;
  name: string;
  value: string | number | boolean | (string | number | boolean)[];
}

export interface IppRequest {
  operation: number;
  requestId: number;
  operationAttributes: IppAttributeInput[];
  jobAttributes?: IppAttributeInput[];
  /** Document bytes appended after the attributes (Print-Job only). */
  data?: Uint8Array;
}

export interface IppResponse {
  version: string;
  statusCode: number;
  requestId: number;
  /** Attribute groups in the order received, e.g. operation, printer, job, job… */
  groups: { tag: number; attributes: IppAttributes }[];
}

// ---------------------------------------------------------------------------
// UTF-8 helpers (kept local: TextEncoder/TextDecoder are not guaranteed in
// every React Native JS engine build).
// ---------------------------------------------------------------------------

export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    let code: number;
    if (b0 < 0x80) {
      code = b0;
    } else if (b0 >= 0xc0 && b0 < 0xe0 && i < bytes.length) {
      code = ((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f);
    } else if (b0 >= 0xe0 && b0 < 0xf0 && i + 1 < bytes.length) {
      code = ((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else if (b0 >= 0xf0 && i + 2 < bytes.length) {
      code =
        ((b0 & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
    } else {
      code = 0xfffd;
    }
    if (code >= 0x10000) {
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

class ByteWriter {
  private chunks: Uint8Array[] = [];
  private length = 0;

  u8(value: number) {
    this.bytes(Uint8Array.of(value & 0xff));
  }
  u16(value: number) {
    this.bytes(Uint8Array.of((value >> 8) & 0xff, value & 0xff));
  }
  i32(value: number) {
    this.bytes(
      Uint8Array.of((value >> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff),
    );
  }
  bytes(value: Uint8Array) {
    this.chunks.push(value);
    this.length += value.length;
  }
  finish(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

function writeValue(w: ByteWriter, tag: number, name: string, value: string | number | boolean) {
  const nameBytes = utf8Encode(name);
  w.u8(tag);
  w.u16(nameBytes.length);
  w.bytes(nameBytes);
  if (tag === ValueTag.Integer || tag === ValueTag.Enum) {
    w.u16(4);
    w.i32(Number(value));
  } else if (tag === ValueTag.Boolean) {
    w.u16(1);
    w.u8(value ? 1 : 0);
  } else {
    const valueBytes = utf8Encode(String(value));
    w.u16(valueBytes.length);
    w.bytes(valueBytes);
  }
}

function writeGroup(w: ByteWriter, groupTag: number, attributes: IppAttributeInput[]) {
  if (attributes.length === 0) return;
  w.u8(groupTag);
  for (const attribute of attributes) {
    const values = Array.isArray(attribute.value) ? attribute.value : [attribute.value];
    values.forEach((value, index) => {
      // Additional values of a multi-valued attribute carry an empty name.
      writeValue(w, attribute.tag, index === 0 ? attribute.name : '', value);
    });
  }
}

export function encodeRequest(request: IppRequest): Uint8Array {
  const w = new ByteWriter();
  w.u8(2); // IPP version 2.0
  w.u8(0);
  w.u16(request.operation);
  w.i32(request.requestId);
  writeGroup(w, GroupTag.Operation, request.operationAttributes);
  writeGroup(w, GroupTag.Job, request.jobAttributes ?? []);
  w.u8(GroupTag.End);
  if (request.data) w.bytes(request.data);
  return w.finish();
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

function readI32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) |
    0
  );
}

function decodeValue(tag: number, raw: Uint8Array): IppValue {
  switch (tag) {
    case ValueTag.Integer:
    case ValueTag.Enum:
      return raw.length >= 4 ? readI32(raw, 0) : 0;
    case ValueTag.Boolean:
      return raw[0] === 1;
    case ValueTag.Resolution:
      return raw.length >= 9
        ? { x: readI32(raw, 0), y: readI32(raw, 4), units: raw[8] === 4 ? 'dpcm' : 'dpi' }
        : null;
    case ValueTag.RangeOfInteger:
      return raw.length >= 8 ? { lower: readI32(raw, 0), upper: readI32(raw, 4) } : null;
    case ValueTag.TextWithLanguage:
    case ValueTag.NameWithLanguage: {
      // [u16 language length][language][u16 text length][text] — keep the text.
      if (raw.length < 4) return '';
      const languageLength = (raw[0] << 8) | raw[1];
      const textStart = 2 + languageLength + 2;
      return utf8Decode(raw.subarray(textStart));
    }
    case ValueTag.OctetString:
      // Printers put readable key=value text in octet strings (trays, supplies).
      return utf8Decode(raw);
    case ValueTag.DateTime:
      return raw.slice();
    case ValueTag.Unsupported:
    case ValueTag.Unknown:
    case ValueTag.NoValue:
      return null;
    default:
      return utf8Decode(raw);
  }
}

export function decodeResponse(bytes: Uint8Array): IppResponse {
  if (bytes.length < 9) throw new Error('The printer sent an incomplete response.');

  const response: IppResponse = {
    version: `${bytes[0]}.${bytes[1]}`,
    statusCode: (bytes[2] << 8) | bytes[3],
    requestId: readI32(bytes, 4),
    groups: [],
  };

  let offset = 8;
  let attributes: IppAttributes | null = null;
  let currentValues: IppValue[] | null = null;
  // Collections nest; each stack entry is the collection being filled and the
  // member name that the next value belongs to.
  const collections: { target: IppCollection; member: string | null }[] = [];

  while (offset < bytes.length) {
    const tag = bytes[offset++];

    if (tag === GroupTag.End) break;
    if (tag < 0x10) {
      attributes = {};
      currentValues = null;
      collections.length = 0;
      response.groups.push({ tag, attributes });
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const nameLength = (bytes[offset] << 8) | bytes[offset + 1];
    offset += 2;
    const name = utf8Decode(bytes.subarray(offset, offset + nameLength));
    offset += nameLength;
    if (offset + 2 > bytes.length) break;
    const valueLength = (bytes[offset] << 8) | bytes[offset + 1];
    offset += 2;
    const raw = bytes.subarray(offset, offset + valueLength);
    offset += valueLength;

    if (!attributes) continue; // malformed: value before any group tag

    const inCollection = collections.length > 0 ? collections[collections.length - 1] : null;

    if (tag === ValueTag.MemberAttrName) {
      if (inCollection) inCollection.member = utf8Decode(raw);
      continue;
    }

    if (tag === ValueTag.EndCollection) {
      collections.pop();
      continue;
    }

    let value: IppValue;
    let opened: IppCollection | null = null;
    if (tag === ValueTag.BegCollection) {
      opened = {};
      value = opened;
    } else {
      value = decodeValue(tag, raw);
    }

    if (inCollection) {
      const member = inCollection.member ?? '';
      (inCollection.target[member] ??= []).push(value);
    } else if (nameLength > 0) {
      currentValues = [value];
      attributes[name] = currentValues;
    } else if (currentValues) {
      currentValues.push(value);
    }

    if (opened) collections.push({ target: opened, member: null });
  }

  return response;
}

// ---------------------------------------------------------------------------
// Convenience accessors
// ---------------------------------------------------------------------------

export function groupAttributes(response: IppResponse, tag: number): IppAttributes {
  return response.groups.find((group) => group.tag === tag)?.attributes ?? {};
}

export function strings(attributes: IppAttributes, name: string): string[] {
  return (attributes[name] ?? []).filter((v): v is string => typeof v === 'string');
}

export function firstString(attributes: IppAttributes, name: string): string | undefined {
  return strings(attributes, name)[0];
}

export function firstNumber(attributes: IppAttributes, name: string): number | undefined {
  return (attributes[name] ?? []).find((v): v is number => typeof v === 'number');
}

export function firstBoolean(attributes: IppAttributes, name: string): boolean | undefined {
  return (attributes[name] ?? []).find((v): v is boolean => typeof v === 'boolean');
}

/** IPP status codes below 0x0100 mean success (possibly with warnings). */
export function isSuccess(statusCode: number): boolean {
  return statusCode < 0x0100;
}

const STATUS_NAMES: Record<number, string> = {
  0x0000: 'successful-ok',
  0x0001: 'successful-ok-ignored-or-substituted-attributes',
  0x0002: 'successful-ok-conflicting-attributes',
  0x0400: 'client-error-bad-request',
  0x0401: 'client-error-forbidden',
  0x0402: 'client-error-not-authenticated',
  0x0403: 'client-error-not-authorized',
  0x0404: 'client-error-not-possible',
  0x0405: 'client-error-timeout',
  0x0406: 'client-error-not-found',
  0x0407: 'client-error-gone',
  0x0408: 'client-error-request-entity-too-large',
  0x0409: 'client-error-request-value-too-long',
  0x040a: 'client-error-document-format-not-supported',
  0x040b: 'client-error-attributes-or-values-not-supported',
  0x040c: 'client-error-uri-scheme-not-supported',
  0x040d: 'client-error-charset-not-supported',
  0x040e: 'client-error-conflicting-attributes',
  0x040f: 'client-error-compression-not-supported',
  0x0410: 'client-error-compression-error',
  0x0411: 'client-error-document-format-error',
  0x0412: 'client-error-document-access-error',
  0x0500: 'server-error-internal-error',
  0x0501: 'server-error-operation-not-supported',
  0x0502: 'server-error-service-unavailable',
  0x0503: 'server-error-version-not-supported',
  0x0504: 'server-error-device-error',
  0x0505: 'server-error-temporary-error',
  0x0506: 'server-error-not-accepting-jobs',
  0x0507: 'server-error-busy',
  0x0508: 'server-error-job-canceled',
};

export function statusName(statusCode: number): string {
  return STATUS_NAMES[statusCode] ?? `0x${statusCode.toString(16).padStart(4, '0')}`;
}
