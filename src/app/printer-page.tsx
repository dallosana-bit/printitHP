/**
 * Shows the printer's own built-in website (HP calls it the Embedded Web
 * Server): status, ink, network and maintenance settings, served by the
 * printer itself at its IP address.
 */
import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { usePrinter } from '../hooks/usePrinter';
import { usePrinterWebPage, type PrinterWebView } from '../hooks/usePrinterWebPage';
import { webUrl } from '../printer/client';
import { Button } from '../ui/controls';
import { colors, spacing } from '../ui/theme';

export default function PrinterPageScreen() {
  const { printer } = usePrinter();
  const webView = useRef<PrinterWebView>(null);
  const page = usePrinterWebPage(webView);

  if (!printer) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>Choose a printer first.</Text>
      </View>
    );
  }

  if (page.failed) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageTitle}>The printer’s page did not load</Text>
        <Text style={styles.messageText}>
          Check that the printer is on and that this phone is on the same Wi-Fi.
        </Text>
        <Button label="Try again" icon="refresh" onPress={page.retry} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {page.progress < 1 && (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(page.progress * 100)}%` }]} />
        </View>
      )}
      <WebView<object>
        key={page.attempt}
        ref={webView}
        source={{ uri: webUrl(printer) }}
        // Stay on the printer; it is the only site this screen is for.
        originWhitelist={['http://*', 'https://*']}
        setSupportMultipleWindows={false}
        mixedContentMode="compatibility"
        onLoadProgress={({ nativeEvent }) => page.onProgress(nativeEvent.progress)}
        onNavigationStateChange={(state) => page.onCanGoBackChange(state.canGoBack)}
        onError={page.onError}
        style={styles.screen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  progressTrack: { height: 3, backgroundColor: colors.border },
  progressFill: { height: 3, backgroundColor: colors.primary },
  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  messageTitle: { fontSize: 18, fontWeight: '600', color: colors.text, textAlign: 'center' },
  messageText: { fontSize: 15, color: colors.textMuted, textAlign: 'center', lineHeight: 21 },
});
