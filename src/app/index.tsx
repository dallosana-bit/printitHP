import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { summarize } from '../printer/status';
import { usePrinter } from '../state/printers';
import { Button, Card, StatusDot } from '../ui/controls';
import { colors, spacing } from '../ui/theme';

export default function HomeScreen() {
  const router = useRouter();
  const { loaded, printer, info, reachability, findAgain } = usePrinter();
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);

  const choosePdf = async () => {
    setPicking(true);
    setPickError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        router.push({ pathname: '/print', params: { uri: asset.uri, name: asset.name } });
      }
    } catch {
      setPickError('That file could not be opened. Try choosing it again.');
    } finally {
      setPicking(false);
    }
  };

  const status = summarize(info, reachability);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>printitHP</Text>

        {!loaded ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : printer ? (
          <Card>
            <View style={styles.printerHeader}>
              <View style={styles.printerIcon}>
                <Ionicons name="print-outline" size={26} color={colors.primary} />
              </View>
              <View style={styles.printerText}>
                <Text style={styles.printerName} numberOfLines={2}>
                  {info?.name ?? printer.name}
                </Text>
                <View style={styles.statusLine}>
                  {reachability === 'searching' ? (
                    <ActivityIndicator size="small" color={colors.textMuted} />
                  ) : (
                    <StatusDot tone={status.tone} />
                  )}
                  <Text style={styles.statusText}>{status.text}</Text>
                </View>
              </View>
            </View>

            {status.details.map((detail) => (
              <Text key={detail} style={styles.detail}>
                {detail}
              </Text>
            ))}

            {reachability === 'offline' && (
              <Text style={styles.detail}>
                Check that the printer is on and that this phone is on the same Wi-Fi.
              </Text>
            )}

            <View style={styles.printerActions}>
              {reachability === 'offline' && printer.uuid ? (
                <Button
                  label="Look for it again"
                  icon="search"
                  variant="secondary"
                  onPress={() => void findAgain()}
                  style={styles.flex}
                />
              ) : (
                <Button
                  label="Printer page"
                  icon="globe-outline"
                  variant="secondary"
                  disabled={reachability !== 'online'}
                  onPress={() => router.push('/printer-page')}
                  style={styles.flex}
                />
              )}
              <Button
                label="Change"
                variant="ghost"
                onPress={() => router.push('/printers')}
              />
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={styles.emptyTitle}>No printer yet</Text>
            <Text style={styles.emptyBody}>
              Connect this phone to the same Wi-Fi as your printer, then search for it.
            </Text>
            <Button
              label="Find my printer"
              icon="search"
              onPress={() => router.push('/printers')}
              style={styles.emptyButton}
            />
          </Card>
        )}

        <Button
          label="Choose a PDF to print"
          icon="document-text-outline"
          onPress={choosePdf}
          busy={picking}
          disabled={!printer}
          style={styles.choose}
        />
        {pickError && <Text style={styles.error}>{pickError}</Text>}

        <Text style={styles.tip}>
          You can also open a PDF from another app — Files, WhatsApp, Gmail — and pick printitHP
          under “Open with”.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  title: { fontSize: 30, fontWeight: '700', color: colors.text, marginTop: spacing.sm },
  loading: { marginVertical: spacing.xxl },
  printerHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  printerIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  printerText: { flex: 1, gap: spacing.xs },
  printerName: { fontSize: 17, fontWeight: '600', color: colors.text },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  statusText: { fontSize: 15, color: colors.textMuted },
  detail: { fontSize: 14, color: colors.textMuted, marginTop: spacing.sm, lineHeight: 20 },
  printerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  flex: { flex: 1 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
  emptyBody: { fontSize: 15, color: colors.textMuted, marginTop: spacing.xs, lineHeight: 21 },
  emptyButton: { marginTop: spacing.lg },
  choose: { minHeight: 56 },
  error: { fontSize: 14, color: colors.danger },
  tip: { fontSize: 14, color: colors.textMuted, lineHeight: 20, textAlign: 'center' },
});
