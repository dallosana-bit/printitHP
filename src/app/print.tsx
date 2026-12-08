import { Ionicons } from '@expo/vector-icons';
import * as Print from 'expo-print';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import PdfPages, { type OpenedPdf } from '../../modules/pdf-pages';
import { PAPERS, parsePageRange, type Paper } from '../printer/paper';
import {
  canPrintDirectly,
  startPrint,
  type PrintProgress,
  type PrintRun,
} from '../printer/print-job';
import { summarize } from '../printer/status';
import { usePrintSettings } from '../state/print-settings';
import { usePrinter } from '../state/printers';
import { Button, Card, Row, Segmented, Stepper } from '../ui/controls';
import { colors, radius, spacing } from '../ui/theme';

const THUMB_WIDTH = 132;

export default function PrintScreen() {
  const params = useLocalSearchParams<{ uri?: string; name?: string }>();
  // Keyed by the document so opening another PDF starts from a clean slate.
  return <PrintDocument key={params.uri ?? ''} sourceUri={params.uri ?? ''} givenName={params.name} />;
}

function PrintDocument({ sourceUri, givenName }: { sourceUri: string; givenName?: string }) {
  const router = useRouter();
  const { printer, info, reachability } = usePrinter();
  const [settings, updateSettings] = usePrintSettings();

  const [doc, setDoc] = useState<OpenedPdf | null>(null);
  const [opening, setOpening] = useState(canPrintDirectly && sourceUri !== '');
  const [openError, setOpenError] = useState<string | null>(null);

  const [copies, setCopies] = useState(1);
  const [rangeText, setRangeText] = useState('');

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const headerHeight = useHeaderHeight();
  const run = useRef<PrintRun | null>(null);
  const [progress, setProgress] = useState<PrintProgress | null>(null);
  const [systemBusy, setSystemBusy] = useState(false);

  // The picker's name is the real one; the opened copy may carry a cache file name.
  const documentName = givenName ?? doc?.name ?? 'Document.pdf';
  const paper = PAPERS[settings.paper];
  const printing =
    progress !== null && ['preparing', 'sending', 'printing'].includes(progress.phase);

  // Make a private, readable copy of the PDF and count its pages.
  useEffect(() => {
    if (!PdfPages || !sourceUri) return;
    let stale = false;
    PdfPages.open(sourceUri)
      .then((opened) => {
        if (!stale) setDoc(opened);
      })
      .catch((error: unknown) => {
        if (!stale) setOpenError(error instanceof Error ? error.message : 'This file could not be opened.');
      })
      .finally(() => {
        if (!stale) setOpening(false);
      });
    return () => {
      stale = true;
    };
  }, [sourceUri]);

  // Leaving the screen stops the run and removes the temporary copies.
  useEffect(
    () => () => {
      run.current?.cancel();
      PdfPages?.clearCache().catch(() => undefined);
    },
    [],
  );

  usePreventRemove(printing, ({ repeat }) => {
    Alert.alert('Stop printing?', 'Pages already sent to the printer will still come out.', [
      { text: 'Keep printing', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () => {
          run.current?.cancel();
          setProgress(null);
          // Wait a tick so the guard above is off before navigating.
          setTimeout(repeat, 0);
        },
      },
    ]);
  });

  const selection = useMemo(() => {
    if (!doc) return { pages: [] as number[], error: null as string | null };
    try {
      return { pages: parsePageRange(rangeText, doc.pageCount), error: null };
    } catch (error) {
      return { pages: [], error: error instanceof Error ? error.message : 'Check the page range.' };
    }
  }, [doc, rangeText]);

  const selectedPages = useMemo(() => new Set(selection.pages), [selection.pages]);
  const pageIndexes = useMemo(
    () => Array.from({ length: doc?.pageCount ?? 0 }, (_, index) => index),
    [doc?.pageCount],
  );

  const print = () => {
    if (!printer || !doc || selection.pages.length === 0) return;
    const next = startPrint({
      printer,
      pdfUri: doc.uri,
      documentName,
      pages: selection.pages,
      copies,
      colorMode: settings.colorMode,
      quality: settings.quality,
      paper,
      onProgress: (value) => {
        if (run.current === next) setProgress(value);
      },
    });
    run.current = next;
  };

  const printWithAndroid = async () => {
    setSystemBusy(true);
    try {
      await Print.printAsync({ uri: doc?.uri ?? sourceUri });
    } catch {
      Alert.alert('Android could not print this file', 'Try choosing the PDF again.');
    } finally {
      setSystemBusy(false);
    }
  };

  // --- Nothing to print -----------------------------------------------------

  if (!sourceUri) {
    return (
      <View style={styles.centered}>
        <Text style={styles.centeredTitle}>No document</Text>
        <Button label="Back" variant="secondary" onPress={() => router.replace('/')} />
      </View>
    );
  }

  if (opening) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.centeredText}>Opening {documentName}…</Text>
      </View>
    );
  }

  if (openError) {
    return (
      <View style={styles.centered}>
        <Ionicons name="alert-circle-outline" size={40} color={colors.danger} />
        <Text style={styles.centeredTitle}>{openError}</Text>
        <Text style={styles.centeredText}>{documentName}</Text>
        <Button label="Choose another file" variant="secondary" onPress={() => router.replace('/')} />
      </View>
    );
  }

  // --- Main -----------------------------------------------------------------

  const status = summarize(info, reachability);
  const sheets = selection.pages.length * copies;
  const blocked = !printer
    ? 'Choose a printer first.'
    : reachability !== 'online'
      ? 'The printer is not reachable right now.'
      : info && !info.acceptingJobs
        ? 'The printer is not accepting jobs.'
        : null;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}>
      {/* The app draws edge to edge, so Android does not shrink the window for
          the keyboard; this view makes room for it instead. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View>
          <Text style={styles.docName} numberOfLines={2}>
            {documentName}
          </Text>
          <Text style={styles.docMeta}>
            {doc ? `${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'} · ` : ''}
            {printer ? `${info?.name ?? printer.name} · ${status.text}` : 'No printer chosen'}
          </Text>
        </View>

        {doc && (
          <FlatList
            horizontal
            data={pageIndexes}
            // Paper is part of the key so thumbnails are redrawn for a new shape.
            keyExtractor={(index) => `${paper.key}-${index}`}
            renderItem={({ item }) => (
              <PageThumbnail
                pdfUri={doc.uri}
                pageIndex={item}
                paper={paper}
                dimmed={!selectedPages.has(item)}
              />
            )}
            initialNumToRender={3}
            windowSize={5}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.thumbs}
            style={styles.thumbList}
          />
        )}

        {!canPrintDirectly && (
          <Card style={styles.notice}>
            <Text style={styles.noticeTitle}>Running in Expo Go</Text>
            <Text style={styles.noticeText}>
              Page previews and one-tap printing need the installed build of this app. Until then,
              Android’s own print screen can send this PDF to your printer.
            </Text>
          </Card>
        )}

        {doc && (
          <Card style={styles.options}>
            <Row label="Copies">
              <Stepper
                value={copies}
                min={1}
                max={Math.min(info?.maxCopies ?? 99, 99)}
                onChange={setCopies}
                disabled={printing}
              />
            </Row>
            <View style={styles.divider} />
            <Row label="Color">
              <Segmented
                value={settings.colorMode}
                onChange={(colorMode) => updateSettings({ colorMode })}
                disabled={printing}
                options={[
                  { value: 'color', label: 'Color' },
                  { value: 'monochrome', label: 'Black & white' },
                ]}
              />
            </Row>
            <View style={styles.divider} />
            <Row label="Quality">
              <Segmented
                value={settings.quality}
                onChange={(quality) => updateSettings({ quality })}
                disabled={printing}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'Best' },
                ]}
              />
            </Row>
            <View style={styles.divider} />
            <Row label="Paper">
              <Segmented
                value={settings.paper}
                onChange={(key) => updateSettings({ paper: key })}
                disabled={printing}
                options={[
                  { value: 'letter', label: 'Letter' },
                  { value: 'a4', label: 'A4' },
                ]}
              />
            </Row>
            {doc.pageCount > 1 && (
              <>
                <View style={styles.divider} />
                <Row label="Pages">
                  <TextInput
                    value={rangeText}
                    onChangeText={setRangeText}
                    editable={!printing}
                    placeholder={`All (1-${doc.pageCount})`}
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numbers-and-punctuation"
                    autoCorrect={false}
                    onFocus={() => setTimeout(() => scroll.current?.scrollToEnd(), 300)}
                    accessibilityLabel="Pages to print, for example 1-3, 5"
                    style={[styles.rangeInput, selection.error ? styles.rangeInputError : null]}
                  />
                </Row>
                {selection.error && <Text style={styles.rangeError}>{selection.error}</Text>}
              </>
            )}
          </Card>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {progress ? (
          <ProgressPanel
            progress={progress}
            onCancel={() => run.current?.cancel()}
            onDismiss={() => setProgress(null)}
            onDone={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          />
        ) : (
          <>
            {doc && blocked && <Text style={styles.blocked}>{blocked}</Text>}
            {doc && (
              <Button
                label={
                  sheets > 0 ? `Print ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}` : 'Print'
                }
                icon="print"
                onPress={print}
                disabled={!!blocked || selection.pages.length === 0}
                style={styles.printButton}
              />
            )}
            <Button
              label="Use Android’s print screen"
              variant={doc ? 'ghost' : 'primary'}
              onPress={printWithAndroid}
              busy={systemBusy}
            />
          </>
        )}
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------

function ProgressPanel({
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
        <View style={styles.panelHeadline}>
          <Ionicons name="checkmark-circle" size={24} color={colors.success} />
          <Text style={styles.panelTitle}>
            Printed {totalSheets} {totalSheets === 1 ? 'sheet' : 'sheets'}
          </Text>
        </View>
        <View style={styles.panelButtons}>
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
        <View style={styles.panelHeadline}>
          <Ionicons
            name={phase === 'failed' ? 'alert-circle' : 'close-circle'}
            size={24}
            color={phase === 'failed' ? colors.danger : colors.textMuted}
          />
          <Text style={styles.panelTitle}>
            {phase === 'failed' ? `Stopped at page ${page}` : 'Printing stopped'}
          </Text>
        </View>
        {progress.error && <Text style={styles.panelText}>{progress.error}</Text>}
        <Text style={styles.panelText}>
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
      <View style={styles.panelHeadline}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.panelTitle}>
          {verb} page {page}
          {totalSheets > 1 ? ` · sheet ${sheet} of ${totalSheets}` : ''}
        </Text>
      </View>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(fraction * 100)}%` }]} />
      </View>
      {progress.notice && (
        <View style={styles.panelNotice}>
          <Ionicons name="warning" size={18} color={colors.warning} />
          <Text style={styles.panelNoticeText}>{progress.notice}</Text>
        </View>
      )}
      <Button label="Cancel" variant="danger" onPress={onCancel} />
    </View>
  );
}

/** One page, rendered small the first time it scrolls into view. */
const PageThumbnail = memo(function PageThumbnail({
  pdfUri,
  pageIndex,
  paper,
  dimmed,
}: {
  pdfUri: string;
  pageIndex: number;
  paper: Paper;
  dimmed: boolean;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const height = Math.round((THUMB_WIDTH * paper.heightInches) / paper.widthInches);

  useEffect(() => {
    if (!PdfPages) return;
    let stale = false;
    // Rendered at 3x the on-screen size so it stays sharp on dense displays.
    PdfPages.renderPage(pdfUri, pageIndex, THUMB_WIDTH * 3, height * 3, 75, true)
      .then((image) => {
        if (!stale) setUri(image.uri);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [pdfUri, pageIndex, height]);

  return (
    <View style={[styles.thumb, dimmed && styles.thumbDimmed]}>
      <View style={[styles.thumbPaper, { width: THUMB_WIDTH, height }]}>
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
      <Text style={styles.thumbLabel}>{pageIndex + 1}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  flex: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  centeredTitle: { fontSize: 18, fontWeight: '600', color: colors.text, textAlign: 'center' },
  centeredText: { fontSize: 15, color: colors.textMuted, textAlign: 'center' },
  docName: { fontSize: 20, fontWeight: '600', color: colors.text },
  docMeta: { fontSize: 14, color: colors.textMuted, marginTop: spacing.xs },
  thumbList: { marginHorizontal: -spacing.lg, flexGrow: 0 },
  thumbs: { paddingHorizontal: spacing.lg, gap: spacing.md },
  thumb: { alignItems: 'center', gap: spacing.xs },
  thumbDimmed: { opacity: 0.35 },
  thumbPaper: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  thumbLabel: { fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  notice: { backgroundColor: colors.warningSoft, borderColor: colors.warningSoft, gap: spacing.xs },
  noticeTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  noticeText: { fontSize: 14, color: colors.text, lineHeight: 20 },
  options: { paddingVertical: spacing.xs },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  rangeInput: {
    minWidth: 132,
    minHeight: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: spacing.md,
    fontSize: 15,
    color: colors.text,
    textAlign: 'right',
  },
  rangeInputError: { borderWidth: 1, borderColor: colors.danger },
  rangeError: { fontSize: 13, color: colors.danger, textAlign: 'right', marginBottom: spacing.md },
  footer: {
    padding: spacing.lg,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  blocked: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  printButton: { minHeight: 56 },
  panel: { gap: spacing.md },
  panelHeadline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  panelTitle: { fontSize: 17, fontWeight: '600', color: colors.text, flexShrink: 1 },
  panelText: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  panelButtons: { flexDirection: 'row', gap: spacing.sm },
  panelNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  panelNoticeText: { fontSize: 15, color: colors.text, fontWeight: '500', flexShrink: 1 },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: colors.primary },
});
