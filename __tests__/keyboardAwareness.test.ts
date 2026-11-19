jest.mock('react-native', () => ({
  Keyboard: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    dismiss: jest.fn(),
  },
  Platform: {
    OS: 'android',
    select: (obj: any) => obj.android,
  },
}), { virtual: true });

import { readFileSync, existsSync } from 'fs';
import { calculateKeyboardBottomPadding } from '../hooks/useKeyboardAware';

describe('Keyboard UX Audit & Awareness Suite', () => {
  test('app.json configures android.softwareKeyboardLayoutMode as resize', () => {
    expect(existsSync('app.json')).toBe(true);
    const appJsonRaw = readFileSync('app.json', 'utf8');
    const appJson = JSON.parse(appJsonRaw);
    expect(appJson.expo.android).toBeDefined();
    expect(appJson.expo.android.softwareKeyboardLayoutMode).toBe('resize');
  });

  describe('useKeyboardAware hook calculation logic', () => {
    test('calculateKeyboardBottomPadding returns basePadding when keyboard is hidden', () => {
      const padding = calculateKeyboardBottomPadding(0, 40, 60);
      expect(padding).toBe(40);
    });

    test('calculateKeyboardBottomPadding returns keyboardHeight + extraPadding when keyboard is open', () => {
      const keyboardHeight = 320;
      const padding = calculateKeyboardBottomPadding(keyboardHeight, 40, 60);
      expect(padding).toBe(380); // 320 + 60
    });

    test('calculateKeyboardBottomPadding falls back to basePadding if keyboardHeight + extraPadding is smaller', () => {
      const keyboardHeight = 20;
      const padding = calculateKeyboardBottomPadding(keyboardHeight, 100, 10);
      expect(padding).toBe(100);
    });

    test('calculateKeyboardBottomPadding uses defaults when omitted', () => {
      expect(calculateKeyboardBottomPadding(0)).toBe(40);
      expect(calculateKeyboardBottomPadding(300)).toBe(340); // 300 + 40
    });
  });

  describe('Screen & Component Keyboard Layout Verifications', () => {
    test('app/(tabs)/add.tsx implements keyboard avoidance, persist taps, and scroll ref', () => {
      const addSrc = readFileSync('app/(tabs)/add.tsx', 'utf8');
      expect(addSrc).toMatch(/useKeyboardAware/);
      expect(addSrc).toMatch(/keyboardShouldPersistTaps="handled"/);
      expect(addSrc).toMatch(/keyboardDismissMode="on-drag"/);
      expect(addSrc).toMatch(/scrollViewRef=\{scrollViewRef\}/);
      expect(addSrc).toMatch(/paddingBottom:\s*bottomPadding/);
    });

    test('app/edit/[id].tsx implements keyboard avoidance, persist taps, and scroll ref', () => {
      const editSrc = readFileSync('app/edit/[id].tsx', 'utf8');
      expect(editSrc).toMatch(/useKeyboardAware/);
      expect(editSrc).toMatch(/keyboardShouldPersistTaps="handled"/);
      expect(editSrc).toMatch(/keyboardDismissMode="on-drag"/);
      expect(editSrc).toMatch(/scrollViewRef=\{scrollViewRef\}/);
      expect(editSrc).toMatch(/paddingBottom:\s*bottomPadding/);
    });

    test('components/ExpenseForm.tsx registers input positions and provides onFocus auto-scroll', () => {
      const formSrc = readFileSync('components/ExpenseForm.tsx', 'utf8');
      expect(formSrc).toMatch(/fieldPositions\s*=\s*useRef/);
      expect(formSrc).toMatch(/handleFocusField/);
      expect(formSrc).toMatch(/fieldPositions\.current/);
      // Verify key inputs have onFocus hooks attached
      expect(formSrc).toMatch(/onFocus=\{.*handleFocusField\('amount'\)/);
      expect(formSrc).toMatch(/onFocus=\{.*handleFocusField\('note'\)/);
      expect(formSrc).toMatch(/onFocus=\{.*handleFocusField\('date'\)/);
      expect(formSrc).toMatch(/onFocus=\{.*handleFocusField\('split'\)/);
    });

    test('app/(tabs)/dues.tsx implements keyboard avoidance and auto-scroll for loan fields', () => {
      const duesSrc = readFileSync('app/(tabs)/dues.tsx', 'utf8');
      expect(duesSrc).toMatch(/useKeyboardAware/);
      expect(duesSrc).toMatch(/keyboardShouldPersistTaps="handled"/);
      expect(duesSrc).toMatch(/loanFormY/);
      expect(duesSrc).toMatch(/handleFocusLoanField/);
      expect(duesSrc).toMatch(/paddingBottom:\s*bottomPadding/);
    });

    test('app/people/index.tsx uses KeyboardAvoidingView in modal and persists taps', () => {
      const peopleIndexSrc = readFileSync('app/people/index.tsx', 'utf8');
      expect(peopleIndexSrc).toMatch(/KeyboardAvoidingView/);
      expect(peopleIndexSrc).toMatch(/behavior=\{Platform\.OS === 'ios' \? 'padding' : undefined\}/);
      expect(peopleIndexSrc).toMatch(/keyboardShouldPersistTaps="handled"/);
      expect(peopleIndexSrc).toMatch(/keyboardDismissMode="on-drag"/);
    });

    test('app/people/[id].tsx uses KeyboardAvoidingView in settlement modal and persists taps', () => {
      const personDetailSrc = readFileSync('app/people/[id].tsx', 'utf8');
      expect(personDetailSrc).toMatch(/KeyboardAvoidingView/);
      expect(personDetailSrc).toMatch(/behavior=\{Platform\.OS === 'ios' \? 'padding' : undefined\}/);
      expect(personDetailSrc).toMatch(/keyboardShouldPersistTaps="handled"/);
      expect(personDetailSrc).toMatch(/keyboardDismissMode="on-drag"/);
    });
  });
});
