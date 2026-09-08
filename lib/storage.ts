import AsyncStorage from '@react-native-async-storage/async-storage';
export async function loadJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    const bak = await AsyncStorage.getItem(key + ':backup-v1').catch(()=>null);
    if (bak) { try { return JSON.parse(bak) as T; } catch {} }
    return fallback;
  }
}
export async function saveJSON(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  await AsyncStorage.setItem(key, raw);
  await AsyncStorage.setItem(key + ':backup-v1', raw);
}
