import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import type { PrintProgress } from '../printer/printJob';
import { Button } from './controls';
import { colors, radius, spacing } from './theme';

/** Replaces the print button while a document prints, and shows how it ended. */
export function ProgressPanel({
  progress,
  onCancel,
  onDismiss,
  onDone,
}: {
  progress: PrintProgress;
  onCancel: () => void;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { phase, sheet, totalSheets, page } = progress;

  if (phase === 'done') {
    return (
      <View style={styles.panel}>
        <View style={styles.headline}>
          <Ionicons name="checkmark-circle" size={24} color={colors.success} />
          <Text style={styles.title}>
            Printed {totalSheets} {totalSheets === 1 ? 'sheet' : 'sheets'}
          </Text>
        </View>
        <View style={styles.buttons}>
          <Button label="Print again" variant="secondary" onPress={onDismiss} style={styles.flex} />
          <Button label="Done" onPress={onDone} style={styles.flex} />
        </View>
      </View>
    );
  }

  if (phase === 'canceled' || phase === 'failed') {
    const finished = sheet - 1;
    return (
      <View style={styles.panel}>
        <View style={styles.headline}>
          <Ionicons
            name={phase === 'failed' ? 'alert-circle' : 'close-circle'}
            size={24}
            color={phase === 'failed' ? colors.danger : colors.textMuted}
          />
          <Text style={styles.title}>
            {phase === 'failed' ? `Stopped at page ${page}` : 'Printing stopped'}
          </Text>
        </View>
        {progress.error && <Text style={styles.text}>{progress.error}</Text>}
        <Text style={styles.text}>
          {finished > 0
            ? `${finished} of ${totalSheets} ${totalSheets === 1 ? 'sheet' : 'sheets'} finished before that.`
            : 'No sheets finished.'}
          {phase === 'canceled' ? ' A page that had already reached the printer may still come out.' : ''}
        </Text>
        <Button label="OK" variant="secondary" onPress={onDismiss} />
      </View>
    );
  }

  const verb =
    phase === 'preparing' ? 'Preparing' : phase === 'sending' ? 'Sending' : 'Printing';
  // Each sheet moves through three steps; show partial credit for them.
  const step = phase === 'preparing' ? 0.1 : phase === 'sending' ? 0.35 : 0.6;
  const fraction = Math.min(1, (sheet - 1 + step) / totalSheets);

  return (
    <View style={styles.panel} accessibilityLiveRegion="polite">
      <View style={styles.headline}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.title}>
          {verb} page {page}
          {totalSheets > 1 ? ` · sheet ${sheet} of ${totalSheets}` : ''}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(fraction * 100)}%` }]} />
      </View>
      {progress.notice && (
        <View style={styles.notice}>
          <Ionicons name="warning" size={18} color={colors.warning} />
          <Text style={styles.noticeText}>{progress.notice}</Text>
        </View>
      )}
      <Button label="Cancel" variant="danger" onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { gap: spacing.md },
  headline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: 17, fontWeight: '600', color: colors.text, flexShrink: 1 },
  text: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  buttons: { flexDirection: 'row', gap: spacing.sm },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  noticeText: { fontSize: 15, color: colors.text, fontWeight: '500', flexShrink: 1 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.primary },
});
