import { EVIDENCE_MUSIC_DEFAULT_TRACK, EVIDENCE_MUSIC_TRACKS, unknownMusicTrackMessage } from 'ffmpeg-video-composer';

// The bed of an evidence video from the music library: `music: { track: "<id>" }`, or `music: true` for the default
// track. The library ships with LeClap and is trusted: no file of the project is read, so the checks of a user file
// (music-bed.ts) do not apply. The id is checked against the list of the library (never joined into a path), and the
// engine plays the track by that id.

type Bag = Record<string, unknown>;

export type Chosen =
  | { kind: 'src'; at: 'music.src' | 'evidence.music.src'; value: string }
  | { kind: 'track'; at: 'music' | 'music.track' | 'evidence.music' | 'evidence.music.track'; value: string }
  | { kind: 'both'; at: 'music' | 'evidence.music' }
  | { kind: 'invalid'; at: 'music.track' | 'evidence.music.track' }
  | { kind: 'off' };

type Where = 'music' | 'evidence.music';

function bag(value: unknown): Bag | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Bag) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function chosenObject(music: Bag, where: Where): Chosen | null {
  const src = text(music.src);
  const track = text(music.track);

  if (music.track !== undefined && track === undefined) return { kind: 'invalid', at: `${where}.track` };

  if (src !== undefined && track !== undefined) return { kind: 'both', at: where };

  if (src !== undefined) return { kind: 'src', at: `${where}.src`, value: src };

  return track === undefined ? null : { kind: 'track', at: `${where}.track`, value: track };
}

// What one holder (the content, or the `evidence` block) names: a file, a library track (`true`: the default one), both
// (refused), off (`false` or null: no bed, whatever the other holder says), or nothing (the other holder decides).
function chosenIn(holder: unknown, where: Where): Chosen | null {
  const music = bag(holder)?.music;

  if (music === false || music === null) return { kind: 'off' };

  if (music === true) return { kind: 'track', at: where, value: EVIDENCE_MUSIC_DEFAULT_TRACK };

  const given = bag(music);

  return given === undefined ? null : chosenObject(given, where);
}

/** The bed the content names, else the project file's: the content wins, as everywhere else. */
export function chosen(fields: unknown, project: unknown): Chosen | null {
  return chosenIn(fields, 'music') ?? chosenIn(bag(project)?.evidence, 'evidence.music');
}

/**
 * Why a bed that is not a file cannot be played (a track that is not in the library, a src beside a track), if it
 * cannot.
 */
export function trackRefusal(entry: Chosen): string | undefined {
  if (entry.kind === 'invalid') return 'track is the id of a library track: a non-empty string';

  if (entry.kind === 'both') return 'name src (a file of the project) or track (a library id), not both';

  if (entry.kind !== 'track') return undefined;

  return EVIDENCE_MUSIC_TRACKS.includes(entry.value) ? undefined : unknownMusicTrackMessage(entry.value);
}

function musicIn(holder: Bag | undefined): unknown {
  const music = holder?.music;

  return music === true ? { track: EVIDENCE_MUSIC_DEFAULT_TRACK } : music;
}

function setMusic(holder: Bag | undefined, music: unknown): Bag | undefined {
  return holder === undefined || music === undefined ? holder : { ...holder, music };
}

// The kind of the project file's bed that the content's replaces.
function replacedKey(own: Bag): 'src' | 'track' | undefined {
  if (own.track !== undefined) return 'src';

  return own.src === undefined ? undefined : 'track';
}

// What the content does not name stays (the volume).
function givingWay(house: unknown, own: unknown): unknown {
  const mine = bag(own);
  const theirs = bag(house);

  if (mine === undefined || theirs === undefined) return house;

  const dropped = replacedKey(mine);

  return Object.fromEntries(Object.entries(theirs).filter(([key]) => key !== dropped));
}

/** The values with a `true` bed written as the default library track, and the project file's bed made to give way to the content's. */
export function withMusicTrack<T extends { fields?: unknown; project?: unknown }>(config: T): T {
  const fields = bag(config.fields);
  const project = bag(config.project);
  const evidence = bag(project?.evidence);
  const own = musicIn(fields);
  const house = setMusic(evidence, givingWay(musicIn(evidence), own));

  return {
    ...config,
    ...(fields !== undefined && { fields: setMusic(fields, own) }),
    ...(project !== undefined && house !== undefined && { project: { ...project, evidence: house } }),
  };
}
