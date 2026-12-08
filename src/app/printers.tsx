import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  localSubnet,
  probe,
  scanSubnet,
  type FoundPrinter,
  type ScanHandle,
} from '../printer/discovery';
import { summarize } from '../printer/status';
import { usePrinter } from '../state/printers';
import { Button, Card, StatusDot } from '../ui/controls';
import { colors, radius, spacing } from '../ui/theme';

type ScanState = 'scanning' | 'finished' | 'no-network';

export default function PrintersScreen() {
  const router = useRouter();
  const { printer: current, selectPrinter } = usePrinter();

  const [found, setFound] = useState<FoundPrinter[]>([]);
  const [scanState, setScanState] = useState<ScanState>('scanning');
  const [progress, setProgress] = useState(0);
  const scan = useRef<ScanHandle | null>(null);

  const [manualHost, setManualHost] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  // Bumping this number starts a fresh scan (see the effect below).
  const [scanRound, setScanRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let handle: ScanHandle | null = null;

    localSubnet().then((subnet) => {
      if (cancelled) return;
      if (!subnet) {
        setScanState('no-network');
        return;
      }
      handle = scanSubnet(subnet, {
        onFound: (printer) =>
          setFound((list) =>
            list.some((item) => item.printer.host === printer.printer.host)
              ? list
              : [...list, printer],
          ),
        onProgress: (checked, total) => setProgress(checked / total),
      });
      scan.current = handle;
      handle.done.then(() => {
        if (!cancelled) setScanState('finished');
      });
    });

    return () => {
      cancelled = true;
      handle?.cancel();
    };
  }, [scanRound]);

  const searchAgain = () => {
    setFound([]);
    setProgress(0);
    setScanState('scanning');
    setScanRound((round) => round + 1);
  };

  const choose = (item: FoundPrinter) => {
    scan.current?.cancel();
    selectPrinter(item.printer, item.info);
    router.back();
  };

  const addManually = async () => {
    if (!manualHost.trim()) return;
    setManualBusy(true);
    setManualError(null);
    try {
      choose(await probe(manualHost));
    } catch {
      setManualError(
        'No printer answered at that address. Check the number on the printer’s network page.',
      );
    } finally {
      setManualBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>On this Wi-Fi</Text>
        {scanState === 'scanning' ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search again"
            onPress={searchAgain}
            hitSlop={12}
          >
            <Ionicons name="refresh" size={22} color={colors.primary} />
          </Pressable>
        )}
      </View>

      {scanState === 'scanning' && (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}

      {found.map((item) => {
        const status = summarize(item.info, 'online');
        const selected = current?.uuid ? current.uuid === item.printer.uuid : current?.host === item.printer.host;
        return (
          <Pressable
            key={item.printer.host}
            accessibilityRole="button"
            onPress={() => choose(item)}
            android_ripple={{ color: colors.border }}
            style={[styles.printerRow, selected && styles.printerRowSelected]}
          >
            <Ionicons name="print-outline" size={26} color={colors.primary} />
            <View style={styles.printerText}>
              <Text style={styles.printerName} numberOfLines={2}>
                {item.info.name}
              </Text>
              <View style={styles.statusLine}>
                <StatusDot tone={status.tone} />
                <Text style={styles.printerMeta}>
                  {status.text} · {item.printer.host}
                </Text>
              </View>
            </View>
            {selected ? (
              <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
            ) : (
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            )}
          </Pressable>
        );
      })}

      {scanState === 'scanning' && found.length === 0 && (
        <Text style={styles.hint}>Searching for printers…</Text>
      )}
      {scanState === 'finished' && found.length === 0 && (
        <Text style={styles.hint}>
          No printers found. Make sure the printer is on and connected to the same Wi-Fi as this
          phone, then search again.
        </Text>
      )}
      {scanState === 'no-network' && (
        <Text style={styles.hint}>
          This phone is not on Wi-Fi. Connect to the network your printer uses, then search again.
        </Text>
      )}

      <Card style={styles.manual}>
        <Text style={styles.sectionTitle}>Add by address</Text>
        <Text style={styles.hint}>
          The printer’s IP address is on its network settings page, for example 192.168.1.20.
        </Text>
        <TextInput
          value={manualHost}
          onChangeText={setManualHost}
          placeholder="192.168.1.20"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={addManually}
          accessibilityLabel="Printer address"
          style={styles.input}
        />
        {manualError && <Text style={styles.error}>{manualError}</Text>}
        <Button
          label="Add printer"
          variant="secondary"
          onPress={addManually}
          busy={manualBusy}
          disabled={!manualHost.trim()}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 17, fontWeight: '600', color: colors.text },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { height: 4, backgroundColor: colors.primary },
  printerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  printerRowSelected: { borderColor: colors.primary, borderWidth: 1.5 },
  printerText: { flex: 1, gap: spacing.xs },
  printerName: { fontSize: 16, fontWeight: '600', color: colors.text },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  printerMeta: { fontSize: 14, color: colors.textMuted, flexShrink: 1 },
  hint: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  manual: { gap: spacing.md, marginTop: spacing.lg },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  error: { fontSize: 14, color: colors.danger, lineHeight: 20 },
});
