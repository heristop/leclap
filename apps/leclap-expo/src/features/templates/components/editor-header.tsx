// The template editor's top bar: close on the left, history and file actions on the right. Every
// control is a 44 pt-plus PressableScale with a selection haptic on press-in (the web ToolDock's icon
// buttons); undo and redo dim to 0.5 when there is nothing to step through.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/ui/Icon';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import { colors, spacing } from '@/src/styles/theme';

interface EditorHeaderProps {
  t: TFunction<'editor'>;
  canUndo: boolean;
  canRedo: boolean;
  onClose: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onImport: () => void;
  onExport: () => void;
}

export const EditorHeader = ({
  t,
  canUndo,
  canRedo,
  onClose,
  onUndo,
  onRedo,
  onImport,
  onExport,
}: EditorHeaderProps) => (
  <View style={styles.header}>
    <PressableScale
      testID="close-editor"
      onPress={onClose}
      scaleTo={0.9}
      haptic="selection"
      style={styles.iconBtn}
      accessibilityLabel={t('header.back')}
    >
      <Icon name="x" size={26} color={colors.text} />
    </PressableScale>
    <View style={styles.headerSpacer} />
    <View style={styles.actions}>
      <PressableScale
        onPress={onUndo}
        disabled={!canUndo}
        scaleTo={0.9}
        haptic="selection"
        accessibilityLabel={t('header.undo')}
        style={styles.actionBtn}
      >
        <Icon name="undo-2" size={20} color={colors.text} />
      </PressableScale>
      <PressableScale
        onPress={onRedo}
        disabled={!canRedo}
        scaleTo={0.9}
        haptic="selection"
        accessibilityLabel={t('header.redo')}
        style={styles.actionBtn}
      >
        <Icon name="redo-2" size={20} color={colors.text} />
      </PressableScale>
      <PressableScale
        onPress={onImport}
        scaleTo={0.9}
        haptic="selection"
        accessibilityLabel={t('header.import')}
        style={styles.actionBtn}
      >
        <Icon name="download" size={20} color={colors.text} />
      </PressableScale>
      <PressableScale
        onPress={onExport}
        scaleTo={0.9}
        haptic="selection"
        accessibilityLabel={t('header.export')}
        style={styles.actionBtn}
      >
        <Icon name="share" size={20} color={colors.text} />
      </PressableScale>
    </View>
  </View>
);

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.m,
    paddingTop: spacing.s,
    paddingBottom: spacing.s,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerSpacer: { flex: 1 },
  iconBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
