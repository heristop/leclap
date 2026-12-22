import React from 'react';
import { View, Text, ActivityIndicator, StatusBar } from 'react-native';
import Button from '@/src/components/ui/Button';
import { useTranslation } from 'react-i18next';
import { colors } from '@/src/styles/theme';
import { styles } from './previewStyles';

/** Full-screen loading state while the project is being fetched. */
export function PreviewLoading() {
  const { t } = useTranslation('preview');

  return (
    <View style={styles.centerContainer}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.loadingText}>{t('loading')}</Text>
    </View>
  );
}

/** Error state with a back affordance. */
export function PreviewError({ message, onBack }: { message: string; onBack: () => void }) {
  const { t } = useTranslation('common');

  return (
    <View style={styles.centerContainer}>
      <Text style={styles.errorText}>{message}</Text>
      <Button variant="secondary" size="medium" icon="arrow-left" onPress={onBack}>
        {t('actions.back')}
      </Button>
    </View>
  );
}

function VideoNotAvailable({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation('preview');

  return (
    <View style={styles.centerContainer}>
      <Text style={styles.errorText}>{t('notAvailable')}</Text>
      <Button variant="secondary" size="medium" icon="arrow-left" onPress={onBack}>
        {t('actions.back', { ns: 'common' })}
      </Button>
    </View>
  );
}

/** Full-screen state shown when there is no video URI to play. */
export function PreviewNoVideo({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.fullscreenContainer}>
      <StatusBar hidden translucent backgroundColor="transparent" />
      <VideoNotAvailable onBack={onBack} />
    </View>
  );
}
