import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../../../src/theme/colors';
import { typography } from '../../../src/theme/typography';
import { useLanguage } from '../../../src/i18n/useLanguage';
import { NewEntrySheet } from '../../../src/components/NewEntrySheet';
import { useAuthStore } from '../../../src/features/auth/authStore';

type IconName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IconName, inactive: IconName) {
  return ({ focused, color }: { focused: boolean; color: ColorValue }) => (
    <Ionicons name={focused ? active : inactive} size={22} color={color} accessible={false} />
  );
}

export default function TabLayout() {
  const { l } = useLanguage();
  const viewer = useAuthStore(s => s.actualRole === 'committee_viewer');
  const bottomPadding = Math.max(useSafeAreaInsets().bottom, 8);
  const [sheet, setSheet] = useState(false);
  const newEntryLabel = l('New entry', 'নতুন এন্ট্রি');

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarLabelPosition: 'below-icon',
          tabBarStyle: [styles.bar, { height: 62 + bottomPadding, paddingBottom: bottomPadding }],
          tabBarLabelStyle: styles.label,
          tabBarButton: ({ children, style, onPress, onLongPress, accessibilityLabel, accessibilityState, 'aria-selected': ariaSelected, testID }) => {
            const selected = ariaSelected ?? accessibilityState?.selected ?? false;
            return (
              <Pressable
                style={[style, styles.slot]}
                onPress={onPress}
                onLongPress={onLongPress}
                accessibilityRole="tab"
                accessibilityLabel={accessibilityLabel}
                accessibilityState={{ ...accessibilityState, selected }}
                aria-selected={selected}
                testID={testID}
              >
                {({ pressed }) => (
                  <View style={[styles.tile, selected && styles.selected, pressed && styles.pressed]}>
                    {children}
                  </View>
                )}
              </Pressable>
            );
          },
        }}
      >
        <Tabs.Screen name="index" options={{ title: l('Home', 'হোম'), tabBarIcon: tabIcon('home', 'home-outline') }} />
        <Tabs.Screen name="members" options={{ title: l('Members', 'সদস্য'), tabBarIcon: tabIcon('people', 'people-outline') }} />
        <Tabs.Screen name="collection" options={{ href: null }} />
        <Tabs.Screen
          name="new"
          options={viewer ? { href: null } : {
            title: l('New', 'নতুন'),
            tabBarAccessibilityLabel: newEntryLabel,
            tabBarButton: ({ style }) => (
              <Pressable
                style={[style, styles.slot]}
                onPress={() => setSheet(true)}
                accessibilityRole="button"
                accessibilityLabel={newEntryLabel}
                testID="tab-new-entry"
              >
                {({ pressed }) => (
                  <View style={[styles.tile, pressed && styles.pressed]}>
                    <View style={styles.plus}>
                      <Ionicons name="add" size={24} color={colors.textWhite} accessible={false} />
                    </View>
                    <Text numberOfLines={1} style={[styles.label, styles.newLabel]}>{newEntryLabel}</Text>
                  </View>
                )}
              </Pressable>
            ),
          }}
        />
        <Tabs.Screen name="projects" options={{ title: l('Investments', 'বিনিয়োগ'), tabBarIcon: tabIcon('briefcase', 'briefcase-outline') }} />
        <Tabs.Screen name="more" options={{ title: l('More', 'আরও'), tabBarIcon: tabIcon('grid', 'grid-outline') }} />
      </Tabs>
      {!viewer && <NewEntrySheet visible={sheet} onClose={() => setSheet(false)} />}
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.borderLight,
    borderTopWidth: 1,
    paddingTop: 6,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 3,
  },
  tile: {
    width: '100%',
    maxWidth: 124,
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  selected: { backgroundColor: colors.primarySoft },
  pressed: { opacity: 0.7 },
  plus: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: typography.size.caption,
    lineHeight: typography.lineHeight.caption,
  },
  newLabel: { color: colors.primary },
});
