import type { TemplatePartial } from '@leclap/creative-kit/partials';
import {
  buildDescriptor,
  toEditorState,
  type EditableTemplate,
  type EditorState,
  type TemplateDescriptor,
} from '../templateEditorModel';

// What of a partial the draft has no control for: its typed defaults (a number, a list, an object, null, which
// have no global-variable form), its escaping, its variants, its envelope and sync points, its jobs and its
// use/avoid notes. It rides on the draft state as it was loaded, so a save or a duplicate writes it back.
type PartialMeta = Omit<TemplatePartial, 'id' | 'description' | 'sections'>;

type PartialDraftState = EditorState & { partialMeta?: PartialMeta };

const isText = (entry: [string, unknown]): entry is [string, string] => typeof entry[1] === 'string';

// A partial's text defaults ride in the draft as its global variables, so colour fields resolve them while
// editing and a save writes them back instead of dropping them.
function textVariables(variables: TemplatePartial['variables']): { variables?: Record<string, string> } {
  const entries = Object.entries(variables ?? {}).filter(isText);

  return entries.length > 0 ? { variables: Object.fromEntries(entries) } : {};
}

function partialMeta(partial: TemplatePartial): PartialMeta | undefined {
  const { id: _id, description: _description, sections: _sections, variables, ...rest } = partial;
  const typed = Object.entries(variables ?? {}).filter((entry) => !isText(entry));
  const meta: PartialMeta = { ...rest, ...(typed.length > 0 ? { variables: Object.fromEntries(typed) } : {}) };

  return Object.keys(meta).length > 0 ? meta : undefined;
}

export function draftStateFromPartial(partial: TemplatePartial): EditorState {
  const template: EditableTemplate = {
    id: partial.id,
    name: partial.id,
    description: partial.description,
    orientation: 'landscape',
    descriptor: {
      global: { orientation: 'landscape', ...textVariables(partial.variables) },
      sections: partial.sections as unknown as TemplateDescriptor['sections'],
    },
  };
  const meta = partialMeta(partial);
  const state: PartialDraftState = { ...toEditorState(template), ...(meta ? { partialMeta: meta } : {}) };

  return state;
}

const partialVariables = (state: EditorState): Record<string, string> => {
  const entries = state.globalVariables.filter((v) => v.name.trim() !== '').map((v) => [v.name, v.value] as const);

  return Object.fromEntries(entries);
};

export function partialFromDraftState(state: EditorState): TemplatePartial {
  const { variables: typed, ...meta } = (state as PartialDraftState).partialMeta ?? {};
  const variables = { ...typed, ...partialVariables(state) };

  return {
    id: state.id,
    description: state.description,
    ...meta,
    ...(Object.keys(variables).length > 0 ? { variables } : {}),
    sections: (buildDescriptor(state).sections ?? []) as unknown as TemplatePartial['sections'],
  };
}
