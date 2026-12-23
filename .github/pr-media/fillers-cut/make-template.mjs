// Writes the LeClap template of the fillers evidence video from the pinned cut list of the real render. The two
// halves (before.mp4, after.mp4) are renders of the same excerpt without and with trimSilence.fillers.
//   node make-template.mjs <pinned-template.json> > fillers-evidence.template.json
import { readFileSync } from 'node:fs';

const pinned = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const cuts = pinned.meta.resolved.fillers.take.cuts;
const WORDS = ['uh', 'um', 'uh', 'um', 'uh', 'um', 'um'];
const END = 31.1; // the end of a sentence, in seconds of the take
const INK = '#141416';
const FG = '#F5F3F7';
const MUTED = '#A9A6B4';
const BRAND = '#7C83FD';
const ROSE = '#FF8AAE';
const PICTURE = { x: 24, y: 24, w: 992, h: 558 };
const TRACK = { x: 24, y: 630, w: 1232, h: 34 };
const FRAME = 1 / 30;

const round = (value) => Math.round(value * 1000) / 1000;
const toX = (time) => Math.round(TRACK.x + (time / END) * TRACK.w);
const removedBefore = (index) => round(cuts.slice(0, index).reduce((sum, [from, to]) => sum + to - from, 0));
const total = removedBefore(cuts.length);
const notches = cuts.map(([from, to], index) => {
  const width = Math.max(10, Math.round(((to - from) / END) * TRACK.w));

  return {
    from,
    to,
    x: toX(from),
    width,
    word: WORDS[index],
    seconds: (to - from).toFixed(2),
    join: round(from - removedBefore(index)),
  };
});

const layer = (name, width, height, position, html, css, options = {}) => ({
  name,
  type: 'html',
  html,
  css,
  width,
  height,
  options: { position, ...options },
});

const pop = (at) => ({
  scale: [
    { t: at, v: 0.8 },
    { t: round(at + 0.25), v: 1, ease: 'ease-out-back' },
  ],
  opacity: [
    { t: at, v: 0 },
    { t: round(at + 0.08), v: 1 },
  ],
});

const bar = (name) =>
  layer(
    name,
    TRACK.w,
    TRACK.h,
    `${TRACK.x}:${TRACK.y}`,
    '<div class="bar"></div>',
    `.bar { display: flex; width: ${TRACK.w}px; height: ${TRACK.h}px; background: #2C2B34 }`
  );

const fill = (name, keys) =>
  layer(
    name,
    TRACK.w,
    TRACK.h,
    `${TRACK.x}:${TRACK.y}`,
    '<div class="fill"></div>',
    `.fill { display: flex; width: ${TRACK.w}px; height: ${TRACK.h}px; background: ${BRAND} }`,
    {
      clip: { x: TRACK.x, y: TRACK.y, w: TRACK.w, h: TRACK.h },
      animate: { x: keys.map(({ t, x }) => ({ t, v: x - TRACK.w, ease: 'linear' })) },
    }
  );

const playhead = (name, keys) =>
  layer(
    name,
    6,
    54,
    `${TRACK.x}:${TRACK.y - 10}`,
    '<div class="head"></div>',
    `.head { display: flex; width: 6px; height: 54px; border-radius: 3px; background: ${FG} }`,
    { animate: { x: keys.map(({ t, x }) => ({ t, v: x - 3, ease: 'linear' })) } }
  );

const marks = (name, style) =>
  layer(
    name,
    1280,
    80,
    `0:${TRACK.y}`,
    `<div class="row">${notches
      .map(
        ({ x, width, word }) =>
          `<div class="notch" style="left: ${x}px; width: ${width}px"></div><div class="word" style="left: ${Math.round(x + width / 2 - 30)}px">${word}</div>`
      )
      .join('')}</div>`,
    `.row { display: flex; position: relative; width: 1280px; height: 80px } .notch { display: flex; position: absolute; top: 0; height: ${TRACK.h}px; ${style} } .word { display: flex; justify-content: center; position: absolute; top: 40px; width: 60px; color: ${ROSE}; font: 600 26px Rubik }`
  );

const piece = (prefix, { x, width }, index, options) =>
  layer(
    `${prefix}_${index + 1}`,
    width,
    TRACK.h,
    `${x}:${TRACK.y}`,
    '<div class="piece"></div>',
    `.piece { display: flex; width: ${width}px; height: ${TRACK.h}px; background: ${ROSE} }`,
    options
  );

const card = (name, at, lines, solid) =>
  layer(
    name,
    236,
    124,
    `${PICTURE.x + 28}:${PICTURE.y + 28}`,
    `<div class="card"><div class="what">${lines[0]}</div><div class="time">${lines[1]}</div></div>`,
    `.card { display: flex; flex-direction: column; justify-content: center; padding: 0 22px; width: 236px; height: 124px; border-radius: 14px; ${solid ? `background: ${ROSE}; color: ${INK}` : `background: ${INK}; border: 4px solid ${ROSE}; color: ${FG}`} } .what { display: flex; font: 700 40px Rubik } .time { display: flex; font: 600 38px Rubik }`,
    { start: at, duration: 1.05, animate: pop(at) }
  );

const panel = (name, [from, to], title, lead, value, count) =>
  layer(
    name,
    230,
    400,
    '1036:40',
    `<div class="panel"><div class="title">${title}</div><div class="lead">${lead}</div><div class="value">${value}</div><div class="count">${count}</div></div>`,
    `.panel { display: flex; flex-direction: column; width: 230px; height: 400px } .title { display: flex; font: 600 46px Oswald; color: ${FG} } .lead { display: flex; margin-top: 90px; font: 500 28px Rubik; color: ${MUTED} } .value { display: flex; margin-top: 4px; font: 700 54px Rubik; color: ${ROSE} } .count { display: flex; margin-top: 8px; font: 500 28px Rubik; color: ${FG} }`,
    { ...(from > 0 && { start: from }), duration: round(to - from) }
  );

const outline = (at) => ({
  type: 'frame',
  at,
  duration: 0.12,
  until: round(at + 0.9),
  target: PICTURE,
  clearance: 0,
  thickness: 10,
  radius: 0,
  trace: 'fade',
  exit: 'fade',
  color: ROSE,
  contrast: 'none',
  above: true,
});

const take = (name, file, duration, inputs, graphics) => ({
  name,
  type: 'video',
  options: { videoUrl: file, clip: { from: 0, to: duration }, duration, muteSection: false },
  filters: [
    { type: 'scale', values: { w: PICTURE.w, h: PICTURE.h } },
    { type: 'pad', values: { width: 1280, height: 720, x: PICTURE.x, y: PICTURE.y, color: INK } },
  ],
  inputs: [...inputs, logo, brand],
  graphics,
});

const logo = {
  name: 'logo',
  type: 'image',
  url: 'pictures/leclap.png',
  options: { position: '1036:510', scale: '72:72' },
};
const brand = layer(
  'brand',
  150,
  72,
  '1118:510',
  '<div class="brand">LeClap</div>',
  `.brand { display: flex; align-items: center; width: 150px; height: 72px; font: 600 32px Oswald; color: ${FG} }`
);

const states = (times, end) => [0, ...times].map((from, index) => [from, times[index] ?? end]);

const beforeKeys = [
  { t: 0, x: TRACK.x },
  { t: END, x: TRACK.x + TRACK.w },
];
const before = take(
  'before',
  'before.mp4',
  END,
  [
    bar('b_bar'),
    fill('b_fill', beforeKeys),
    marks('b_marks', `background: #8E5468`),
    ...notches.map((notch, index) => piece('b_lit', notch, index, { start: notch.from })),
    playhead('b_head', beforeKeys),
    ...notches.map((notch, index) =>
      card(`b_card_${index + 1}`, notch.from, [`“${notch.word}”`, `${notch.seconds} s`], false)
    ),
    ...states(
      notches.map(({ from }) => from),
      END
    ).map((window, index) =>
      panel(
        `b_panel_${index}`,
        window,
        'AS SPOKEN',
        'uh and um',
        `${removedBefore(index).toFixed(2)} s`,
        `${index} of ${cuts.length} heard`
      )
    ),
  ],
  []
);

const afterEnd = round(END - total);
const afterKeys = [
  { t: 0, x: TRACK.x },
  ...notches.flatMap(({ join, from, to }) => [
    { t: round(join - FRAME), x: toX(from) },
    { t: join, x: toX(to) },
  ]),
  { t: afterEnd, x: TRACK.x + TRACK.w },
];
const after = take(
  'after',
  'after.mp4',
  afterEnd,
  [
    bar('a_bar'),
    fill('a_fill', afterKeys),
    marks('a_marks', `background: ${INK}; border: 2px solid ${ROSE}`),
    ...notches.map((notch, index) =>
      piece('a_piece', notch, index, {
        duration: round(notch.join + 0.7),
        animate: {
          y: [
            { t: notch.join, v: '+0' },
            { t: round(notch.join + 0.6), v: '-44', ease: 'ease-out-cubic' },
          ],
          opacity: [
            { t: 0, v: 0.55 },
            { t: round(notch.join - FRAME), v: 0.55 },
            { t: notch.join, v: 1 },
            { t: round(notch.join + 0.3), v: 1 },
            { t: round(notch.join + 0.6), v: 0 },
          ],
        },
      })
    ),
    playhead('a_head', afterKeys),
    ...notches.map((notch, index) =>
      card(`a_card_${index + 1}`, notch.join, [`CUT “${notch.word}”`, `−${notch.seconds} s`], true)
    ),
    ...states(
      notches.map(({ join }) => join),
      afterEnd
    ).map((window, index) =>
      panel(
        `a_panel_${index}`,
        window,
        'CUT',
        'removed',
        index === 0 ? '0.00 s' : `−${removedBefore(index).toFixed(2)} s`,
        `${index} of ${cuts.length} cuts`
      )
    ),
  ],
  notches.map(({ join }) => outline(join))
);

const title = (name, duration, html) => ({
  name,
  type: 'color_background',
  options: { backgroundColor: INK, duration },
  inputs: [
    layer(
      `${name}_copy`,
      1120,
      560,
      '80:80',
      `<div class="page">${html}</div>`,
      `.page { display: flex; flex-direction: column; justify-content: center; width: 1120px; height: 560px; color: ${FG} } .big { display: flex; font: 600 96px Oswald } .rose { color: ${ROSE} } .sub { display: flex; margin-top: 22px; font: 400 38px Rubik; color: ${FG} } .small { display: flex; margin-top: 14px; font: 400 30px Rubik; color: ${MUTED} }`,
      { motion: { type: 'fade', duration: 0.3 } }
    ),
  ],
});

process.stdout.write(
  `${JSON.stringify(
    {
      meta: { name: 'Fillers evidence' },
      global: { orientation: 'landscape', fps: 30, musicEnabled: false },
      sections: [
        title(
          'intro',
          2.6,
          '<div class="big">CUT THE UH AND UM</div><div class="sub">One real interview, twice. First as spoken.</div>'
        ),
        before,
        title(
          'turn',
          2.2,
          '<div class="big">SAME TAKE, 7 CUTS</div><div class="sub">trimSilence.fillers is on. Every join is marked.</div>'
        ),
        after,
        title(
          'credits',
          5.5,
          `<div class="big rose">−${total.toFixed(2)} s</div><div class="sub">7 of the “uh” and “um” removed, picture and sound</div><div class="small" style="margin-top: 70px">Footage: “David Korten, The Green Interview”, The Green Interview, CC BY 3.0</div><div class="small">Changes: excerpt, hesitations cut with LeClap, captions and marks added</div><div class="small">commons.wikimedia.org/wiki/File:David_Korten,_The_Green_Interview.webm</div><div class="small">The people shown are not affiliated with LeClap.</div>`
        ),
      ],
    },
    null,
    2
  )}\n`
);
