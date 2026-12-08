/** Loading state and back-button handling for the printer's built-in website. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type RefObject } from 'react';
import { BackHandler } from 'react-native';
import type { WebView } from 'react-native-webview';

// The package's default type parameter collapses its props to `never` under
// current TypeScript; naming an empty extension restores them.
export type PrinterWebView = WebView<object>;

export interface PrinterWebPage {
  /** How much of the page has loaded, from 0 to 1. */
  progress: number;
  failed: boolean;
  /** Changes on every retry; use it as the WebView's `key` to reload from scratch. */
  attempt: number;
  retry: () => void;
  onProgress: (value: number) => void;
  onCanGoBackChange: (value: boolean) => void;
  onError: () => void;
}

/** `webView` is the ref attached to the WebView, so the back button can step back inside it. */
export function usePrinterWebPage(webView: RefObject<PrinterWebView | null>): PrinterWebPage {
  const canGoBack = useRef(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Android's back button steps back inside the printer's site first.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (canGoBack.current) {
          webView.current?.goBack();
          return true;
        }
        return false;
      });
      return () => subscription.remove();
    }, [webView]),
  );

  const retry = useCallback(() => {
    setFailed(false);
    setProgress(0);
    setAttempt((value) => value + 1);
  }, []);

  const onCanGoBackChange = useCallback((value: boolean) => {
    canGoBack.current = value;
  }, []);

  const onError = useCallback(() => setFailed(true), []);

  return { progress, failed, attempt, retry, onProgress: setProgress, onCanGoBackChange, onError };
}
