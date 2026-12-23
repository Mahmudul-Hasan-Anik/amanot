import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../theme/colors';
import { useLanguage } from '../i18n/useLanguage';

interface CustomKeypadProps {
  onPressDigit: (digit: string) => void;
  onPressBackspace: () => void;
  onPressBiometric?: () => void;
  showBiometric?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

export const CustomKeypad: React.FC<CustomKeypadProps> = ({
  onPressDigit,
  onPressBackspace,
  onPressBiometric,
  showBiometric = true,
  compact = false,
  disabled = false,
}) => {
  const { formatNum, l } = useLanguage();
  const keyStyle = ({ pressed }: { pressed: boolean }) => [
    styles.key,
    compact && styles.smallKey,
    pressed && styles.pressed,
  ];
  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <View style={[styles.container, disabled && { opacity: 0.45 }]}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((digit) => (
            <Pressable
              key={digit}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={formatNum(digit)}
              accessibilityState={{ disabled }}
              style={keyStyle}
              onPress={() => onPressDigit(digit)}
            >
              <Text style={styles.digitText}>{formatNum(digit)}</Text>
            </Pressable>
          ))}
        </View>
      ))}

      {/* Row 4: Biometric, 0, Backspace */}
      <View style={styles.row}>
        {showBiometric ? (
          <Pressable
            style={({ pressed }) => [keyStyle({ pressed }), styles.biometricKey]}
            onPress={onPressBiometric}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={l('Biometric unlock', 'বায়োমেট্রিক আনলক')}
            accessibilityState={{ disabled }}
          >
            <Ionicons name="finger-print" size={28} color={colors.primary} />
          </Pressable>
        ) : (
          <View style={styles.emptyKey} />
        )}

        <Pressable
          style={keyStyle}
          onPress={() => onPressDigit('0')}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={formatNum('0')}
          accessibilityState={{ disabled }}
        >
          <Text style={styles.digitText}>{formatNum('0')}</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.key, styles.erase, compact && styles.smallKey, pressed && styles.pressed]}
          onPress={onPressBackspace}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={l('Delete digit', 'সংখ্যা মুছুন')}
          accessibilityState={{ disabled }}
        >
          <Ionicons name="backspace-outline" size={26} color={colors.primary} />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    gap: 13,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 342,
    gap: 12,
  },
  key: {
    flex: 1,
    height: 60,
    borderRadius: 9999,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  smallKey: { height: 49 },
  erase: { backgroundColor: 'transparent', shadowOpacity: 0, elevation: 0 },
  pressed: { backgroundColor: colors.primarySoft, transform: [{ scale: 0.96 }] },
  biometricKey: {
    backgroundColor: colors.primarySoft,
  },
  emptyKey: {
    flex: 1,
  },
  digitText: {
    fontFamily: 'HindSiliguri-Medium',
    fontSize: 23,
    color: colors.text,
  },
});
