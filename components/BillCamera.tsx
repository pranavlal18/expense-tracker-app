import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import type { BillCameraViewProps } from './BillCameraView';

const TEAL = '#10B8A0';

const MISSING_BUILD_MESSAGE =
  'The camera needs the latest development build. Rebuild the app, or pick the bill from your gallery.';

type BillCameraProps = {
  visible: boolean;
  onClose(): void;
  onCapture(uri: string): void;
};

type LoadState = { Camera: ComponentType<BillCameraViewProps> } | { error: string };

/**
 * Whether the build registered a native module. `null` when the module registry
 * cannot be read, so the caller can fall back to trying the import.
 */
function hasNativeModule(name: string): boolean | null {
  try {
    const modules = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo?.modules;
    if (!modules) return null;
    const names = Object.keys(modules);
    return names.length === 0 ? null : names.includes(name);
  } catch {
    return null;
  }
}

/**
 * Opens the bill camera. `expo-camera` is imported only when the camera is
 * first opened, so a development build that predates the dependency keeps the
 * Add tab working and explains what to do instead of failing to load the route.
 */
export function BillCamera({ visible, onClose, onCapture }: BillCameraProps) {
  const [state, setState] = useState<LoadState | null>(null);

  useEffect(() => {
    if (!visible || state) return;
    // Requiring expo-camera throws in a build that does not include it, and that
    // throw reaches the dev error overlay before any catch can run.
    if (hasNativeModule('ExpoCamera') === false) {
      setState({ error: MISSING_BUILD_MESSAGE });
      return;
    }
    let active = true;
    import('./BillCameraView')
      .then((mod) => {
        if (active) setState({ Camera: mod.BillCameraView });
      })
      .catch(() => {
        if (active) setState({ error: MISSING_BUILD_MESSAGE });
      });
    return () => {
      active = false;
    };
  }, [visible, state]);

  const Camera = state && 'Camera' in state ? state.Camera : null;
  const error = state && 'error' in state ? state.error : null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {Camera ? (
          <Camera onClose={onClose} onCapture={onCapture} />
        ) : (
          <View
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}
          >
            {error ? (
              <>
                <Text style={{ color: '#fff', textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
                  {error}
                </Text>
                <Pressable
                  onPress={onClose}
                  accessibilityRole="button"
                  testID="camera-close"
                  style={{
                    backgroundColor: TEAL,
                    borderRadius: 8,
                    paddingHorizontal: 18,
                    paddingVertical: 12,
                  }}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Close</Text>
                </Pressable>
              </>
            ) : (
              <ActivityIndicator color={TEAL} />
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}
