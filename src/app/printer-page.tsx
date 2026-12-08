/**
 * Shows the printer's own built-in website (HP calls it the Embedded Web
 * Server): status, ink, network and maintenance settings, served by the
 * printer itself at its IP address.
 */
import { useCallback, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { WebView } from 'react-native-webview';

import { webUrl } from '../printer/client';
import { usePrinter } from '../state/printers';
import { Button } from '../ui/controls';
import { colors, spacing } from '../ui/theme';

// The package's default type parameter collapses its props to `never` under
// current TypeScript; naming an empty extension restores them.
type PrinterWebView = WebView<object>;

export default function PrinterPageScreen() {
  const { printer } = usePrinter();
  const webView = useRef<PrinterWebView>(null);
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
    }, []),
  );

  if (!printer) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>Choose a printer first.</Text>
      </View>
    );
  }

  if (failed) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageTitle}>The printer’s page did not load</Text>
        <Text style={styles.messageText}>
          Check that the printer is on and that this phone is on the same Wi-Fi.
        </Text>
        <Button
          label="Try again"
          icon="refresh"
          onPress={() => {
            setFailed(false);
            setProgress(0);
            setAttempt((value) => value + 1);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {progress < 1 && (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}
      <WebView<object>
        key={attempt}
        ref={webView}
        source={{ uri: webUrl(printer) }}
        // Stay on the printer; it is the only site this screen is for.
        originWhitelist={['http://*', 'https://*']}
        setSupportMultipleWindows={false}
        mixedContentMode="compatibility"
        onLoadProgress={({ nativeEvent }) => setProgress(nativeEvent.progress)}
        onNavigationStateChange={(state) => {
          canGoBack.current = state.canGoBack;
        }}
        onError={() => setFailed(true)}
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
