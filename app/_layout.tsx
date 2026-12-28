import ActiveSessionResume from '@/components/ActiveSessionResume';
import { AppToastProvider } from '@/components/AppToast';
import AuthSync from '@/components/AuthSync';
import { PreferencesProvider } from '@/components/PreferencesProvider';
import WorkoutMutationSync from '@/components/WorkoutMutationSync';
import WorkoutSummaryPrefetch from '@/components/WorkoutSummaryPrefetch';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { ClerkProvider, useAuth } from '@clerk/clerk-expo';
import { tokenCache } from '@clerk/clerk-expo/token-cache';
import { Box, Button, GluestackUIProvider, Text, VStack } from '@gluestack-ui/themed';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { theme } from '../gluestack-theme';

import 'react-native-reanimated';

import { useThemeMode } from '@/hooks/useThemeMode';
import type { ErrorBoundaryProps } from 'expo-router';

WebBrowser.maybeCompleteAuthSession();

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY as string | undefined;
const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL as string | undefined;
const convexClient = new ConvexReactClient(convexUrl ?? '', {
  logger: false,
  unsavedChangesWarning: false,
});

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const rawMessage = String((error as any)?.message || error || '');
  const isConvexQuota = rawMessage.includes('free plan limits') || rawMessage.includes('deployments have been disabled');

  return (
    <Box bg="$backgroundLight0" sx={{ _dark: { bg: '$backgroundDark0' } }} flex={1} px={24} justifyContent="center">
      <VStack space="xl" alignItems="center">
        <Text size="2xl" fontWeight="$bold" color="$textLight0" sx={{ _dark: { color: '$textDark0' } }} textAlign="center">
          {isConvexQuota ? 'Service Temporarily Unavailable' : 'Something went wrong'}
        </Text>
        <Text size="md" color="$textLight300" sx={{ _dark: { color: '$textDark300' } }} textAlign="center">
          {isConvexQuota
            ? 'Backend access is currently disabled due to Convex plan limits. Please try again shortly.'
            : 'Please try again. If the issue continues, restart the app and try once more.'}
        </Text>
        <VStack space="md" w="100%">
          <Button bg="$primary0" sx={{ _dark: { bg: '$textDark0' } }} borderRadius={12} h={52} onPress={retry}>
            <Text color="$backgroundLight0" sx={{ _dark: { color: '$backgroundDark0' } }} fontWeight="$medium">
              Retry
            </Text>
          </Button>
          <Button
            variant="outline"
            borderColor="$borderLight0"
            sx={{ _dark: { borderColor: '$borderDark0' } }}
            borderWidth={1}
            borderRadius={12}
            h={52}
            onPress={() => router.replace('/(tabs)')}
          >
            <Text color="$textLight0" sx={{ _dark: { color: '$textDark0' } }} fontWeight="$medium">
              Go to Home
            </Text>
          </Button>
        </VStack>
      </VStack>
    </Box>
  );
}

export default function RootLayout() {
  return (
    <PreferencesProvider>
      <AppLayout />
    </PreferencesProvider>
  );
}

function AppLayout() {
  const { effectiveColorScheme, isLoaded } = useThemeMode();
  const [loaded] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  if (!loaded || !isLoaded) {
    return null;
  }

  const isDark = effectiveColorScheme === 'dark';
  const headerOptions = {
    headerShown: true,
    headerBackButtonDisplayMode: 'minimal' as const,
    headerStyle: { backgroundColor: isDark ? '#343A40' : '#F8F9FA' },
    headerTintColor: isDark ? '#F8F9FA' : '#212529',
  };

  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <ConvexProviderWithClerk client={convexClient} useAuth={useAuth}>
        <GluestackUIProvider config={theme} colorMode={effectiveColorScheme === 'dark' ? 'dark' : 'light'}>
          <AppToastProvider>
          <ThemeProvider value={effectiveColorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <AuthSync />
            <PushNotificationRegistration />
            <ActiveSessionResume />
            <WorkoutMutationSync />
            <WorkoutSummaryPrefetch />
            <Stack>
              <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
              <Stack.Screen name="+not-found" />
              <Stack.Screen 
                name="sign-in" 
                options={{ 
                  ...headerOptions,
                  title: 'Sign In',
                }} 
              />
              <Stack.Screen 
                name="workouts/[bodyPart]" 
                options={({ route }) => {
                  const bodyPartParam = (route.params as { bodyPart?: string } | undefined)?.bodyPart;
                  const bodyPartTitle =
                    typeof bodyPartParam === 'string' && bodyPartParam.length > 0
                      ? `${bodyPartParam.charAt(0).toUpperCase()}${bodyPartParam.slice(1)} Workouts`
                      : 'Workouts';
                  return {
                    ...headerOptions,
                    title: bodyPartTitle,
                    headerBackTitle: 'Workouts',
                  };
                }}
              />
              <Stack.Screen 
                name="workout-setup/[templateId]" 
                options={{ 
                  ...headerOptions,
                  title: 'Setup',
                  headerBackTitle: '',
                }} 
              />
              <Stack.Screen 
                name="workout/[sessionId]" 
                options={{ 
                  ...headerOptions,
                  title: 'Active Workout',
                  headerBackTitle: '',
                  gestureEnabled: false,
                }} 
              />
              <Stack.Screen
                name="history/index"
                options={{
                  ...headerOptions,
                  title: 'Workout History',
                }}
              />
              <Stack.Screen
                name="history/[sessionId]"
                options={{
                  ...headerOptions,
                  title: 'Workout',
                }}
              />
            </Stack>
            <StatusBar style={effectiveColorScheme === 'dark' ? 'light' : 'dark'} />
          </ThemeProvider>
          </AppToastProvider>
        </GluestackUIProvider>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

function PushNotificationRegistration() {
  usePushNotifications();
  return null;
}
