// The prose of the poster, the merged scopes, the template fonts and the declared fields. Attached by
// describeSchemaDocs() (schema-docs.ts), keyed by schema then path.
import { TEMPLATE_FONT_MAX_BYTES } from '../core/html/template-fonts';
import { DEFAULT_MAX_ITEMS } from './fields.schemas';

export const CONFIG_DOCS: Record<string, Record<string, string>> = {
  PosterFooterSchema: {
    html: 'Footer markup (the HTML layer subset), filled with the {{ poster.* }} placeholders.',
    css: 'Footer stylesheet.',
    height: 'Footer height in px at the video width; 0 means no footer.',
  },
  PosterSchema: {
    '': 'The still written next to the render: where it is taken and an optional HTML footer strip.',
    at: 'Poster moment: seconds or a time reference on the video.',
  },
  CoverSchema: {
    '': 'Frame 0 of the video replaced by the frame at a moment, so an inline player shows a drawn frame before play.',
    at:
      'Moment of the video shown as its first frame, so an inline player shows a drawn frame before play: ' +
      'seconds, or a time reference such as intro.end-0.6, clamped to the end of the video or 10 seconds. The ' +
      'frame count and the audio do not change.',
  },
  ScopeSchema: {
    project: 'The project block laid over the defaults (leclap.config.json: "evidence" reads its evidence block).',
    defaults:
      'The lowest layer. A value may be "{{ project.<path> }}" (null when the project has none); an ' +
      'object with "$when": "<path of the scope>" is null unless that path has a value.',
  },
  ScopesSchema: {
    '':
      'Merged scopes, read as {{ <scope>.<path> }}: the defaults, then the project block, then the ' +
      'values of the render, the later winning key by key (objects merge, lists replace, null switches ' +
      'a key off). Filled into partial ref variables before the partials expand, then everywhere else; ' +
      'a whole-string placeholder with no value, or null, drops its key.',
  },
  TemplateFontSchema: {
    '': 'A font face an HTML layer or drawn text can select by family.',
    family:
      'The family name HTML layers select it by (font-family: "Ubuntu") and drawn text selects it by ' +
      '(font: "Ubuntu" or { family, weight?, style? }); it wins over a bundled family of the same name.',
    src:
      "The font file: a path relative to the template's font roots (the CLI: the template's directory, " +
      'then --fonts; the MCP server: --fonts-dir) or the assets dir, an absolute path inside one of ' +
      'them, or a base64 data: URI. TrueType (.ttf), OpenType (.otf), WOFF (.woff) or WOFF2 (.woff2), ' +
      `at most ${TEMPLATE_FONT_MAX_BYTES / (1024 * 1024)} MB. ` +
      'WOFF2 is read by the Node engine only; convert it to .ttf for the browser or a phone.',
    weight: 'The weight this face is used for, 100..900 (default: the weight the file itself declares).',
    style: 'The style this face is used for (default normal).',
  },
  TemplateFontsSchema: {
    '':
      'Font faces the template brings for its HTML layers and its drawn text ({ family, src, weight?, ' +
      'style? }, one entry per weight/style of a family). An HTML layer selects one with font-family in ' +
      'its css, drawn text (kinetic, captions, title cards, comparison labels) with its font; it wins ' +
      'over a bundled family of the same name. Drawn text takes the nearest declared weight (the ' +
      'lighter on a tie). CSS @font-face is not supported: declare the face here.',
  },
  FieldSpecSchema: {
    options: 'enum values',
    items: 'list: the type of each item',
    properties: 'object: the named values it holds',
    maxItems: `list: at most (default ${DEFAULT_MAX_ITEMS})`,
    off: 'number/time: a value taken outside min..max, meaning off',
  },
  FieldsSchema: {
    '': 'Typed inputs filled into {{ name }}; a whole-string placeholder takes the typed value.',
  },
};
