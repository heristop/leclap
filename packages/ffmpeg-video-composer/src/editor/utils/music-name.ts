import type { MusicConfig } from '@/core/types';

/** Strip the final extension from a filename or URL basename. */
export function removeExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

// The formatted name becomes a staged FILENAME that is later interpolated unquoted into a
// space-split ffmpeg command, so whitespace/quotes in the human-readable display name
// (schema: any string, e.g. 'Epic Rise') are slugged to '_' — they would otherwise re-tokenize
// the command ('-i …/Epic' plus a stray 'Rise.mp3' argument).
function toSafeFileName(name: string): string {
  return name.replace(/[\s"']+/g, '_');
}

/** Format the staged music filename from the config's display name, else the URL's basename. */
export function formatMusicName(music: MusicConfig): string {
  const fileName = music.name || (music.url?.split('/').at(-1) ?? '');
  const name = toSafeFileName(removeExtension(fileName));

  assertPlainMusicName(name);

  return name;
}

/**
 * The formatted name is joined into a catalog URL and a staging path: refuse what climbs out of either. Refusing every
 * slash and backslash also refuses every absolute path, so this stays free of `node:path` (the React Native entry
 * imports it, and Metro has no Node built-ins).
 */
export function assertPlainMusicName(formattedName: string): void {
  const climbs = /[\\/]/.test(formattedName) || formattedName.includes('..');

  if (climbs) {
    throw new Error(
      `Music "${formattedName}" is not a plain track name: it must not contain / or \\ or .. or be absolute`
    );
  }
}

/** The handler of a failed download of a track: it throws an error naming the track, the download and the mirror knob. */
export function downloadFailure(name: string, url: string): (error: unknown) => never {
  return (error) => {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(
      `Could not download the music track "${name}" from ${url}: ${reason}. Outside a LeClap checkout a library track is ` +
        'downloaded at render time; set FVC_ASSET_BASE_URL to point at a mirror, or play a local file instead.'
    );
  };
}
