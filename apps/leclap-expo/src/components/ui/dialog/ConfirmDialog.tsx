import React, { useState, useEffect } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, Animated, Dimensions } from 'react-native';
import { Icon, type IconName } from '@/src/components/ui/Icon';
import { colors, spacing, typography } from '@/src/styles/theme';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmIconName?: IconName;
  confirmType?: 'danger' | 'success' | 'warning' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}

function getButtonColor(confirmType: ConfirmDialogProps['confirmType']): string {
  switch (confirmType) {
    case 'danger':
      return colors.errorDeep;
    case 'success':
      return colors.successDeep;
    case 'warning':
      return colors.warningDeep;
    default:
      return colors.primaryDeep;
  }
}

export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  confirmIconName = 'check',
  confirmType = 'danger',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [showModal, setShowModal] = useState(visible);
  const [scaleAnim] = useState(() => new Animated.Value(0.9));
  const [opacityAnim] = useState(() => new Animated.Value(0));

  // Derive the mounted flag during render (not in an effect) so the Modal opens as soon as `visible`
  // flips on; the effect below only clears it once the hide animation has finished.
  if (visible && !showModal) {
    setShowModal(true);
  }

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 60,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();

      return;
    }

    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 0.9,
        friction: 8,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setShowModal(false);
    });
  }, [visible, scaleAnim, opacityAnim]);

  if (!visible && !showModal) return null;

  return (
    <Modal transparent visible={showModal} animationType="none" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <Animated.View
          style={[
            styles.container,
            {
              opacity: opacityAnim,
              transform: [{ scale: scaleAnim }],
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
          </View>

          <View style={styles.content}>
            <Text style={styles.message}>{message}</Text>
          </View>

          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.button, styles.cancelButton]}
              onPress={onCancel}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={cancelText}
            >
              <Text style={styles.cancelText}>{cancelText}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.button, styles.confirmButton, { backgroundColor: getButtonColor(confirmType) }]}
              onPress={onConfirm}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={confirmText}
            >
              <Icon name={confirmIconName} size={16} color={colors.onPrimary} style={styles.icon} />
              <Text style={styles.confirmText}>{confirmText}</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    width: width * 0.85,
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  header: {
    padding: spacing.m,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  title: {
    ...typography.subtitle,
    textAlign: 'center',
    color: colors.text,
  },
  content: {
    padding: spacing.m,
    paddingTop: spacing.l,
    paddingBottom: spacing.l,
  },
  message: {
    ...typography.body,
    textAlign: 'center',
    color: colors.textSecondary,
  },
  buttonContainer: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  button: {
    flex: 1,
    paddingVertical: spacing.m,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  // Both buttons carry the same white label; their fills are deep enough to hold it at 4.5:1 (contrast.test.ts).
  cancelButton: {
    backgroundColor: colors.textSecondary,
  },
  confirmButton: {
    backgroundColor: colors.errorDeep,
  },
  cancelText: {
    ...typography.button,
    color: colors.onPrimary,
  },
  confirmText: {
    ...typography.button,
    color: colors.onPrimary,
  },
  icon: {
    marginRight: spacing.xs,
  },
});
