import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { PrinterProvider } from '../hooks/usePrinter';
import { colors } from '../ui/theme';

export default function RootLayout() {
  return (
    <PrinterProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '600' },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="printers" options={{ title: 'Choose a printer' }} />
        <Stack.Screen name="print" options={{ title: 'Print' }} />
        <Stack.Screen name="printer-page" options={{ title: 'Printer page' }} />
      </Stack>
    </PrinterProvider>
  );
}
