import { useId, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ASPECT_LIMITS, type AspectCode } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { cn } from '@/lib/utils';
import { EDITOR_INPUT_CLASS } from '../editor/editorStyles';
import {
  aspectInputError,
  aspectPartsOf,
  commitAspectDraft,
  createAspectDraftStore,
  type AspectDraft,
  type EditorState,
} from '../templateEditorModel';

interface ViewProps {
  width: string;
  height: string;
  error: AspectCode | undefined;
  onWidth: (value: string) => void;
  onHeight: (value: string) => void;
  // Saves the pair: on blur or Enter, never per keystroke.
  onCommit?: () => void;
  autoFocus?: boolean;
}

// Focusing a field selects its number, so typing replaces it (appending to "16" would make "316").
const selectAll = (e: FocusEvent<HTMLInputElement>) => {
  e.target.select();
};

const commitOnEnter = (onCommit: (() => void) | undefined) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') onCommit?.();
};

// The two integers of a custom `global.aspect` "W:H". The rule shown on error is the engine's own verdict
// (aspect_invalid / aspect_out_of_range), worded here and limited by the engine's constants.
export const CustomAspectFieldsView = ({ width, height, error, onWidth, onHeight, onCommit, autoFocus }: ViewProps) => {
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
          autoFocus={autoFocus}
          onFocus={selectAll}
          onChange={(e) => {
            onWidth(e.target.value);
          }}
          onBlur={onCommit}
          onKeyDown={commitOnEnter(onCommit)}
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
          onFocus={selectAll}
          onChange={(e) => {
            onHeight(e.target.value);
          }}
          onBlur={onCommit}
          onKeyDown={commitOnEnter(onCommit)}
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

// Typed pairs that are not saved yet (refused, or pending), kept so a panel remount does not lose them.
const drafts = createAspectDraftStore();

/** Forgets a template's unsaved pair: a format pick or a fresh Custom choice starts from the saved ratio. */
export const clearAspectDraft = (id: string): void => {
  drafts.clear(id);
};

// Saves the pair when a field loses focus or Enter is pressed. A pair the engine refuses keeps the last valid
// aspect, stays in the fields and shows why until it is corrected.
export const CustomAspectFields = ({
  state,
  patch,
  autoFocus,
}: {
  state: EditorState;
  patch: (p: Partial<EditorState>) => void;
  autoFocus?: boolean;
}) => {
  const [savedWidth, savedHeight] = aspectPartsOf(state);
  const kept = drafts.get(state.id, state.aspect);
  const [draft, setDraft] = useState<AspectDraft>(kept ?? { width: savedWidth, height: savedHeight });
  const [failed, setFailed] = useState(kept !== null && aspectInputError(kept.width, kept.height) !== undefined);
  const [seen, setSeen] = useState(state.aspect);

  // The aspect changed from outside (an agent, an import, a format pick and back): show it.
  if (state.aspect !== seen) {
    setSeen(state.aspect);
    setDraft({ width: savedWidth, height: savedHeight });
    setFailed(false);
    drafts.clear(state.id);
  }

  const edit = (next: AspectDraft) => {
    setDraft(next);
    drafts.set(state.id, state.aspect, next);
  };

  const commit = () => {
    const result = commitAspectDraft(state, draft);

    setFailed(result.error !== undefined);

    if (result.error) return;

    drafts.clear(state.id);

    if (!result.patch) return;

    // The saved pair is the reduced one ("6:2" becomes "3:1"): show it.
    setSeen(result.patch.aspect);
    setDraft({ width: String(result.patch.aspect?.split(':')[0]), height: String(result.patch.aspect?.split(':')[1]) });
    patch(result.patch);
  };

  return (
    <CustomAspectFieldsView
      width={draft.width}
      height={draft.height}
      error={failed ? aspectInputError(draft.width, draft.height)?.code : undefined}
      autoFocus={autoFocus}
      onWidth={(width) => {
        edit({ ...draft, width });
      }}
      onHeight={(height) => {
        edit({ ...draft, height });
      }}
      onCommit={commit}
    />
  );
};
