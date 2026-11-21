import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useExpenses } from '../../context/ExpensesContext';
import { BillCamera } from '../../components/BillCamera';
import { ExpenseForm } from '../../components/ExpenseForm';
import type { ExpenseFormValue } from '../../components/ExpenseForm';
import { toNoonISO } from '../../lib/month';
import { parseReceipt } from '../../lib/receiptParser';
import { parseAddParams } from '../../lib/scanPrefill';
import type { Expense } from '../../types/expense';
import { useKeyboardAware } from '../../hooks/useKeyboardAware';
import { useKit } from '@/context/ThemeContext';

const TEAL = '#10B8A0';

type ScanParams = {
  amount: string;
  category: string;
  date: string;
  note: string;
  low: string;
};

function devLog(message: string, ...details: unknown[]) {
  if (__DEV__) {
    console.log(`[scan] ${message}`, ...details);
  }
}

/** Which native modules the running build actually registered. */
function nativeModuleNames(): string[] {
  try {
    const expo = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo;
    return expo && expo.modules ? Object.keys(expo.modules) : [];
  } catch {
    return [];
  }
}

export default function AddScreen() {
  const { tokens: t } = useKit();
  const { addExpense, categories, addCategory, createSharedExpense } = useExpenses();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [resetKey, setResetKey] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const recovered = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);
  const { bottomPadding } = useKeyboardAware({ basePadding: 40, extraPadding: 60 });

  // The scan flow hands its result over as ?amount=&category=&date=&note=&low=.
  const prefill = useMemo(
    () => parseAddParams(params as Record<string, string | string[] | undefined>, categories),
    [params, categories],
  );
  const prefillISO = toNoonISO(prefill.date);
  const formKey = [
    resetKey,
    prefillISO,
    prefill.amount ?? '',
    prefill.category ?? '',
    prefill.note ?? '',
  ].join(':');

  const handleSubmit = useCallback(
    async (v: ExpenseFormValue) => {
      const now = new Date().toISOString();
      const expense: Expense = {
        id: `exp_${Date.now()}`,
        amount: v.amount,
        category: v.category,
        date: v.date,
        note: v.note ? v.note : undefined,
        createdAt: now,
        updatedAt: now,
      };

      if (v.splitConfig) {
        if (v.splitConfig.method === 'equal') {
          await createSharedExpense({
            expense,
            splitMethod: 'equal',
            participantPersonIds: v.splitConfig.participantPersonIds,
          });
        } else {
          await createSharedExpense({
            expense,
            splitMethod: 'custom',
            customAllocations: v.splitConfig.allocations,
          });
        }
      } else {
        await addExpense(expense);
      }

      // Clear the scan prefill and reset the form to blank state for the next entry.
      router.setParams({ amount: '', category: '', date: '', note: '', low: '' });
      setResetKey((k) => k + 1);
    },
    [addExpense, createSharedExpense, router],
  );

  const readBill = useCallback(
    async (uri: string): Promise<ScanParams | undefined> => {
      setScanning(true);
      try {
        // Loaded lazily: the OCR module has no web implementation, and the web
        // bundle must not pull it in at import time.
        devLog('native modules', nativeModuleNames().join(','));
        const ocr = await import('expo-text-extractor');
        if (!ocr.isSupported) {
          Alert.alert(
            'Scanning not available',
            'This device cannot read text from photos. You can still add the expense by hand.',
          );
          return undefined;
        }
        devLog('reading image', uri);
        const lines = await ocr.extractTextFromImage(uri);
        devLog('ocr returned lines', lines.length);
        if (lines.join('').trim().length === 0) {
          Alert.alert(
            'Nothing to read',
            'We could not read any text from that photo. Try again with more light and the whole bill in frame.',
          );
          return undefined;
        }
        const parsed = parseReceipt(lines, { categories });
        if (parsed.amount === undefined) {
          Alert.alert(
            'Amount not found',
            "We couldn't find a total on that bill. Type the amount in and you're set.",
          );
          return undefined;
        }
        const low: string[] = [];
        if (parsed.confidence.amount !== 'high') low.push('amount');
        if (parsed.confidence.date !== 'high') low.push('date');
        return {
          amount: String(parsed.amount),
          category: parsed.category ?? '',
          date: parsed.date ?? '',
          note: parsed.merchant ?? '',
          low: low.join(','),
        };
      } catch (error) {
        // Keep the real reason in the Metro log: a failed native call otherwise
        // only surfaces as the generic alert below.
        devLog('reading the bill failed', error);
        Alert.alert(
          'Could not read that bill',
          'Something went wrong while reading the photo. Please try again or add the expense by hand.',
        );
        return undefined;
      } finally {
        setScanning(false);
      }
    },
    [categories],
  );

  const applyScan = useCallback(
    (params: ScanParams) => {
      router.setParams(params);
      setResetKey((k) => k + 1);
    },
    [router],
  );

  const scanUri = useCallback(
    async (uri: string) => {
      const params = await readBill(uri);
      if (params) applyScan(params);
    },
    [readBill, applyScan],
  );

  // The photo is taken by the in-app camera (components/BillCamera.tsx): going
  // through the system camera app restarts the app on Android instead of
  // handing the picture back.
  const handleCaptured = useCallback(
    (uri: string) => {
      setCameraOpen(false);
      void scanUri(uri);
    },
    [scanUri],
  );

  const pickFromGallery = useCallback(async () => {
    if (Platform.OS === 'web') {
      Alert.alert(
        'Use the mobile app',
        'Bill scanning runs on-device and is available in the Android and iOS build.',
      );
      return;
    }
    try {
      devLog('requesting library permission');
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      devLog(`library permission granted: ${permission.granted}`);
      if (!permission.granted) {
        Alert.alert(
          'Photo access needed',
          'Allow photo access to pick a bill, or type the amount yourself.',
        );
        return;
      }
      devLog('launching library picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
      });
      devLog('library picker returned', result.canceled ? 'canceled' : 'image');
      const asset = result.canceled ? undefined : result.assets?.[0];
      if (!asset) return;
      await scanUri(asset.uri);
    } catch (error) {
      devLog('opening the gallery failed', error);
      Alert.alert('Could not open the bill', 'The photo could not be opened. Please try again.');
    }
  }, [scanUri]);

  // Android can destroy the app while the camera or gallery sits in front of
  // it (low memory, or "Don't keep activities" in developer options). When that
  // happens the app comes back on the home screen instead of the photo, so
  // claim any photo the picker still holds as a pending result.
  useEffect(() => {
    if (Platform.OS !== 'android' || recovered.current) return;
    recovered.current = true;
    let active = true;
    const recoverPending = async () => {
      try {
        const pending = await ImagePicker.getPendingResultAsync();
        if (!active || !pending || 'code' in pending) return;
        const asset = pending.canceled ? undefined : pending.assets?.[0];
        if (!asset) return;
        devLog('recovering the photo from the interrupted picker');
        const params = await readBill(asset.uri);
        if (!active || !params) return;
        applyScan(params);
      } catch (error) {
        devLog('pending result failed', error);
      }
    };
    void recoverPending();
    return () => {
      active = false;
    };
  }, [readBill, applyScan]);

  const offerSources = useCallback(() => {
    Alert.alert(
      'Scan bill',
      'Photograph the bill or pick one from your gallery. It is read on this device and never saved or uploaded.',
      [
        { text: 'Camera', onPress: () => setCameraOpen(true) },
        { text: 'Gallery', onPress: () => void pickFromGallery() },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }, [pickFromGallery]);

  return (
    <ScrollView
      ref={scrollViewRef}
      style={{ flex: 1, backgroundColor: t.ground }}
      contentContainerStyle={{ padding: 16, paddingBottom: bottomPadding }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Pressable
        onPress={offerSources}
        disabled={scanning}
        accessibilityRole="button"
        testID="scan-bill-button"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.white,
          borderWidth: 1,
          borderColor: t.green,
          borderRadius: 16,
          paddingVertical: 12,
          marginBottom: scanning ? 8 : 12,
          opacity: scanning ? 0.6 : 1,
        }}
      >
        <Text style={{ color: t.green, fontSize: 15, fontWeight: '700' }}>Scan bill</Text>
      </Pressable>
      {scanning && (
        <View
          testID="scanning-indicator"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}
        >
          <ActivityIndicator color={TEAL} />
          <Text style={{ color: '#374151', fontSize: 13 }}>Reading bill…</Text>
        </View>
      )}
      <ExpenseForm
        key={formKey}
        initial={{
          date: prefillISO,
          amount: prefill.amount,
          category: prefill.category,
          note: prefill.note,
        }}
        highlight={prefill.highlight}
        categories={categories}
        onSubmit={handleSubmit}
        submitLabel="Save Expense"
        onAddCategory={addCategory}
        scrollViewRef={scrollViewRef}
      />
      <BillCamera
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCaptured}
      />
    </ScrollView>
  );
}
