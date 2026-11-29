// The options of a retro look (vhs, vhs-tracking, super-8, old-film) under the look picker. Every control is
// generated from the engine schema (retroLookFields in the creative kit): amounts become sliders, enums
// segmented controls, booleans checkboxes; each starts at the value the bare preset uses
// (RETRO_LOOK_DEFAULTS) and can go back to it. A strength slider scales the whole look. Writes
// EditorSection.lookTune (or EditorState.globalLookTune); renders nothing for a look without options.
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { RETRO_LOOK_DEFAULTS } from 'ffmpeg-video-composer/src/schemas/retro-look.schemas.ts';
import { Checkbox } from '@/presentation/components/ui';
import {
  isTunableLook,
  lookOptionValue,
  retroLookFields,
  withLookOption,
  type LookTune,
  type ParamField,
} from '../templateEditorModel';
import { RangeSlider, SegmentedControl } from './controls';

interface RetroLookPanelProps {
  preset: string | undefined;
  tune: LookTune | undefined;
  onChange: (tune: LookTune | undefined) => void;
}

const optionLabel = (t: TFunction<'admin'>, key: string) => t(`look.option.${key}`, { defaultValue: key });

const valueLabel = (t: TFunction<'admin'>, value: string) => t(`look.optionValue.${value}`, { defaultValue: value });

export const RetroLookPanel = ({ preset, tune, onChange }: RetroLookPanelProps) => {
  const { t } = useTranslation('admin');

  if (!isTunableLook(preset)) return null;

  const defaults = RETRO_LOOK_DEFAULTS[preset];
  const options = tune?.options ?? {};
  const set = (key: string, value: unknown) => {
    // Back at the preset's own value: drop it, so the descriptor stays a bare preset when nothing is tuned.
    onChange(withLookOption(tune, key, value === defaults[key] ? undefined : value));
  };

  return (
    <div className="space-y-3 rounded-xl border border-foreground/10 p-3">
      <span className="block text-xs font-semibold uppercase tracking-widest text-gray-400">{t('look.tune')}</span>
      <RangeSlider
        label={t('look.strength')}
        value={tune?.strength ?? 1}
        min={0}
        max={1}
        step={0.05}
        resetTo={1}
        format={(value) => `${Math.round(value * 100)}%`}
        onChange={(value) => {
          onChange(withLookOption(tune, 'strength', value === 1 ? undefined : value));
        }}
      />
      {retroLookFields(preset).map((field) => (
        <OptionControl
          key={field.key}
          field={field}
          value={options[field.key] ?? defaults[field.key]}
          fallback={defaults[field.key]}
          t={t}
          set={set}
        />
      ))}
    </div>
  );
};

interface OptionControlProps {
  field: ParamField;
  value: unknown;
  fallback: unknown;
  t: TFunction<'admin'>;
  set: (key: string, value: unknown) => void;
}

const OptionControl = ({ field, value, fallback, t, set }: OptionControlProps) => {
  const label = optionLabel(t, field.key);

  if (field.kind === 'number') {
    return (
      <RangeSlider
        label={label}
        value={Number(value)}
        min={field.min ?? 0}
        max={field.max ?? 1}
        step={0.05}
        resetTo={Number(fallback)}
        format={(next) => next.toFixed(2)}
        onChange={(next) => {
          set(field.key, next);
        }}
      />
    );
  }

  if (field.kind === 'enum') {
    return (
      <SegmentedControl
        label={label}
        value={String(value)}
        options={field.options.map((option) => ({ value: option, label: valueLabel(t, option) }))}
        onChange={(next) => {
          set(field.key, lookOptionValue(next));
        }}
      />
    );
  }

  return (
    <label className="flex w-fit cursor-pointer select-none items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
      <Checkbox
        checked={value === true}
        onCheckedChange={(checked) => {
          set(field.key, checked === true);
        }}
      />
      {label}
    </label>
  );
};
