// The W and H a user is typing for a custom `global.aspect`. Nothing is saved while typing: the pair is committed
// when a field loses focus or Enter is pressed, as one change. A pair the engine would refuse stays in the fields
// (and in the store, so it survives the panel remounting) with its error, and the last valid aspect stays saved.
import type { AspectCode } from 'ffmpeg-video-composer/src/core/aspect.ts';
import { aspectInputError, aspectPatch } from './frame-format';
import type { EditorState } from './model';

export interface AspectDraft {
  width: string;
  height: string;
}

export interface AspectDraftStore {
  /** The refused pair typed against `saved` for this template, if any. A valid or stale pair is dropped. */
  get(id: string, saved: string | undefined): AspectDraft | null;
  set(id: string, saved: string | undefined, draft: AspectDraft): void;
  clear(id: string): void;
}

/**
 * An in-memory store of the pairs typed but not saved, one per template. Only a REFUSED pair outlives its panel
 * (so its error can be shown again): React fires no blur on unmount, so a valid pair left pending is not saved,
 * and showing it as if it were would misreport the frame. A pair typed against another saved aspect (the
 * template changed, or another one reuses the id) is dropped too.
 */
export function createAspectDraftStore(): AspectDraftStore {
  const drafts = new Map<string, { saved: string | undefined; draft: AspectDraft }>();

  return {
    get: (id, saved) => {
      const entry = drafts.get(id);

      if (entry && entry.saved === saved && aspectInputError(entry.draft.width, entry.draft.height)) return entry.draft;

      drafts.delete(id);

      return null;
    },
    set: (id, saved, draft) => {
      drafts.set(id, { saved, draft });
    },
    clear: (id) => {
      drafts.delete(id);
    },
  };
}

export type AspectCommit = { patch?: Partial<EditorState>; error?: AspectCode };

/** What committing a typed pair does: an error for a refused one, nothing for the saved one, else the patch. */
export function commitAspectDraft(state: Pick<EditorState, 'aspect'>, draft: AspectDraft): AspectCommit {
  const error = aspectInputError(draft.width, draft.height);

  if (error) return { error: error.code };

  const patch = aspectPatch(draft.width, draft.height);

  return patch.aspect === state.aspect ? {} : { patch };
}

export interface PairFocus {
  focus: () => void;
  blur: () => void;
  /** Enter, or the keyboard's Done: commits at once. */
  submit: () => void;
}

/**
 * Commits the W/H pair when focus LEAVES it, not when it moves from one field to the other: blurring W to type H
 * must not save the half-typed pair ("5" over "16:9" would flip the frame to 5:9 before H is typed). A blur is
 * judged one tick later, after the next field has taken focus; Enter and Done commit at once.
 */
export function createPairFocus(
  commit: () => void,
  defer: (run: () => void) => void = (run) => {
    setTimeout(run, 0);
  }
): PairFocus {
  let focused = false;

  return {
    focus: () => {
      focused = true;
    },
    blur: () => {
      focused = false;
      defer(() => {
        if (!focused) commit();
      });
    },
    submit: commit,
  };
}
