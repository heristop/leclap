import type { ScopeRuleFinding } from '../core/scopes';

function at(holder: unknown, dotted: string): unknown {
  return dotted
    .split('.')
    .reduce<unknown>(
      (current, key) =>
        typeof current === 'object' && current !== null ? (current as Record<string, unknown>)[key] : undefined,
      holder
    );
}

// `music: true` is the host's shorthand for the default library track: a host (the CLI) writes it out as a track before
// the engine reads it, so a `true` that arrives is a host that did not, and the render would play no music with no word.
// An object that names neither a file nor a track is a bed that plays nothing (the volume alone is fine in a project file
// whose content names the bed, so it is only said when the merged bed still names neither).
export function musicFindings(merged: unknown, given: unknown): ScopeRuleFinding[] {
  const music = at(merged, 'music');

  if (music === true) {
    return [
      {
        path: 'music',
        code: 'evidence_music_unresolved',
        message: 'music: true is not resolved by this host: the video would have no music bed',
        hint: 'Name a library track instead: music: { "track": "afterword-zen-lofi" }.',
        severity: 'error' as const,
      },
    ];
  }

  const named = typeof at(music, 'src') === 'string' || typeof at(music, 'track') === 'string';

  if (at(given, 'music') === undefined || typeof music !== 'object' || music === null || named) return [];

  return [
    {
      path: 'music',
      code: 'evidence_music_unnamed',
      message: 'music names neither a src nor a track: the video has no music bed',
      hint: 'Add src (a file of the project) or track (an id of the music library), or remove music.',
      severity: 'warn' as const,
    },
  ];
}
