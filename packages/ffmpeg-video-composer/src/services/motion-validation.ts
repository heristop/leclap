// Descriptor rules for the motion system (docs/plans/motion-system.md §2–3):
//
// - invalid_motion_token / unknown_motion_token / invalid_easing: token definitions and references.
// - invalid_keyframes: key times out of order, a relative value on a non-positional track, a scale track
//   without a numeric fontsize, or tracks on something other than a drawtext or a layer input (whose own
//   rules live in layer-animate-validation.ts).

import type { TemplateDescriptor } from '../schemas/template.schemas';
import { EasingError, easingError, validSpring, type EasingSpec } from '@/core/motion/easing';
import { resolveEasingRef, resolveTimeRef, resolveTokens, type ResolvedTokens } from '@/core/motion/tokens';
import { keyTimesError, type TrackKey } from '@/core/motion/tracks';
import { parseTimeRef } from '@/core/timing/grammar';
import { resolveTimeRefs } from '@/core/timing/resolve';

import { motionRoleErrors } from './motion-roles-validation';
import { kineticErrors } from './kinetic-validation';
import {
  LAYER_ANIMATE_PATH,
  MASK_ANIMATE_PATH,
  SHAPE_ANIMATE_PATH,
  layerAnimateErrors,
  maskAnimateErrors,
  shapeAnimateErrors,
} from './layer-animate-validation';
import { withEasingHint } from './validation/easing-hint';
import { nearest } from './validation/suggest';
import type { ValidationError } from './validation/types';

interface Use {
  path: string;
  kind: 'easing' | 'animate';
  value: unknown;
  owner: Record<string, unknown>;
}

// Each entry of an html input's motion map is a set of layer-like tracks; its stagger is not a track.
function elementMotionUses(key: string, motion: unknown, path: string, owner: Record<string, unknown>): Use[] {
  if (key !== 'motion' || owner.type !== 'html') return [];

  if (motion === null || typeof motion !== 'object' || Array.isArray(motion)) return [];

  return Object.entries(motion as Record<string, unknown>).map(([name, spec]) => ({
    path: `${path}.${name}`,
    kind: 'animate' as const,
    value: Object.fromEntries(
      Object.entries((spec ?? {}) as Record<string, unknown>).filter(([key]) => key !== 'stagger')
    ),
    owner,
  }));
}

// A comparison wipe's `ease` is its own enum (in-out, out, linear), checked by the layout schema; the before-after
// layout's wipe takes a motion easing, checked here. So is the `easing` (ease, spring) of a walkthrough or comparison
// camera.
const OWN_EASE = /\.layout\.wipe$/;
const OWN_EASING = /\.layout\.focus$/;

function ownEase(path: string, parent: Record<string, unknown> | null): boolean {
  return OWN_EASE.test(path) && parent?.type === 'comparison';
}

function ownEasing(path: string, parent: Record<string, unknown> | null): boolean {
  return OWN_EASING.test(path) && (parent?.type === 'walkthrough' || parent?.type === 'comparison');
}

function collectRecord(
  record: Record<string, unknown>,
  path: string,
  uses: Use[],
  parent: Record<string, unknown> | null
): void {
  for (const [key, child] of Object.entries(record)) {
    const childPath = `${path}.${key}`;
    const easing = (key === 'easing' && !ownEasing(path, parent)) || (key === 'ease' && !ownEase(path, parent));

    if (easing) uses.push({ path: childPath, kind: 'easing', value: child, owner: record });

    if (key === 'animate') uses.push({ path: childPath, kind: 'animate', value: child, owner: record });

    uses.push(...elementMotionUses(key, child, childPath, record));

    if (key !== 'motion' || path !== 'global') collect(child, childPath, uses, record);
  }
}

function collect(value: unknown, path: string, uses: Use[], parent: Record<string, unknown> | null = null): void {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) collect(item, `${path}[${index}]`, uses);

    return;
  }

  if (value === null || typeof value !== 'object') return;

  collectRecord(value as Record<string, unknown>, path, uses, parent);
}

function motionUses(template: TemplateDescriptor): Use[] {
  const uses: Use[] = [];
  collect(template.global, 'global', uses);
  collect(template.sections, 'sections', uses);

  return uses;
}

type MotionTokensInput = NonNullable<TemplateDescriptor['global']>['motion'];

function springTokenErrors(motion: MotionTokensInput): ValidationError[] {
  return Object.entries(motion?.springs ?? {}).flatMap(([name, spring]) => {
    const path = `global.motion.springs.${name}`;
    const clash = motion?.curves && Object.hasOwn(motion.curves, name);
    const errors: ValidationError[] = clash
      ? [{ path, message: `"${name}" is both a spring and a curve`, code: 'invalid_motion_token' }]
      : [];

    try {
      validSpring(spring);
    } catch (error) {
      if (!(error instanceof EasingError)) throw error;

      errors.push({ path, message: error.message, code: 'invalid_motion_token' });
    }

    return errors;
  });
}

function curveTokenErrors(motion: MotionTokensInput): ValidationError[] {
  return Object.entries(motion?.curves ?? {}).flatMap(([name, curve]) => {
    const message =
      typeof curve === 'string' && curve.startsWith('$') ? 'curve tokens cannot reference tokens' : easingError(curve);

    return message ? [{ path: `global.motion.curves.${name}`, message, code: 'invalid_motion_token' }] : [];
  });
}

// The finding with a suggestion attached when one exists: a typo fix is safe to apply, a miss is not.
function suggested(finding: ValidationError, suggestion: string | undefined): ValidationError {
  return suggestion === undefined ? { ...finding, kind: 'judgement' } : { ...finding, suggestion, kind: 'format' };
}

function unknownTokenError(path: string, token: string, tokens: ResolvedTokens): ValidationError {
  // Role tokens are only offered for a `$role.` reference, so a curve typo still gets a curve suggestion.
  const names = Object.keys(tokens.easings).filter((name) => name.startsWith('role.') === token.startsWith('$role.'));
  const near = nearest(token.slice(1), names);
  const finding: ValidationError = {
    path,
    message: `unknown motion token "${token}"`,
    code: 'unknown_motion_token',
    hint:
      near === undefined
        ? `Define "${token.slice(1)}" in global.motion.springs/curves, or use one of: ${names.map((name) => `$${name}`).join(', ')}.`
        : `Use "$${near}".`,
  };

  return suggested(finding, near === undefined ? undefined : `$${near}`);
}

function easingUseError(use: Use, tokens: ResolvedTokens): ValidationError | null {
  const spec = use.value as EasingSpec;
  const resolved = resolveEasingRef(spec, tokens);

  if (typeof resolved === 'string' && resolved.startsWith('$')) return unknownTokenError(use.path, resolved, tokens);

  const message = easingError(resolved);

  return message ? withEasingHint({ path: use.path, message, code: 'invalid_easing' }, resolved) : null;
}

// Key times as they will lower: seconds, "+seconds" or tokens, strictly increasing. A time reference
// left unresolved is reported by the time-reference rules.
function keyTimingError(keys: TrackKey[], tokens: ResolvedTokens): string | null {
  const resolved = keys.map((key) => ({ ...key, t: resolveTimeRef(key.t, tokens) }));

  if (resolved.some((key) => typeof key.t === 'string' && parseTimeRef(key.t))) return null;

  const badTime = resolved.find((key) => typeof key.t === 'string' && !/^\+?\d+(?:\.\d+)?$/.test(key.t));

  if (badTime) return `time "${String(badTime.t)}" is not seconds, "+seconds", a duration token or a time reference`;

  return keyTimesError(resolved.map((key) => ({ ...key, ease: resolveEasingRef(key.ease ?? 'linear', tokens) })));
}

function trackError(
  axis: string,
  keys: TrackKey[],
  owner: Record<string, unknown>,
  tokens: ResolvedTokens
): string | null {
  if ((axis === 'opacity' || axis === 'scale') && keys.some((key) => typeof key.v === 'string')) {
    return `${axis} keys take plain numbers, not relative offsets`;
  }

  if (axis === 'scale' && typeof (owner.values as Record<string, unknown> | undefined)?.fontsize !== 'number') {
    return 'a scale track needs a numeric values.fontsize to scale';
  }

  return keyTimingError(keys, tokens);
}

// The input whose options carry a layer `animate`, or null when the tracks sit anywhere else.
function layerInput(path: string, template: TemplateDescriptor): Record<string, unknown> | null {
  const match = LAYER_ANIMATE_PATH.exec(path);

  if (!match) return null;

  const section = template.sections?.[Number(match[1])] as { inputs?: unknown[] } | undefined;

  return (section?.inputs?.[Number(match[2])] as Record<string, unknown> | undefined) ?? null;
}

/** `animate` on a goo blob: sections[i].graphics[j].blobs[k].animate. */
const GOO_BLOB_ANIMATE_PATH = /^sections\[\d+\]\.graphics\[\d+\]\.blobs\[\d+\]\.animate$/;

/** An html input's element tracks: sections[i].inputs[j].motion.<name> (budget: html-motion-validation.ts). */
const HTML_MOTION_PATH = /^sections\[\d+\]\.inputs\[\d+\]\.motion\.[a-z][a-z0-9-]*$/;

function blobTrackErrors(path: string, tracks: Record<string, TrackKey[]>, tokens: ResolvedTokens): ValidationError[] {
  return Object.entries(tracks).flatMap(([axis, keys]) => {
    const message = keyTimingError(keys, tokens);

    return message ? [{ path: `${path}.${axis}`, message, code: 'invalid_keyframes' }] : [];
  });
}

function animateUseErrors(use: Use, tokens: ResolvedTokens, template: TemplateDescriptor): ValidationError[] {
  const tracks = use.value as Record<string, TrackKey[]>;
  const input = layerInput(use.path, template);

  if (input) return layerAnimateErrors(use.path, tracks, input, (keys) => keyTimingError(keys, tokens));

  // A shape mask's tracks (editor/presets/mask-source.ts): key timing and the scale ranges.
  if (MASK_ANIMATE_PATH.test(use.path)) {
    return maskAnimateErrors(use.path, tracks, (keys) => keyTimingError(keys, tokens));
  }

  // A goo blob's x / y / r tracks (fx-goo.ts): key timing only, the schema bounds the rest.
  if (GOO_BLOB_ANIMATE_PATH.test(use.path)) return blobTrackErrors(use.path, tracks, tokens);

  if (HTML_MOTION_PATH.test(use.path)) {
    return layerAnimateErrors(use.path, tracks, { type: 'html' }, (keys) => keyTimingError(keys, tokens));
  }

  // A shape graphic's layer tracks (shape-draw.ts): the layer ranges and key timing, never the drawtext rules.
  if (SHAPE_ANIMATE_PATH.test(use.path) && use.owner.type === 'shape') {
    return shapeAnimateErrors(use.path, tracks, (keys) => keyTimingError(keys, tokens));
  }

  if (use.owner.type !== 'drawtext') {
    return [{ path: use.path, message: 'animate tracks apply to drawtext filters', code: 'invalid_keyframes' }];
  }

  return Object.entries(tracks).flatMap(([axis, keys]) => {
    const message = trackError(axis, keys, use.owner, tokens);

    return message ? [{ path: `${use.path}.${axis}`, message, code: 'invalid_keyframes' }] : [];
  });
}

export function validateMotionSystem(template: TemplateDescriptor): ValidationError[] {
  // Keyframe times may be time references: check the tracks as they will lower, in seconds.
  const resolved = resolveTimeRefs(template, { deferBeatsAnalysis: true }).descriptor;
  const uses = motionUses(resolved);

  const tokens = resolveTokens(template.global?.motion);
  const easingErrors = uses.filter((use) => use.kind === 'easing').map((use) => easingUseError(use, tokens));
  // Tracks are only checked once their eases parse, so a bad ease is reported once, as invalid_easing.
  const tracks = easingErrors.some(Boolean) ? [] : uses.filter((use) => use.kind === 'animate');

  return [
    ...springTokenErrors(template.global?.motion),
    ...curveTokenErrors(template.global?.motion),
    ...motionRoleErrors(template.global?.motion),
    ...easingErrors.filter((error): error is ValidationError => error !== null),
    ...tracks.flatMap((use) => animateUseErrors(use, tokens, resolved)),
    ...kineticErrors(template),
  ];
}
