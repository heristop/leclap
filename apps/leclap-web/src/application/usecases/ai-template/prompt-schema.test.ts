import { describe, expect, it } from 'vitest';
import { templateDescriptorJsonSchema } from 'ffmpeg-video-composer/src/schemas/template.schemas.ts';
import { promptSchema } from './prompt-schema';

describe('promptSchema', () => {
  const full = JSON.stringify(templateDescriptorJsonSchema);
  const trimmed = JSON.stringify(promptSchema(templateDescriptorJsonSchema));

  it('drops the composed-sound vocabulary (MCP agents author it), keeping library sound ids', () => {
    expect(full).toContain('#/$defs/Sound"');
    expect(trimmed).not.toContain('#/$defs/Sound');
    expect(trimmed).not.toContain('"SoundEnvelope"');
    expect(trimmed).toContain('"whoosh"');
    expect(trimmed.length).toBeLessThan(full.length);
  });

  it('requires a library id on every sound effect once the composed sound is gone', () => {
    const schema = promptSchema(templateDescriptorJsonSchema) as {
      properties: { global: { properties: { sfx: { items: Record<string, unknown> } } } };
    };
    const cue = schema.properties.global.properties.sfx.items;

    expect(cue.required).toEqual(['at', 'id']);
    expect(cue.oneOf).toBeUndefined();
    expect(Object.keys(cue.properties as object)).not.toContain('sound');
  });

  it('drops the fields this browser cannot honour or a model should never author', () => {
    expect(full).toContain('"transcribe"');
    expect(trimmed).not.toContain('"transcribe"');
    expect(trimmed).not.toContain('"resolved"');
    expect(trimmed).toContain('"words"');
  });

  it('drops the walkthrough cursor: its track is recorded with a capture, never written by a one-shot generation', () => {
    expect(full).toContain('"cursor"');
    expect(trimmed).not.toContain('"cursor"');
    expect(trimmed).toContain('"focus"');
  });

  it('drops the comparison camera that follows the cursor and its tuning, keeping the spotlight that follows the zoom', () => {
    expect(full).toContain('"minDwell"');
    expect(trimmed).not.toContain('"minDwell"');
    expect(trimmed).not.toContain('"deadZone"');
    expect(trimmed).toMatch(/"follow":\{[^}]*"type":"boolean"/);
  });

  it('drops the walkthrough layout and its focus styles: a one-shot generation has no capture to explain', () => {
    const layouts = (schema: unknown) =>
      (
        schema as { $defs: { SectionLayout: { oneOf: { properties: { type: { const: string } } }[] } } }
      ).$defs.SectionLayout.oneOf.map((branch) => branch.properties.type.const);

    expect(layouts(templateDescriptorJsonSchema)).toContain('walkthrough');
    expect(layouts(promptSchema(templateDescriptorJsonSchema))).not.toContain('walkthrough');
    expect(layouts(promptSchema(templateDescriptorJsonSchema))).toContain('comparison');
  });

  it('drops the pane redaction, which needs coordinates of a recording, but keeps the wipe, hold and focus', () => {
    expect(full).toContain('"redact"');
    expect(full).toContain('"redactBlock"');
    expect(trimmed).not.toContain('"redact"');
    expect(trimmed).not.toContain('"redactBlock"');
    expect(trimmed).toContain('"wipe"');
    expect(trimmed).toContain('"hold"');
    expect(trimmed).toContain('"spotlight"');
  });

  it('keeps HTML layer inputs, which the browser draws', () => {
    expect(trimmed).toContain('"animation","image","html"');
  });

  it('leaves the input schema untouched', () => {
    const input = { properties: { transcribe: { type: 'object' }, words: { type: 'array' } } };

    expect(promptSchema(input)).toEqual({ properties: { words: { type: 'array' } } });
    expect(input.properties).toHaveProperty('transcribe');
    expect(JSON.stringify(templateDescriptorJsonSchema)).toBe(full);
  });
});
