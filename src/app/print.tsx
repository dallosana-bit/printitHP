import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePageSelection } from '../hooks/usePageSelection';
import { usePdfDocument } from '../hooks/usePdfDocument';
import { usePrintRun } from '../hooks/usePrintRun';
import { usePrintSettings } from '../hooks/usePrintSettings';
import { usePrinter } from '../hooks/usePrinter';
import { useSystemPrint } from '../hooks/useSystemPrint';
import { PAPERS } from '../printer/paper';
import { canPrintDirectly } from '../printer/printJob';
import { summarize } from '../printer/status';
import { Button, Card, Row, Segmented, Stepper } from '../ui/controls';
import { PageThumbnail } from '../ui/PageThumbnail';
import { ProgressPanel } from '../ui/ProgressPanel';
import { colors, radius, spacing } from '../ui/theme';

export default function PrintScreen() {
  const params = useLocalSearchParams<{ uri?: string; name?: string }>();
  // Keyed by the document so opening another PDF starts from a clean slate.
  return <PrintDocument key={params.uri ?? ''} sourceUri={params.uri ?? ''} givenName={params.name} />;
}

function PrintDocument({ sourceUri, givenName }: { sourceUri: string; givenName?: string }) {
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const { printer, info, reachability } = usePrinter();
  const [settings, updateSettings] = usePrintSettings();
  const { doc, opening, error: openError } = usePdfDocument(sourceUri);
  const selection = usePageSelection(doc?.pageCount ?? 0);
  const [copies, setCopies] = useState(1);
  const printRun = usePrintRun();
  const systemPrint = useSystemPrint();

  const { printing } = printRun;
  // The picker's name is the real one; the opened copy may carry a cache file name.
  const documentName = givenName ?? doc?.name ?? 'Document.pdf';
  const paper = PAPERS[settings.paper];
  const pageIndexes = useMemo(
    () => Array.from({ length: doc?.pageCount ?? 0 }, (_, index) => index),
    [doc?.pageCount],
  );

  usePreventRemove(printing, ({ repeat }) => {
    Alert.alert('Stop printing?', 'Pages already sent to the printer will still come out.', [
      { text: 'Keep printing', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () => {
          printRun.stop();
          // Wait a tick so the guard above is off before navigating.
          setTimeout(repeat, 0);
        },
      },
    ]);
  });

  const print = () => {
    if (!printer || !doc || selection.pages.length === 0) return;
    printRun.start({
      printer,
      pdfUri: doc.uri,
      documentName,
      pages: selection.pages,
      copies,
      colorMode: settings.colorMode,
      quality: settings.quality,
      paper,
    });
  };

  const printWithAndroid = async () => {
    const opened = await systemPrint.print(doc?.uri ?? sourceUri);
    if (!opened) Alert.alert('Android could not print this file', 'Try choosing the PDF again.');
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
                  dimmed={!selection.selected.has(item)}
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
                      value={selection.rangeText}
                      onChangeText={selection.setRangeText}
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
          {printRun.progress ? (
            <ProgressPanel
              progress={printRun.progress}
              onCancel={printRun.cancel}
              onDismiss={printRun.dismiss}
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
                busy={systemPrint.busy}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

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
});
