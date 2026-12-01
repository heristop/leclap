import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { CustomAspectFields, clearAspectDraft } from './custom-aspect-field';
import { DefaultTransitionField } from '../editor/default-transition-field';
import { EDITOR_INPUT_CLASS } from '../editor/editorStyles';
import { SegmentedControl } from '../editor/controls';
import {
  formatOf,
  aspectPartsOf,
  aspectPatch,
  formatPatch,
  resolutionOf,
  selectableResolutions,
  type EditorState,
  type FrameFormat,
} from '../templateEditorModel';

// Name, format and export resolution, laid out for the narrow shell panel. Each format option carries a tiny
// frame glyph (aspect drawn with a border) so the ratios read at a glance; the short name below keeps the
// ratio from being an unlabeled number. The four non-base formats fall back to a base geometry in the model.
const FORMATS: ReadonlyArray<{ value: FrameFormat; ratio: string; nameKey: string; glyphCls: string }> = [
  { value: 'landscape', ratio: '16:9', nameKey: 'editor.basics.landscapeShort', glyphCls: 'h-2.5 w-4' },
  { value: 'portrait', ratio: '9:16', nameKey: 'editor.basics.portraitShort', glyphCls: 'h-4 w-2.5' },
  { value: 'square', ratio: '1:1', nameKey: 'editor.basics.squareShort', glyphCls: 'h-3.5 w-3.5' },
  { value: 'feed', ratio: '4:5', nameKey: 'editor.basics.feedShort', glyphCls: 'h-4 w-[0.8rem]' },
  { value: 'classic', ratio: '4:3', nameKey: 'editor.basics.classicShort', glyphCls: 'h-3 w-4' },
  { value: 'cinema', ratio: '21:9', nameKey: 'editor.basics.cinemaShort', glyphCls: 'h-2 w-5' },
  { value: 'tall', ratio: '2:3', nameKey: 'editor.basics.tallShort', glyphCls: 'h-4 w-[0.67rem]' },
];

// What each added format is for, shown under the picker while it is the one chosen.
const FORMAT_HINT: Partial<Record<FrameFormat, string>> = {
  feed: 'editor.basics.feedHint',
  classic: 'editor.basics.classicHint',
  cinema: 'editor.basics.cinemaHint',
  tall: 'editor.basics.tallHint',
};

const TILE_CLASS =
  'tap flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40';
const TILE_ON = 'border-brand-500 bg-brand-500/10 text-foreground';
const TILE_OFF = 'border-foreground/15 bg-surface-inset text-muted-foreground hover:border-foreground/30';

// The browser refuses 4K (resolution_unsupported), so only what it renders is offered.
const RESOLUTIONS = selectableResolutions('browser');

// An imported template carries the frame its content is written for beside its aspect; a new ratio or format
// lays that content out again, so say so while it still can be kept.
const AuthoredNote = ({ base }: { base: string | undefined }) => {
  const { t } = useTranslation('admin');

  if (!base) return null;

  return (
    <p className="mt-1.5 text-xs text-muted-foreground">
      {t('editor.basics.authoredNote', { frame: t(`editor.basics.${base}Short`, { defaultValue: base }) })}
    </p>
  );
};

export const BasicsPanel = ({ state, patch }: { state: EditorState; patch: (p: Partial<EditorState>) => void }) => {
  const { t } = useTranslation('admin');
  const nameId = useId();
  const hintId = useId();
  const format = formatOf(state);
  const custom = state.aspect !== undefined;
  // Set when Custom is picked in this panel (not when a template opens with one), to put the cursor in W.
  const [pickedCustom, setPickedCustom] = useState(false);
  const hintKey = FORMAT_HINT[format];

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor={nameId}
          className="mb-1 block text-xs font-semibold uppercase tracking-widest text-gray-500 dark:text-gray-400"
        >
          {t('shell.nameLabel')}
        </label>
        <input
          id={nameId}
          className={EDITOR_INPUT_CLASS}
          value={state.name}
          placeholder={t('editor.basics.namePlaceholder')}
          onChange={(e) => {
            patch({ name: e.target.value });
          }}
        />
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-gray-500 dark:text-gray-400">
          {t('editor.basics.orientation')}
        </span>
        <div
          role="radiogroup"
          aria-label={t('editor.basics.orientation')}
          aria-describedby={hintKey && !custom ? hintId : undefined}
          className="grid grid-cols-4 gap-2"
        >
          {FORMATS.map((option) => {
            const active = format === option.value && !custom;

            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setPickedCustom(false);
                  clearAspectDraft(state.id);
                  patch(formatPatch(state, option.value));
                }}
                className={cn(TILE_CLASS, active ? TILE_ON : TILE_OFF)}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className={cn(
                      'shrink-0 rounded-[3px] border-2 border-current',
                      option.glyphCls,
                      active ? 'opacity-90' : 'opacity-50'
                    )}
                  />
                  <span className="text-xs font-semibold tabular-nums">{option.ratio}</span>
                </span>
                <span className="text-[0.65rem] font-medium">{t(option.nameKey)}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="radio"
            aria-checked={custom}
            onClick={() => {
              if (custom) return;

              const [width, height] = aspectPartsOf(state);

              setPickedCustom(true);
              clearAspectDraft(state.id);
              patch(aspectPatch(width, height));
            }}
            className={cn(TILE_CLASS, custom ? TILE_ON : TILE_OFF)}
          >
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={cn(
                  'h-3 w-4 shrink-0 rounded-[3px] border-2 border-dashed border-current',
                  custom ? 'opacity-90' : 'opacity-50'
                )}
              />
              <span className="text-xs font-semibold tabular-nums">{custom ? state.aspect : 'W:H'}</span>
            </span>
            <span className="text-[0.65rem] font-medium">{t('editor.basics.customShort')}</span>
          </button>
        </div>
        {custom && <AuthoredNote base={state.authoredBase} />}
        {custom && <CustomAspectFields state={state} patch={patch} autoFocus={pickedCustom} />}
        {hintKey && !custom && (
          <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
            {t(hintKey)}
          </p>
        )}
      </div>
      <div>
        <SegmentedControl
          label={t('editor.basics.resolution')}
          value={resolutionOf(state)}
          options={RESOLUTIONS.map((value) => ({ value, label: value }))}
          onChange={(resolution) => {
            patch({ resolution });
          }}
        />
        <p className="mt-1.5 text-xs text-muted-foreground">{t('editor.basics.resolutionHint')}</p>
      </div>
      {/* Template-wide default transition (global.transition): what every boundary without its
          own chip renders with. Kept in Basics so it's set once, next to name + orientation. */}
      <DefaultTransitionField
        value={state.defaultTransition}
        onChange={(defaultTransition) => {
          patch({ defaultTransition });
        }}
      />
    </div>
  );
};
