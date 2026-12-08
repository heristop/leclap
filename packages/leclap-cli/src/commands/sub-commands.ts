// The `leclap` subcommands, registered on the root command in index.ts.
import { render } from './render.js';
import { init } from './init.js';
import { diagnose } from './diagnose.js';
import { validate } from './validate.js';
import { samples } from './samples.js';
import { verify } from './verify.js';
import { style } from './style.js';
import { reference } from './reference.js';
import { brand } from './brand.js';
import { studio } from './studio.js';
import { beats } from './beats.js';
import { snapshot } from './snapshot.js';
import { compare } from './compare.js';
import { timeline } from './timeline.js';
import { resolve } from './resolve.js';
import { transcribe } from './transcribe.js';
import { attach } from './attach.js';
import { capture } from './capture.js';

export const subCommands = {
  render,
  init,
  diagnose,
  validate,
  samples,
  verify,
  style,
  reference,
  brand,
  studio,
  beats,
  snapshot,
  compare,
  timeline,
  resolve,
  transcribe,
  attach,
  capture,
};
