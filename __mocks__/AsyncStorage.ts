import AsyncStorage from '@react-native-async-storage/async-storage';

// Mock the module
const mockStorage: Record<string, string> = {};

// Export mock functions that match the real AsyncStorage API
export const mockSetItem = async (key: string, value: string) => {
  mockStorage[key] = value;
};

export const mockGetItem = async (key: string) => {
  return mockStorage[key] || null;
};

export const mockRemoveItem = async (key: string) => {
  delete mockStorage[key];
};

// Mock the real AsyncStorage module
jest.mock('@react-native-async-storage/async-storage', () => {
  return {
    __testOnly__: {
      setValue: mockSetItem,
      getValue: mockGetItem,
      deleteValue: mockRemoveItem,
    },
    default: {
      setItem: mockSetItem,
      getItem: mockGetItem,
      removeItem: mockRemoveItem,
    },
  };
});