import { markExcerptLines, type ExcerptMark } from './code-tokens.logic';

// The three sections of examples/motion-design/type-impact (the sample published at /showcase/type-impact), each
// as the excerpt the template pane shows while the render is on it. Every excerpt is real descriptor JSON trimmed
// to the keys that drive what that section shows: its length, its first title and that title's reveal. The three
// share one shape line for line (the same 32 lines), so when the render cuts to the next section only the values
// that differ change in the pane. type-impact-scenes.logic.test.ts holds every value against the template itself.

const IMPACT = `{
  "global": { "orientation": "landscape", "fps": 30 },
  "sections": [
    {
      "name": "impact",
      "type": "color_background",
      "options": {
        "backgroundColor": "#141416",
        "duration": 3.2
      },
      "filters": [
        {
          "type": "drawtext",
          "values": {
            "text": {
              "en": "MOVE"
            },
            "fontfile": "BebasNeue.ttf",
            "fontsize": 250
          },
          "reveal": {
            "type": "slide-right",
            "delay": 0.04,
            "duration": 0.38,
            "distance": 100,
            "easing": "ease-out-back"
          }
        }
      ]
    }
  ]
}`;

const COUNTERPOINT = `{
  "global": { "orientation": "landscape", "fps": 30 },
  "sections": [
    {
      "name": "counterpoint",
      "type": "color_background",
      "options": {
        "backgroundColor": "#FF8AAE",
        "duration": 3.2
      },
      "filters": [
        {
          "type": "drawtext",
          "values": {
            "text": {
              "en": "MAKE"
            },
            "fontfile": "BebasNeue.ttf",
            "fontsize": 220
          },
          "reveal": {
            "type": "slide-right",
            "delay": 0.02,
            "duration": 0.38,
            "distance": 90,
            "easing": "ease-out-back"
          }
        }
      ]
    }
  ]
}`;

const HOLD = `{
  "global": { "orientation": "landscape", "fps": 30 },
  "sections": [
    {
      "name": "hold",
      "type": "color_background",
      "options": {
        "backgroundColor": "#141416",
        "duration": 3.4
      },
      "titleCard": {
        "headline": {
          "en": "YOUR NEXT MOVE."
        },
        "subtitle": {
          "en": "Explicit timing. Endless expression."
        },
        "headlineStyle": {
          "font": "bebas",
          "fontsize": 116
        },
        "accent": "#B8ADFF",
        "reveal": {
          "type": "rise",
          "delay": 0.06,
          "duration": 0.3,
          "easing": "ease-out"
        }
      }
    }
  ]
}`;

export interface TypeImpactScene {
  /** The section's name in the template: an identifier, never translated. */
  name: string;
  /** Where the section starts on the render's clock, in seconds. */
  start: number;
  duration: number;
  /** The key that holds the section's first title: a drawtext's `text`, a title card's `headline`. */
  titleKey: 'text' | 'headline';
  title: string;
  reveal: { type: string; delay: number; duration: number };
  code: string;
  marks: readonly ExcerptMark[];
}

const scene = (
  code: string,
  start: number,
  fields: Omit<TypeImpactScene, 'code' | 'marks' | 'start'>
): TypeImpactScene => ({ ...fields, start, code, marks: markExcerptLines(code.split('\n')) });

export const TYPE_IMPACT_SCENES: readonly TypeImpactScene[] = [
  scene(IMPACT, 0, {
    name: 'impact',
    duration: 3.2,
    titleKey: 'text',
    title: 'MOVE',
    reveal: { type: 'slide-right', delay: 0.04, duration: 0.38 },
  }),
  scene(COUNTERPOINT, 3.2, {
    name: 'counterpoint',
    duration: 3.2,
    titleKey: 'text',
    title: 'MAKE',
    reveal: { type: 'slide-right', delay: 0.02, duration: 0.38 },
  }),
  scene(HOLD, 6.4, {
    name: 'hold',
    duration: 3.4,
    titleKey: 'headline',
    title: 'YOUR NEXT MOVE.',
    reveal: { type: 'rise', delay: 0.06, duration: 0.3 },
  }),
];

export const TYPE_IMPACT_LENGTH = TYPE_IMPACT_SCENES.reduce((total, { duration }) => total + duration, 0);

/** A section's reveal on the render's clock: from its section's start plus the delay, for its duration. */
export const revealSpan = ({ start, reveal }: TypeImpactScene) => ({
  from: start + reveal.delay,
  to: start + reveal.delay + reveal.duration,
});

/** Seconds on the render's clock as the trace prints them: at most two decimals, at least one. */
export const formatSeconds = (seconds: number): string => {
  const fixed = seconds.toFixed(2);

  return fixed.endsWith('0') ? seconds.toFixed(1) : fixed;
};

/** The reveal stays lit a beat past its last frame, long enough to be read alongside the motion. */
const REVEAL_LINGER = 0.33;

/** Within a section: its title arriving, or the title at rest. */
export type ScenePhase = 'reveal' | 'rest';

export interface SceneMoment {
  scene: number;
  phase: ScenePhase;
}

/** Which section the render is on at `time`, and whether that section's title is still arriving. */
export const sceneAt = (time: number): SceneMoment => {
  const index = TYPE_IMPACT_SCENES.findLastIndex(({ start }) => time >= start);
  const current = Math.max(0, index);
  const { to } = revealSpan(TYPE_IMPACT_SCENES[current]);

  return { scene: current, phase: time < to + REVEAL_LINGER ? 'reveal' : 'rest' };
};
