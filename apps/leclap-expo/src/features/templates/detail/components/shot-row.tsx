import { View, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/ui/Icon';
import type { Section, Project, Template } from '@/src/types';
import { resolveTranslation, resolveVariables } from '@/src/utils/i18nText';
import { colors } from '@/src/styles/theme';
import { PressableScale } from '@/src/components/kinetic/pressable-scale';
import {
  clipLeftOut,
  clipOptional,
  clipRecorded,
  isSectionCompleted,
} from '@/src/features/templates/detail/section-status';
import { getSectionIcon } from '@/src/features/templates/detail/section-icons';
import { KeyframeDot } from '@/src/features/templates/detail/components/keyframe-dot';
import { styles } from '@/src/features/templates/detail/detail.styles';

interface ShotRowProps {
  section: Section;
  project: Project;
  template: Template;
  index: number; // 1-based shot number
  vars: Record<string, string | string[]>;
  onPress: () => void;
  onPreview: () => void;
}

const pad = (n: number): string => String(n).padStart(2, '0');

// An optional clip (gated on an on/off part) is tagged: "Optional" while the render keeps it, "Left out" once its
// part resolves off, as answered or because none of its clips is filmed, matching the part's switch.
function OptionalTag({ label, leftOut }: { label: string; leftOut: boolean }) {
  return (
    <View style={[styles.shotTag, leftOut && styles.shotTagMuted]}>
      <Text style={[styles.shotTagText, leftOut && styles.shotTagTextMuted]}>{label}</Text>
    </View>
  );
}

function optionalState(section: Section, template: Template, project: Project) {
  const optional = section.type === 'project_video' && clipOptional(template, section.name);

  return { optional, leftOut: optional && clipLeftOut(template, section.name, project) };
}

// A left-out clip counts as done without footage, so the preview chip asks for the clip itself.
const recorded = (section: Section, project: Project): boolean =>
  (section.type === 'project_video' || section.type === 'picture') && clipRecorded(project, section.name);

// One shot in the list: a keyframe status dot on the filmstrip spine, the shot number + interpolated
// title/description, and — for a recorded clip/picture — a monitor "clip loaded" chip that previews it.
export function ShotRow({ section, project, template, index, vars, onPress, onPreview }: ShotRowProps) {
  const { t, i18n } = useTranslation('detail');
  const completed = isSectionCompleted(section, project, template);
  const { optional, leftOut } = optionalState(section, template, project);
  const title = resolveVariables(resolveTranslation(section.title, i18n.language) ?? section.name, vars);
  const descriptionText = resolveTranslation(section.description, i18n.language);
  const description = descriptionText ? resolveVariables(descriptionText, vars) : '';
  const hasClip = recorded(section, project);
  const tag = optional ? t(leftOut ? 'shot.leftOut' : 'shot.optional') : '';

  return (
    <View style={styles.shotRow}>
      <PressableScale
        style={styles.shotBodyPress}
        onPress={onPress}
        accessibilityLabel={tag ? `${title}, ${tag}` : title}
      >
        <View style={styles.rail}>
          <KeyframeDot done={completed} />
        </View>
        <View style={styles.shotBody}>
          <View style={styles.shotHeadline}>
            <Text style={styles.shotIndex}>{pad(index)}</Text>
            <Icon name={getSectionIcon(section)} size={15} color={colors.textSecondary} />
            <Text style={styles.shotTitle} numberOfLines={1}>
              {title}
            </Text>
            {tag ? <OptionalTag label={tag} leftOut={leftOut} /> : null}
          </View>
          {description ? (
            <Text style={styles.shotDesc} numberOfLines={1}>
              {description}
            </Text>
          ) : null}
        </View>
      </PressableScale>

      {hasClip ? (
        <PressableScale style={styles.thumbChip} onPress={onPreview} accessibilityLabel={t('preview')}>
          <Icon name="play" size={18} color={colors.primary} />
        </PressableScale>
      ) : null}
    </View>
  );
}

export default ShotRow;
