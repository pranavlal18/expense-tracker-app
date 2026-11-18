import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useExpenses } from '../../context/ExpensesContext';
import { ExpenseForm } from '../../components/ExpenseForm';
import type { ExpenseFormValue } from '../../components/ExpenseForm';
import { toNoonISO } from '../../lib/month';
import { parseReceipt } from '../../lib/receiptParser';
import { parseAddParams } from '../../lib/scanPrefill';
import type { Expense } from '../../types/expense';

const TEAL = '#10B8A0';

export default function AddScreen() {
  const { addExpense, categories, addCategory } = useExpenses();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [resetKey, setResetKey] = useState(0);
  const [scanning, setScanning] = useState(false);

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
      await addExpense(expense);
      // Clear the scan prefill and reset the form to blank state for the next entry.
      router.setParams({ amount: '', category: '', date: '', note: '', low: '' });
      setResetKey((k) => k + 1);
    },
    [addExpense, router],
  );

  const scanImage = useCallback(
    async (uri: string) => {
      setScanning(true);
      try {
        // Loaded lazily: the OCR module has no web implementation, and the web
        // bundle must not pull it in at import time.
        const ocr = await import('expo-text-extractor');
        if (!ocr.isSupported) {
          Alert.alert(
            'Scanning not available',
            'This device cannot read text from photos. You can still add the expense by hand.',
          );
          return;
        }
        const lines = await ocr.extractTextFromImage(uri);
        if (lines.join('').trim().length === 0) {
          Alert.alert(
            'Nothing to read',
            'We could not read any text from that photo. Try again with more light and the whole bill in frame.',
          );
          return;
        }
        const parsed = parseReceipt(lines, { categories });
        if (parsed.amount === undefined) {
          Alert.alert(
            'Amount not found',
            "We couldn't find a total on that bill. Type the amount in and you're set.",
          );
          return;
        }
        const low: string[] = [];
        if (parsed.confidence.amount !== 'high') low.push('amount');
        if (parsed.confidence.date !== 'high') low.push('date');
        router.setParams({
          amount: String(parsed.amount),
          category: parsed.category ?? '',
          date: parsed.date ?? '',
          note: parsed.merchant ?? '',
          low: low.join(','),
        });
        setResetKey((k) => k + 1);
      } catch {
        Alert.alert(
          'Could not read that bill',
          'Something went wrong while reading the photo. Please try again or add the expense by hand.',
        );
      } finally {
        setScanning(false);
      }
    },
    [categories, router],
  );

  const pickImage = useCallback(
    async (source: 'camera' | 'library') => {
      if (Platform.OS === 'web') {
        Alert.alert(
          'Use the mobile app',
          'Bill scanning runs on-device and is available in the Android and iOS build.',
        );
        return;
      }
      try {
        const permission =
          source === 'camera'
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert(
            source === 'camera' ? 'Camera access needed' : 'Photo access needed',
            source === 'camera'
              ? 'Allow camera access to photograph a bill, or type the amount yourself.'
              : 'Allow photo access to pick a bill, or type the amount yourself.',
          );
          return;
        }
        const result =
          source === 'camera'
            ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
            : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
        const asset = result.canceled ? undefined : result.assets?.[0];
        if (!asset) return;
        await scanImage(asset.uri);
      } catch {
        Alert.alert('Could not open the bill', 'The photo could not be opened. Please try again.');
      }
    },
    [scanImage],
  );

  const offerSources = useCallback(() => {
    Alert.alert(
      'Scan bill',
      'Photograph the bill or pick one from your gallery. It is read on this device and never saved or uploaded.',
      [
        { text: 'Camera', onPress: () => void pickImage('camera') },
        { text: 'Gallery', onPress: () => void pickImage('library') },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }, [pickImage]);

  return (
    <View style={{ flex: 1, backgroundColor: '#F2F4F7', padding: 16 }}>
      <Pressable
        onPress={offerSources}
        disabled={scanning}
        accessibilityRole="button"
        testID="scan-bill-button"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#fff',
          borderWidth: 1,
          borderColor: TEAL,
          borderRadius: 10,
          paddingVertical: 12,
          marginBottom: scanning ? 8 : 12,
          opacity: scanning ? 0.6 : 1,
        }}
      >
        <Text style={{ color: TEAL, fontSize: 15, fontWeight: '700' }}>Scan bill</Text>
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
      />
    </View>
  );
}
