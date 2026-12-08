/**
 * Finds printers on the phone's Wi-Fi by asking every address in the local
 * /24 subnet "are you an IPP printer?". It is plain HTTP, so it needs no
 * native code and behaves the same in Expo Go and in a real build.
 */
import * as Network from 'expo-network';

import { getPrinterInfo, type Printer, type PrinterInfo } from './client';

export interface SavedPrinter extends Printer {
  /** Stable id from the printer itself; lets us find it again if its IP changes. */
  uuid?: string;
  model?: string;
}

export interface FoundPrinter {
  printer: SavedPrinter;
  info: PrinterInfo;
}

export const DEFAULT_PORT = 631;
export const DEFAULT_PATH = 'ipp/print';

/** "192.168.1" for a phone at 192.168.1.57, or null when not on a local network. */
export async function localSubnet(): Promise<string | null> {
  try {
    const ip = await Network.getIpAddressAsync();
    const parts = ip.split('.');
    if (parts.length !== 4 || ip === '0.0.0.0' || parts[0] === '127') return null;
    return parts.slice(0, 3).join('.');
  } catch {
    return null;
  }
}

export function toSavedPrinter(host: string, info: PrinterInfo): SavedPrinter {
  return {
    host,
    port: DEFAULT_PORT,
    path: DEFAULT_PATH,
    name: info.name,
    uuid: info.uuid,
    model: info.model,
  };
}

/**
 * Checks a single address typed in by hand. Accepts "192.168.1.20",
 * "printer.local", a pasted "http://192.168.1.20/…" link, or "host:port".
 */
export async function probe(input: string, timeoutMs = 4000): Promise<FoundPrinter> {
  const authority = input
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '');
  const match = /^(.*?)(?::(\d{1,5}))?$/.exec(authority);
  const host = match?.[1] || authority;
  const port = match?.[2] ? Number(match[2]) : DEFAULT_PORT;
  const candidate: Printer = { host, port, path: DEFAULT_PATH, name: host };
  const info = await getPrinterInfo(candidate, timeoutMs);
  return { printer: { ...toSavedPrinter(host, info), port }, info };
}

export interface ScanHandle {
  /** Resolves when every address has been tried or the scan was cancelled. */
  done: Promise<void>;
  cancel: () => void;
}

export function scanSubnet(
  subnet: string,
  callbacks: {
    onFound: (found: FoundPrinter) => void;
    onProgress?: (checked: number, total: number) => void;
  },
  options: { concurrency?: number; timeoutMs?: number } = {},
): ScanHandle {
  const concurrency = options.concurrency ?? 24;
  const timeoutMs = options.timeoutMs ?? 1800;
  const hosts = Array.from({ length: 254 }, (_, index) => `${subnet}.${index + 1}`);
  let cancelled = false;
  let next = 0;
  let checked = 0;

  const worker = async () => {
    while (!cancelled && next < hosts.length) {
      const host = hosts[next++];
      try {
        const found = await probe(host, timeoutMs);
        if (!cancelled) callbacks.onFound(found);
      } catch {
        // Nothing there, or not a printer.
      }
      checked++;
      if (!cancelled) callbacks.onProgress?.(checked, hosts.length);
    }
  };

  const done = Promise.all(Array.from({ length: concurrency }, worker)).then(() => undefined);
  return { done, cancel: () => (cancelled = true) };
}

/** Looks for a known printer (by its uuid) at a new address. */
export async function relocate(uuid: string): Promise<FoundPrinter | null> {
  const subnet = await localSubnet();
  if (!subnet) return null;
  let match: FoundPrinter | null = null;
  const scan = scanSubnet(subnet, {
    onFound: (found) => {
      if (found.info.uuid === uuid) {
        match = found;
        scan.cancel();
      }
    },
  });
  await scan.done;
  return match;
}
