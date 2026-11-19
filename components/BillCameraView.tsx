import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const TEAL = '#10B8A0';

export type BillCameraViewProps = {
  onClose(): void;
  onCapture(uri: string): void;
};

/**
 * In-app camera for bills. The system camera app (expo-image-picker's
 * launchCameraAsync) hands the photo back through an activity result, and on
 * Android that path restarts the app instead of returning the picture, so the
 * shot is taken here in a preview that never leaves the process.
 *
 * This module is loaded lazily by `BillCamera` because `expo-camera` throws at
 * import time in a development build that predates the dependency.
 */
export function BillCameraView({ onClose, onCapture }: BillCameraViewProps) {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  const capture = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.7 });
      if (photo?.uri) onCapture(photo.uri);
    } catch {
      // Leave the preview open so the shot can be retried.
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 16,
          paddingTop: insets.top + 12,
          paddingBottom: 12,
        }}
      >
        <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>Photograph the bill</Text>
        <Pressable onPress={onClose} accessibilityRole="button" testID="camera-close">
          <Text style={{ color: '#fff', fontSize: 15 }}>Close</Text>
        </Pressable>
      </View>
      {!permission ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={TEAL} />
        </View>
      ) : permission.granted ? (
        <>
          <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back" />
          <View
            style={{ padding: 24, paddingBottom: insets.bottom + 24, alignItems: 'center' }}
          >
            <Pressable
              onPress={() => void capture()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              testID="camera-capture"
              style={{
                width: 72,
                height: 72,
                borderRadius: 36,
                borderWidth: 5,
                borderColor: '#fff',
                backgroundColor: busy ? '#6B7280' : TEAL,
              }}
            />
          </View>
        </>
      ) : (
        <View
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}
        >
          <Text style={{ color: '#fff', textAlign: 'center', fontSize: 14, lineHeight: 20 }}>
            Allow camera access to photograph a bill, or type the amount yourself.
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            accessibilityRole="button"
            testID="camera-allow"
            style={{
              backgroundColor: TEAL,
              borderRadius: 8,
              paddingHorizontal: 18,
              paddingVertical: 12,
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Allow camera</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
