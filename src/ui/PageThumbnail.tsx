import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';

import { usePageThumbnail } from '../hooks/usePageThumbnail';
import type { Paper } from '../printer/paper';
import { colors, spacing } from './theme';

const THUMB_WIDTH = 132;

/** One page, rendered small the first time it scrolls into view. */
export const PageThumbnail = memo(function PageThumbnail({
  pdfUri,
  pageIndex,
  paper,
  dimmed,
}: {
  pdfUri: string;
  pageIndex: number;
  paper: Paper;
  /** Shown faded, for pages left out of the print. */
  dimmed: boolean;
}) {
  const height = Math.round((THUMB_WIDTH * paper.heightInches) / paper.widthInches);
  const { uri, failed } = usePageThumbnail(pdfUri, pageIndex, THUMB_WIDTH, height);

  return (
    <View style={[styles.thumb, dimmed && styles.dimmed]}>
      <View style={[styles.paper, { width: THUMB_WIDTH, height }]}>
        {uri ? (
          <Image
            source={{ uri }}
            style={{ width: THUMB_WIDTH, height }}
            accessibilityLabel={`Page ${pageIndex + 1}`}
          />
        ) : failed ? (
          <Ionicons name="document-outline" size={28} color={colors.textMuted} />
        ) : (
          <ActivityIndicator size="small" color={colors.textMuted} />
        )}
      </View>
      <Text style={styles.label}>{pageIndex + 1}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  thumb: { alignItems: 'center', gap: spacing.xs },
  dimmed: { opacity: 0.35 },
  paper: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  label: { fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
});
