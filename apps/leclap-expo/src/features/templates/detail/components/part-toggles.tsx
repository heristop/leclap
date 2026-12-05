import { View, Text, Switch, Pressable } from 'react-native';
import { useTranslation } from 'react-i18next';
import { toggleGates, TOGGLE_OFF, TOGGLE_ON } from '@leclap/creative-kit/editor';
import type { TemplateField } from 'ffmpeg-video-composer/src/schemas/fields.schemas.ts';
import type { Template, Project } from '@/src/types';
import { resolveTranslation } from '@/src/utils/i18nText';
import { colors } from '@/src/styles/theme';
import { forcedToggles } from '@/src/features/templates/detail/section-status';
import { styles } from '@/src/features/templates/detail/detail.styles';

interface PartTogglesProps {
  template: Template;
  project: Project;
  onChange: (field: string, value: string) => void;
}

type KitDescriptor = Parameters<typeof toggleGates>[0];

// The answer the render reads: a blank answer means the field's default (a toggle always declares one, see the
// kit's isToggleField), and the part is in only when that reads `on`.
function toggleOn(field: TemplateField, answer: string | undefined): boolean {
  const given = answer?.trim() ? answer : undefined;

  return (given ?? field.default) === TOGGLE_ON;
}

const answerOf = (project: Project, name: string): string | undefined => {
  const answer = project.formData[name];

  return typeof answer === 'string' ? answer : undefined;
};

interface PartRowProps {
  field: TemplateField;
  answer: string | undefined;
  forcedOff: boolean;
  onChange: (field: string, value: string) => void;
}

// One part: the template's own label ("Include round 3") beside the switch, its state in a quiet line under it.
// The whole row is the press target (well past 44pt) and the one switch element VoiceOver/TalkBack meet: it carries
// the label and the state (accessibilityState), the hint only the cue; the text and the Switch inside are hidden
// from them and take no touch. A toggle forced off (none of its optional clips filmed) shows off and is not
// pressable, with the reason, as the web does: a switch that cannot take effect does not pretend to.
function PartRow({ field, answer, forcedOff, onChange }: PartRowProps) {
  const { t, i18n } = useTranslation('detail');
  const label = resolveTranslation(field.label, i18n.language) ?? field.name;
  const on = !forcedOff && toggleOn(field, answer);
  const state = on ? t('parts.on') : t('parts.off');
  const cue = forcedOff ? t('parts.needsClip') : '';

  return (
    <Pressable
      style={styles.partRow}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={cue || undefined}
      accessibilityState={{ checked: on, disabled: forcedOff }}
      disabled={forcedOff}
      onPress={() => {
        onChange(field.name, on ? TOGGLE_OFF : TOGGLE_ON);
      }}
    >
      <View style={styles.partText} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={styles.partLabel}>{label}</Text>
        <Text style={styles.partState}>{state}</Text>
        {cue ? <Text style={styles.partCue}>{cue}</Text> : null}
      </View>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch
          value={on}
          disabled={forcedOff}
          trackColor={{ true: colors.primary, false: colors.divider }}
          ios_backgroundColor={colors.divider}
          thumbColor={colors.surfaceRaised}
        />
      </View>
    </Pressable>
  );
}

// The template's on/off parts (a round, an end card, a logo sting), one switch each, above the shots. Nothing
// renders for a template without any.
export function PartToggles({ template, project, onChange }: PartTogglesProps) {
  const { t } = useTranslation('detail');
  const gates = toggleGates((template.authored ?? template.content) as unknown as KitDescriptor);

  if (gates.length === 0) return null;

  const forced = forcedToggles(template, project);

  return (
    <View style={styles.parts}>
      <Text style={styles.partsTitle} accessibilityRole="header">
        {t('parts.title')}
      </Text>
      <View style={styles.partsCard}>
        {gates.map(({ field }, i) => (
          <View key={field.name} style={i > 0 ? styles.partDivider : undefined}>
            <PartRow
              field={field}
              answer={answerOf(project, field.name)}
              forcedOff={forced.has(field.name)}
              onChange={onChange}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

export default PartToggles;
