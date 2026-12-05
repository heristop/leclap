// What a section layout lowering reads from its host, and the cover fit every layout shares.

import type { Filter } from '@/core/types';
import type { Size } from '@/core/layout/comparison-geometry';
import type { LayoutSectionRef } from '@/core/layout/sources';
import type { StagedFace } from '@/core/template-font-pick';
import type { ClickCue } from '@/core/audio/cursor-click';
import type { CursorTrack } from '@/core/cursor/cursor-track';
import type { CursorImage } from './cursor-image-file';
import type { ExtraInputSource } from './sugar-context';

export interface LayoutEnv {
  width: number;
  height: number;
  fps: number;
  duration: number;
  /** This section's name (a pane naming it shows the section's own frame). */
  self: string;
  sections: readonly LayoutSectionRef[];
  input: (key: string, source: ExtraInputSource) => string | null;
  color: (color: string) => string;
  /** Probed capture sizes by pane index (null: unknown). */
  sizes?: readonly (Size | null)[];
  /** Filters absent from the active FFmpeg build. */
  missing?: ReadonlySet<string>;
  /** `--video` binding names a pane source may use. */
  bindings?: Readonly<Record<string, string>>;
  /** Cursor tracks the host loaded, by the name a walkthrough `cursor.track` gives (ProjectConfig.cursorTracks). */
  tracks?: Readonly<Record<string, CursorTrack>>;
  /** Cursor images the host loaded, by the string a cursor `skin.image` gives (ProjectConfig.cursorImages). */
  images?: Readonly<Record<string, CursorImage>>;
  /** The template's own faces (`global.fonts`), staged: a label may select a declared family. */
  fonts?: readonly StagedFace[];
  /**
   * Hears the presses a cursor with `click.sound` planned, in section seconds, under the key of that cursor (its label
   * prefix): a repeated key replaces the earlier one. The host lays a click at each (core/audio/cursor-click.ts).
   */
  clicks?: (key: string, cues: ClickCue[]) => void;
  /** Compile-time advisory. */
  warn?: (message: string) => void;
}

export function cover(w: number, h: number): Filter[] {
  return [
    { type: 'scale', value: `${w}:${h}:force_original_aspect_ratio=increase` },
    { type: 'crop', value: `${w}:${h}` },
    { type: 'setsar', value: '1' },
  ];
}
