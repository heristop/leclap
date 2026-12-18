// The three hands of the cursor skins: pointing, open to grab, and closed on what it holds.

import { blend, circle, limb, union, type CursorShape, type Distance, type Joint } from './cursor-distance';

/** How far a joint fills: between two fingers, where they meet the palm, and within the palm and its thumb. */
const WEB = 0.7;
const KNUCKLE = 1.8;
const FLESH = 2.6;

// The hands share a build: four fingers webbed together on a round palm that narrows to the wrist, then the thumb.
function handOf(fingers: Joint[][], thumb: Joint[]): Distance {
  const palm = blend(FLESH, circle(11.9, 14.9, 6.3), limb([9.8, 18.7, 2.9], [14.2, 18.7, 2.9]));
  const raised = fingers.map((joints) => limb(...joints)).reduce((hand, finger) => blend(WEB, hand, finger));

  return blend(KNUCKLE, raised, blend(FLESH, palm, limb(...thumb)));
}

// A pointing hand: the index finger up (its tip is the hotspot), three curled fingers, the palm and the thumb.
export const HAND: CursorShape = {
  distance: handOf(
    [
      [
        [7, 2, 2],
        [7.3, 13.5, 2.3],
      ],
      [
        [11.1, 8.7, 1.95],
        [10.9, 14, 2.2],
      ],
      [
        [14.6, 9.6, 1.85],
        [14.2, 14.5, 2.1],
      ],
      [
        [17.6, 11.3, 1.6],
        [16.8, 15.5, 2],
      ],
    ],
    [
      [2.5, 12, 1.75],
      [4.4, 15.2, 1.9],
      [7.6, 18.2, 2.4],
    ]
  ),
  crease: union(
    limb([9.5, 6.8, 0.1], [9.2, 9.4, 0.42], [9.2, 13.4, 0.18]),
    limb([13.1, 7.4, 0.1], [12.95, 10, 0.42], [12.7, 13.6, 0.18]),
    limb([16.5, 9, 0.1], [16.2, 11.2, 0.42], [15.7, 14.2, 0.18])
  ),
  bounds: { x0: 0.6, y0: 0, x1: 19.2, y1: 21.8 },
  hotspot: [7, 0],
};

// An open hand, ready to grab: the fingers spread a little, the thumb out; it points with its palm.
export const GRAB: CursorShape = {
  distance: handOf(
    [
      [
        [5.7, 5.1, 1.65],
        [7.4, 13.5, 2.1],
      ],
      [
        [9.9, 2.1, 1.8],
        [10.5, 13, 2.1],
      ],
      [
        [14.2, 2.7, 1.75],
        [13.7, 13, 2.1],
      ],
      [
        [18.1, 6.1, 1.5],
        [16.7, 14, 2],
      ],
    ],
    [
      [1.8, 11, 1.65],
      [4, 14.6, 1.9],
      [7.4, 18, 2.4],
    ]
  ),
  crease: union(
    limb([8, 4.4, 0.1], [8.35, 7.4, 0.42], [8.95, 12.8, 0.18]),
    limb([12.1, 2.6, 0.1], [12.1, 5.6, 0.42], [12.1, 12.6, 0.18]),
    limb([16.1, 5, 0.1], [15.9, 7.8, 0.42], [15.2, 13, 0.18])
  ),
  bounds: { x0: 0.1, y0: 0.2, x1: 19.7, y1: 21.8 },
  hotspot: [11.4, 12],
};

// The same hand closed on what it holds: four round knuckles on the palm, the thumb tucked in.
export const GRABBING: CursorShape = {
  distance: handOf(
    [
      [
        [7, 9.5, 2],
        [7.4, 13, 2.2],
      ],
      [
        [10.6, 8.5, 2.1],
        [10.7, 13, 2.2],
      ],
      [
        [14.2, 8.8, 2],
        [14, 13, 2.2],
      ],
      [
        [17.5, 10.3, 1.75],
        [16.9, 14, 2],
      ],
    ],
    [
      [3.9, 13, 1.7],
      [5.4, 15.8, 1.9],
      [8, 18.2, 2.4],
    ]
  ),
  crease: union(
    limb([8.6, 6.7, 0.1], [8.8, 9, 0.42], [9, 12.2, 0.18]),
    limb([12.4, 6.3, 0.1], [12.45, 8.7, 0.42], [12.4, 12.2, 0.18]),
    limb([16.2, 7.4, 0.1], [16, 9.7, 0.42], [15.6, 12.8, 0.18])
  ),
  bounds: { x0: 2, y0: 6.3, x1: 19.3, y1: 21.8 },
  hotspot: [11.4, 12],
};
