import { useEffect, useState } from 'react';
import { Keyboard, Platform, type KeyboardEvent } from 'react-native';

export interface KeyboardAwareOptions {
  basePadding?: number;
  extraPadding?: number;
}

/**
 * Pure calculation helper for bottom padding given keyboard state.
 */
export function calculateKeyboardBottomPadding(
  keyboardHeight: number,
  basePadding: number = 40,
  extraPadding: number = 40
): number {
  return keyboardHeight > 0
    ? Math.max(keyboardHeight + extraPadding, basePadding)
    : basePadding;
}

/**
 * Reusable hook that tracks keyboard state, height, and optimal bottom padding
 * across Android and iOS devices.
 */
export function useKeyboardAware(options: KeyboardAwareOptions = {}) {
  const { basePadding = 40, extraPadding = 40 } = options;
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e: KeyboardEvent) => {
      const height = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(height);
      setIsKeyboardVisible(true);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
      setIsKeyboardVisible(false);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const bottomPadding = calculateKeyboardBottomPadding(
    isKeyboardVisible ? keyboardHeight : 0,
    basePadding,
    extraPadding
  );

  return {
    keyboardHeight,
    isKeyboardVisible,
    bottomPadding,
    dismissKeyboard: Keyboard.dismiss,
  };
}
