import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASPECT_LIMITS, type AspectCode } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { cn } from '@/lib/utils';
import { EDITOR_INPUT_CLASS } from '../editor/editorStyles';
import { aspectInputError, aspectPartsOf, aspectPatch, type EditorState } from '../templateEditorModel';

interface ViewProps {
  width: string;
  height: string;
  error: AspectCode | undefined;
  onWidth: (value: string) => void;
  onHeight: (value: string) => void;
}

// The two integers of a custom `global.aspect` "W:H". The rule shown on error is the engine's own verdict
// (aspect_invalid / aspect_out_of_range), worded here and limited by the engine's constants.
export const CustomAspectFieldsView = ({ width, height, error, onWidth, onHeight }: ViewProps) => {
  const { t } = useTranslation('admin');
  const hintId = useId();
  const errorId = useId();
  const describedBy = error ? `${errorId} ${hintId}` : hintId;
  const fieldClass = cn(EDITOR_INPUT_CLASS, 'text-center tabular-nums', error && 'border-[var(--color-warning)]');

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex items-center gap-2">
        <input
          name="aspect-width"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={t('editor.basics.customWidth')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={fieldClass}
          value={width}
          onChange={(e) => {
            onWidth(e.target.value);
          }}
        />
        <span aria-hidden className="text-sm font-semibold text-muted-foreground">
          :
        </span>
        <input
          name="aspect-height"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={t('editor.basics.customHeight')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={fieldClass}
          value={height}
          onChange={(e) => {
            onHeight(e.target.value);
          }}
        />
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        {t('editor.basics.customHint')}
      </p>
      {error && (
        <p id={errorId} role="alert" className="text-xs text-[var(--color-warning)]">
          {t(`editor.basics.aspectError.${error}`, { max: ASPECT_LIMITS.maxTerm })}
        </p>
      )}
    </div>
  );
};

type Draft = { width: string; height: string };

// Saves each valid pair as the user types it; an invalid pair keeps the last valid aspect and shows why.
export const CustomAspectFields = ({
  state,
  patch,
}: {
  state: EditorState;
  patch: (p: Partial<EditorState>) => void;
}) => {
  const [initialWidth, initialHeight] = aspectPartsOf(state);
  const [draft, setDraft] = useState<Draft>({ width: initialWidth, height: initialHeight });
  const [seen, setSeen] = useState(state.aspect);

  // The aspect changed from outside (an agent, an import, a format pick and back): show it.
  if (state.aspect !== seen) {
    setSeen(state.aspect);
    setDraft({ width: initialWidth, height: initialHeight });
  }

  const error = aspectInputError(draft.width, draft.height);

  const edit = (next: Draft) => {
    setDraft(next);

    if (aspectInputError(next.width, next.height)) return;

    const saved = aspectPatch(next.width, next.height);

    setSeen(saved.aspect);
    patch(saved);
  };

  return (
    <CustomAspectFieldsView
      width={draft.width}
      height={draft.height}
      error={error?.code}
      onWidth={(width) => {
        edit({ ...draft, width });
      }}
      onHeight={(height) => {
        edit({ ...draft, height });
      }}
    />
  );
};
