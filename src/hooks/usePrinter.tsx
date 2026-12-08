/**
 * Remembers which printer you chose and keeps an eye on whether it is reachable.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { getPrinterInfo, type PrinterInfo } from '../printer/client';
import { relocate, type SavedPrinter } from '../printer/discovery';

const STORAGE_KEY = 'printer.v1';
const REFRESH_MS = 5000;

export type Reachability = 'checking' | 'online' | 'offline' | 'searching';

interface PrinterContextValue {
  /** False until the saved printer has been read from storage. */
  loaded: boolean;
  printer: SavedPrinter | null;
  info: PrinterInfo | null;
  reachability: Reachability;
  selectPrinter: (printer: SavedPrinter, info?: PrinterInfo) => void;
  forgetPrinter: () => void;
  refresh: () => Promise<void>;
  /** Scans the network for the saved printer at a new address. */
  findAgain: () => Promise<boolean>;
}

const PrinterContext = createContext<PrinterContextValue | null>(null);

/** Holds the state itself. Runs once, inside PrinterProvider. */
function usePrinterState(): PrinterContextValue {
  const [loaded, setLoaded] = useState(false);
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [info, setInfo] = useState<PrinterInfo | null>(null);
  const [reachability, setReachability] = useState<Reachability>('checking');

  // Refs let the polling loop see current values without restarting.
  const printerRef = useRef<SavedPrinter | null>(null);
  const autoSearched = useRef(false);
  const searching = useRef(false);

  const store = useCallback((next: SavedPrinter | null) => {
    printerRef.current = next;
    setPrinter(next);
    if (next) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
    else AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
  }, []);

  const findAgain = useCallback(async () => {
    const current = printerRef.current;
    if (!current?.uuid || searching.current) return false;
    searching.current = true;
    setReachability('searching');
    try {
      const found = await relocate(current.uuid);
      // The user may have picked another printer while the scan ran.
      if (printerRef.current?.uuid !== current.uuid) return false;
      if (found) {
        store(found.printer);
        setInfo(found.info);
        setReachability('online');
        return true;
      }
      setReachability('offline');
      return false;
    } finally {
      searching.current = false;
    }
  }, [store]);

  const refresh = useCallback(async () => {
    const current = printerRef.current;
    if (!current || searching.current) return;
    try {
      const next = await getPrinterInfo(current);
      if (printerRef.current !== current) return;
      setInfo(next);
      setReachability('online');
    } catch {
      if (printerRef.current !== current || searching.current) return;
      setReachability('offline');
      // Routers hand out new addresses now and then; look once per app start.
      if (!autoSearched.current && current.uuid) {
        autoSearched.current = true;
        findAgain().catch(() => undefined);
      }
    }
  }, [findAgain]);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const saved = JSON.parse(raw) as SavedPrinter;
          printerRef.current = saved;
          setPrinter(saved);
        }
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  // Poll while the app is on screen.
  useEffect(() => {
    if (!loaded || !printer) return;
    refresh();
    let timer: ReturnType<typeof setInterval> | null = setInterval(refresh, REFRESH_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !timer) {
        refresh();
        timer = setInterval(refresh, REFRESH_MS);
      } else if (state !== 'active' && timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      if (timer) clearInterval(timer);
      subscription.remove();
    };
  }, [loaded, printer, refresh]);

  const selectPrinter = useCallback(
    (next: SavedPrinter, nextInfo?: PrinterInfo) => {
      autoSearched.current = false;
      store(next);
      setInfo(nextInfo ?? null);
      setReachability(nextInfo ? 'online' : 'checking');
    },
    [store],
  );

  const forgetPrinter = useCallback(() => {
    store(null);
    setInfo(null);
    setReachability('checking');
  }, [store]);

  return useMemo(
    () => ({ loaded, printer, info, reachability, selectPrinter, forgetPrinter, refresh, findAgain }),
    [loaded, printer, info, reachability, selectPrinter, forgetPrinter, refresh, findAgain],
  );
}

/** Wraps the app so every screen shares the same printer state. */
export function PrinterProvider({ children }: { children: ReactNode }) {
  const value = usePrinterState();
  return <PrinterContext.Provider value={value}>{children}</PrinterContext.Provider>;
}

/** The chosen printer and its live status, from any screen. */
export function usePrinter(): PrinterContextValue {
  const value = useContext(PrinterContext);
  if (!value) throw new Error('usePrinter must be used inside PrinterProvider');
  return value;
}
