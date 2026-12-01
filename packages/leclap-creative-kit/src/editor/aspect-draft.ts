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
  get(id: string): AspectDraft | undefined;
  set(id: string, draft: AspectDraft): void;
  clear(id: string): void;
}

/** An in-memory store of the pairs that are typed but not saved, one per template. */
export function createAspectDraftStore(): AspectDraftStore {
  const drafts = new Map<string, AspectDraft>();

  return {
    get: (id) => drafts.get(id),
    set: (id, draft) => {
      drafts.set(id, draft);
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
