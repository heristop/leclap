import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import { Icon, type IconName } from '@/src/components/ui/Icon';
import { useTranslation } from 'react-i18next';
import { colors } from '@/src/styles/theme';
import { styles } from './previewStyles';

function ToolButton({
  icon,
  label,
  active,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      style={styles.toolButton}
      onPress={onPress}
      scaleTo={0.9}
      haptic="selection"
    >
      <Icon name={icon} active={active} size={24} color={active ? colors.accent : colors.surface} />
      <Text style={[styles.toolButtonText, active && { color: colors.accent }]}>{label}</Text>
    </PressableScale>
  );
}

interface PreviewToolbarProps {
  saving: boolean;
  canEdit: boolean;
  trimActive: boolean;
  cropActive: boolean;
  onExport?: () => void;
  onDone: () => void;
  onTrim: () => void;
  onCrop: () => void;
  onRetake: () => void;
  /** A recorded video step: offers the on-device captions editor. */
  canCaption?: boolean;
  captionsActive?: boolean;
  onCaptions?: () => void;
}

/** Recorded clips offer editing; finished outputs offer export. */
export function PreviewToolbar({
  saving,
  canEdit,
  trimActive,
  cropActive,
  onExport,
  onDone,
  onTrim,
  onCrop,
  onRetake,
  canCaption,
  captionsActive,
  onCaptions,
}: PreviewToolbarProps) {
  const { t } = useTranslation('preview');

  return (
    <>
      <PressableScale
        style={styles.closeButton}
        onPress={onDone}
        scaleTo={0.9}
        haptic="medium"
        disabled={saving}
        accessibilityLabel={t('toolbar.saveAndClose')}
      >
        {saving ? (
          <ActivityIndicator color={colors.textStrong} />
        ) : (
          <Icon name="check" size={32} color={colors.textStrong} />
        )}
      </PressableScale>

      <View style={styles.toolbar}>
        {onExport && <ToolButton icon="share" label={t('export.title')} onPress={onExport} />}
        {canEdit && <ToolButton icon="scissors" label={t('toolbar.trim')} active={trimActive} onPress={onTrim} />}
        {canEdit && <ToolButton icon="crop" label={t('toolbar.crop')} active={cropActive} onPress={onCrop} />}
        {canCaption && onCaptions && (
          <ToolButton
            icon="message-square-more"
            label={t('toolbar.captions')}
            active={captionsActive}
            onPress={onCaptions}
          />
        )}
        {canEdit && <ToolButton icon="refresh-cw" label={t('toolbar.retake')} onPress={onRetake} />}
      </View>
    </>
  );
}
