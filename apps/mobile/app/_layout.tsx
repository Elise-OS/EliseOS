import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { Platform } from 'react-native';
import { isMobileApiNetworkError } from '../src/api';
import { useAppFonts } from '../src/ui/fonts';

if (Platform.OS !== 'web') {
  // NetInfo can report no internet while the saved Tailscale endpoint is reachable.
  // Let real API requests determine connectivity on native devices.
  onlineManager.setEventListener((setOnline) => {
    setOnline(true);
    return () => {};
  });
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      gcTime: 7 * 86_400_000,
      retry: (failureCount, error) => isMobileApiNetworkError(error) && failureCount < 1,
      retryDelay: (attemptIndex) => Math.min(1_000 * 2 ** attemptIndex, 4_000),
    },
    mutations: { retry: 0 },
  },
});

const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: '@elise:dashboard-cache',
});

export default function Layout() {
  // The native launch screen stays until the texts have their font.
  if (!useAppFonts()) return null;
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister, maxAge: 7 * 86_400_000, buster: 'dashboard-v1' }}
    >
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </PersistQueryClientProvider>
  );
}
