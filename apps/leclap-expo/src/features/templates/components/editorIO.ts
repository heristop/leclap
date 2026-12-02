// Import / export a template as descriptor JSON — the same document the engine compiles, so a file
// exported here loads on web/server/MCP too. Export shares the JSON via the OS share sheet; import
// picks a .json file, validates it against the descriptor schema, and folds it into a fresh state.
import { Platform, Share } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { buildDescriptor, type EditorState } from '../model/templateEditorModel';
import { exportResolutionsFor } from '../orientationMeta';
import { importedEditorState, type ImportedTemplate } from './descriptor-io';

export async function exportTemplate(state: EditorState): Promise<void> {
  const json = JSON.stringify(buildDescriptor(state), null, 2);

  await Share.share({ message: json, title: `${state.name.trim() || 'template'}.json` });
}

// Returns the imported editor state, or null when the user cancels. Throws when the file isn't a
// valid template descriptor, so the caller can tell "cancelled" (no-op) from "bad file" (alert).
export async function importTemplate(current: EditorState): Promise<ImportedTemplate | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
  const asset = picked.canceled ? undefined : picked.assets[0];

  if (!asset) return null;

  const raw = await FileSystem.readAsStringAsync(asset.uri);

  return importedEditorState(raw, current, exportResolutionsFor(Platform.OS));
}

export { previewRender } from './previewRender';
