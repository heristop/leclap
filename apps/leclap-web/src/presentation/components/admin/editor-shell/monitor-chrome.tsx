// The program monitor's chrome for the template editor, gathered in one place: its status label, the
// format meta, the safe-area switch, and the sound that follows the playhead.
import type { ReactNode } from 'react';
import { formatOf, type EditorState } from '../templateEditorModel';
import { PREVIEW_FPS } from './program-music.logic';
import type { Segment } from './program-timeline.logic';
import { customFrame } from './frame-fit';
import { formatLabel, SafeGuidesToggle } from './safe-guides';
import type { ProgramClock } from './use-program-clock';
import { useProgramMusic } from './use-program-music';

interface MonitorChrome {
  label: string;
  meta: string;
  controls: ReactNode;
}

// Editing a scene, playing the program, or parked on a program frame.
function monitorLabel(playMode: boolean, playing: boolean, t: (key: string) => string): string {
  if (!playMode) return t('shell.preview');

  return playing ? t('monitor.playing') : t('monitor.parked');
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

// "feed 4:5 · 30 fps", or just "3:1 · 30 fps" for a custom aspect (it has no name to give).
function monitorMeta(state: EditorState, fps: string, t: Translate): string {
  const custom = customFrame(state.aspect);

  if (custom) return formatLabel(custom.label, fps);

  return `${t(`orientationLabel.${formatOf(state)}`)} ${formatLabel(formatOf(state), fps)}`;
}

export function useMonitorChrome(
  state: EditorState,
  clock: ProgramClock,
  timeline: Segment[],
  playMode: boolean,
  t: (key: string, options?: Record<string, unknown>) => string
): MonitorChrome {
  useProgramMusic(state, clock, timeline);

  return {
    label: monitorLabel(playMode, clock.playing, t),
    meta: monitorMeta(state, t('monitor.fps', { fps: PREVIEW_FPS }), t),
    controls: <SafeGuidesToggle />,
  };
}
