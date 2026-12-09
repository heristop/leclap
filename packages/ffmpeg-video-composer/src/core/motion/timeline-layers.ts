// Layer inputs on the motion timeline: an image, animation or html input with keyframe tracks
// (options.animate), or an html input whose elements carry their own tracks (motion.<element>.<property>),
// is one `animate` event from its first key to its last, visible over the layer's start/duration window.

import { resolveKeyTimes, type TrackKey } from './tracks';
import { easeKey, round, type ElementFrame, type MotionEvent } from './timeline-model';

type Tracks = Record<string, TrackKey[] | undefined>;

interface LayerInput {
  type?: string;
  motion?: Record<string, Tracks | undefined>;
  options?: { start?: number; duration?: number; animate?: Tracks };
}

function keyLists(tracks: Tracks | undefined): TrackKey[][] {
  return Object.values(tracks ?? {}).filter((keys): keys is TrackKey[] => Array.isArray(keys));
}

function layerEvent(input: LayerInput, index: number, frame: ElementFrame): MotionEvent[] {
  const layer = keyLists(input.options?.animate);
  const elements = Object.values(input.motion ?? {}).flatMap(keyLists);
  const timed = [...layer, ...elements].map((keys) => resolveKeyTimes(keys));
  const times = timed.flatMap((keys) => keys.map((key) => key.at));

  if (times.length === 0) return [];

  const track = layer.length > 0 ? 'options.animate' : 'motion';

  const from = input.options?.start ?? 0;
  const until = input.options?.duration === undefined ? frame.duration : from + input.options.duration;

  return [
    {
      path: `${frame.prefix}.inputs[${index}].${track}`,
      element: `inputs[${index}]`,
      kind: 'animate',
      start: round(Math.min(...times)),
      end: round(Math.max(...times)),
      ease: easeKey(timed.flat().find((key) => key.ease !== undefined)?.ease),
      visibleFrom: round(from),
      visibleUntil: round(Math.min(until, frame.duration)),
      // A track may move a layer that is already on screen: not counted as an entrance.
      entrance: false,
      text: false,
    },
  ];
}

/** The keyframed layer inputs of a section. */
export function layerEvents(inputs: unknown[] | undefined, frame: ElementFrame): MotionEvent[] {
  return (inputs ?? []).flatMap((input, index) => layerEvent(input as LayerInput, index, frame));
}
