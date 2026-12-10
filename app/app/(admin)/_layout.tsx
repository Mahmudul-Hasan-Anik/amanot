import React from 'react';
import { Redirect, Stack, useSegments } from 'expo-router';
import { colors } from '../../src/theme/colors';
import { View } from 'react-native';
import { SessionGuard } from '../../src/components/SessionGuard';
import { SyncStatus } from '../../src/components/SyncStatus';
import { useAuthStore } from '../../src/features/auth/authStore';

const entryRoutes = ['(tabs)/new', 'member/new', 'deposit/new', 'expense/new', 'fund/new', 'investment/new', 'collect'];

export default function AdminLayout() {
  const viewer = useAuthStore(s => s.actualRole === 'committee_viewer');
  const route = useSegments().slice(1).join('/');
  if (viewer && entryRoutes.includes(route)) return <Redirect href="/(admin)/(tabs)" />;
  return (
    <SessionGuard staff><View style={{flex:1, width:'100%', maxWidth:1100, alignSelf:'center'}}><SyncStatus /><Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="member/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="member/new" options={{ headerShown: false }} />
      <Stack.Screen name="deposit/new" options={{ headerShown: false }} />
      <Stack.Screen name="receipt/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="due" options={{ headerShown: false }} />
      <Stack.Screen name="reminder" options={{ headerShown: false }} />
      <Stack.Screen name="project/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="finance" options={{ headerShown: false }} />
      <Stack.Screen name="expense/new" options={{ headerShown: false }} />
      <Stack.Screen name="approvals" options={{ headerShown: false }} />
      <Stack.Screen name="analytics" options={{ headerShown: false }} />
      <Stack.Screen name="reports" options={{ headerShown: false }} />
      <Stack.Screen name="statement" options={{ headerShown: false }} />
      <Stack.Screen name="distribution" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="somiti" options={{ headerShown: false }} />
      <Stack.Screen name="audit" options={{ headerShown: false }} />
      <Stack.Screen name="notices" options={{ headerShown: false }} />
      <Stack.Screen name="roles" options={{ headerShown: false }} />
    </Stack></View></SessionGuard>
  );
}
