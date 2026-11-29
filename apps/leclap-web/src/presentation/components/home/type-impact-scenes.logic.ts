import { markExcerptLines, type ExcerptMark } from './code-tokens.logic';

// The three sections of examples/motion-design/type-impact (the sample published at /showcase/type-impact), each
// as the excerpt the template pane shows while the render is on it. Every excerpt is real descriptor JSON trimmed
// to the keys that drive what that section shows: its length, every text it puts on screen and when each one
// arrives. Lines are kept short enough to fit the pane unwrapped on desktop (a long text gets a line of its own),
// and the two drawtext sections share one shape line for line, so a cut between them only changes the values.
// type-impact-scenes.logic.test.ts holds every value against the template itself.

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
          "values": { "text": { "en": "MOVE" } },
          "reveal": { "type": "slide-right", "delay": 0.04 }
        },
        {
          "type": "drawtext",
          "values": { "text": { "en": "WITH INTENT." } },
          "reveal": { "type": "slide-left", "delay": 0.19 }
        },
        {
          "type": "drawtext",
          "values": {
            "text": {
              "en": "A LITTLE ENERGY. A CLEAR IDEA."
            }
          },
          "reveal": { "type": "rise", "delay": 0.35 }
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
          "values": { "text": { "en": "MAKE" } },
          "reveal": { "type": "slide-right", "delay": 0.02 }
        },
        {
          "type": "drawtext",
          "values": { "text": { "en": "IT COUNT." } },
          "reveal": { "type": "slide-left", "delay": 0.15 }
        },
        {
          "type": "drawtext",
          "values": {
            "text": {
              "en": "SHORT ARRIVAL / LONG IMPRESSION"
            }
          },
          "reveal": { "type": "rise", "delay": 0.3 }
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
        "headline": { "en": "YOUR NEXT MOVE." },
        "subtitle": {
          "en": "Explicit timing. Endless expression."
        },
        "accent": "#B8ADFF",
        "stagger": 0.11,
        "reveal": { "type": "rise", "delay": 0.06 }
      }
    }
  ]
}`;

export interface TitleReveal {
  type: string;
  delay: number;
  duration: number;
}

/** One text on screen, in the order the section reveals them, with its reveal inside the section. */
export interface TitleLine {
  text: string;
  reveal: TitleReveal;
}

export interface TypeImpactScene {
  /** The section's name in the template: an identifier, never translated. */
  name: string;
  /** Where the section starts on the render's clock, in seconds. */
  start: number;
  duration: number;
  /** The key that holds the section's titles: a drawtext's `text`, a title card's `headline`. */
  titleKey: 'text' | 'headline';
  lines: readonly TitleLine[];
  code: string;
  marks: readonly ExcerptMark[];
}

const scene = (
  code: string,
  start: number,
  fields: Omit<TypeImpactScene, 'code' | 'marks' | 'start'>
): TypeImpactScene => ({ ...fields, start, code, marks: markExcerptLines(code.split('\n')) });

const line = (text: string, type: string, delay: number, duration = 0.38): TitleLine => ({
  text,
  reveal: { type, delay, duration },
});

export const TYPE_IMPACT_SCENES: readonly TypeImpactScene[] = [
  scene(IMPACT, 0, {
    name: 'impact',
    duration: 3.2,
    titleKey: 'text',
    lines: [
      line('MOVE', 'slide-right', 0.04),
      line('WITH INTENT.', 'slide-left', 0.19),
      line('A LITTLE ENERGY. A CLEAR IDEA.', 'rise', 0.35),
    ],
  }),
  scene(COUNTERPOINT, 3.2, {
    name: 'counterpoint',
    duration: 3.2,
    titleKey: 'text',
    lines: [
      line('MAKE', 'slide-right', 0.02),
      line('IT COUNT.', 'slide-left', 0.15),
      line('SHORT ARRIVAL / LONG IMPRESSION', 'rise', 0.3),
    ],
  }),
  // A title card reveals its headline, then its subtitle one stagger (0.11 s) later.
  scene(HOLD, 6.4, {
    name: 'hold',
    duration: 3.4,
    titleKey: 'headline',
    lines: [
      line('YOUR NEXT MOVE.', 'rise', 0.06, 0.3),
      line('Explicit timing. Endless expression.', 'rise', 0.17, 0.3),
    ],
  }),
];

export const TYPE_IMPACT_LENGTH = TYPE_IMPACT_SCENES.reduce((total, { duration }) => total + duration, 0);

/** A section's reveals inside the section: from the first text starting to arrive to the last one landing. */
export const revealWindow = ({ lines }: Pick<TypeImpactScene, 'lines'>) => ({
  from: Math.min(...lines.map(({ reveal }) => reveal.delay)),
  to: Math.max(...lines.map(({ reveal }) => reveal.delay + reveal.duration)),
});

/** A section's reveals on the render's clock. */
export const revealSpan = (scene: TypeImpactScene) => {
  const { from, to } = revealWindow(scene);

  return { from: scene.start + from, to: scene.start + to };
};

/** The reveal types a section uses, in order, each once. */
export const revealTypes = ({ lines }: TypeImpactScene): string[] => [
  ...new Set(lines.map(({ reveal }) => reveal.type)),
];

/** Seconds on the render's clock as the trace prints them: at most two decimals, at least one. */
export const formatSeconds = (seconds: number): string => {
  const fixed = seconds.toFixed(2);

  return fixed.endsWith('0') ? seconds.toFixed(1) : fixed;
};

/** The reveal stays lit a beat past its last frame, long enough to be read alongside the motion. */
const REVEAL_LINGER = 0.33;

/** Within a section: its texts arriving, or the texts at rest. */
export type ScenePhase = 'reveal' | 'rest';

export interface SceneMoment {
  scene: number;
  phase: ScenePhase;
}

/** Which section the render is on at `time`, and whether that section's texts are still arriving. */
export const sceneAt = (time: number): SceneMoment => {
  const index = TYPE_IMPACT_SCENES.findLastIndex(({ start }) => time >= start);
  const current = Math.max(0, index);
  const { to } = revealSpan(TYPE_IMPACT_SCENES[current]);

  return { scene: current, phase: time < to + REVEAL_LINGER ? 'reveal' : 'rest' };
};
