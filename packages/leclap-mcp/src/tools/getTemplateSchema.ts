import type { McpServer } from '@modelcontextprotocol/server';
import { TemplateDescriptorSchema, motionCatalog } from 'ffmpeg-video-composer';
import { z } from 'zod';

// Every fx primitive the engine lowers, named in the guide (derived, so a new primitive is listed with no edit).
const FX_EFFECTS = Object.keys(motionCatalog().fx.primitives).join(', ');

// Short authoring guide prepended to the JSON Schema so an agent knows how to read it.
const GUIDE = [
  'Template authoring guide:',
  'Use meta.creativeDirection for a 1..4000-character authoring brief: audience, hierarchy, typography, ' +
    'palette, motion, pacing, avoidances and review criteria. Implement it through explicit section settings ' +
    'and motion; metadata never changes rendering automatically. Keep rendered copy separate. ' +
    'Review entrance, settling, readable hold and ending against the brief. Vary composition by scene purpose.',
  'A template has an optional top-level `global` (project-wide defaults) and an ordered `sections` ' +
    'array — each section becomes a clip and they are composed in order.',
  'Each section has a `name`, a `type` (video, project_video, form, color_background, ' +
    'image_background, music), optional `options`, and optional `filters`/`inputs`/`maps`.',
  'All durations are in SECONDS (options.duration, transition.duration, audioFade durations, etc.); ' +
    'options.duration may also count beats of global.beats as { beats: n } or { bars: n }.',
  'A structured-sugar layer sits above raw filters (prefer it over raw filters): `transition` ({type: an xfade name ' +
    'or "cut", duration?}) on global and/or per section; `look` (cinematic/warm/cool/vintage/noir/' +
    'vivid/dreamy) and `grade` (brightness/contrast/saturation/gamma/hue/temperature/tint/colorBalance/blur/denoise/sharpen); `motion` ' +
    '(kenburns [image_background only], rotate, crop, flip); audio polish via global.audio ' +
    '(sourceVolume, musicVolume, normalize, ducking) and options.audioFade; color_background `layers`; ' +
    'and project_video `framingGuide` (a recording-UI overlay, never rendered). They compile to ' +
    'ordinary on-device-safe FFmpeg filters. `filters[]` remains the raw escape hatch (FFmpeg-native keys), ' +
    'allow-listed: only file-free filters (drawtext, drawbox, fade, scale, crop, pad, overlay, vignette, eq, ' +
    'hue, blur…) with their listed options pass; anything else is filter_not_allowed (get_capabilities ' +
    'rawFilters). Only the operator can lift it, for trusted local templates (--allow-raw-filters).',
  'Motion system: section `kinetic` blocks (maxLines refuses copy that wraps further: kinetic_too_many_lines) animate copy natively per word or ' +
    'glyph (cascade, rise, drop, slide, pop, impact, tracking-in, typewriter, scramble, wave, highlight, counter, ' +
    'split, fade) with accents and exits; easings add springs (spring(k,c)), cubic-bezier, named curves and ' +
    '$tokens ($snappy, $bouncy, $expo…); `animate` keyframe tracks drive x/y/opacity/scale on drawtext filters ' +
    'and x/y/scale/scaleX/scaleY/rotate/opacity on image, animation and html inputs (options.animate, options.origin); ' +
    'global.motion holds tokens and the energy dial; global.seed makes every random-looking choice repeatable. ' +
    'Kinetic `trail` adds echo smears; section `graphics` add hits (flash, glitch, focus), shapes and data / ' +
    'broadcast graphics (progress, ticker, bars-chart), `path` lines that draw themselves (points, circle, arc, ' +
    'wave or SVG d, with a head dot), `shape` fills a preset (star, polygon, heart, arrow, blob, rect) or a closed ' +
    'SVG d (viewBox maps an icon path into x/y/width/height) with color or gradient and an optional stroke, ' +
    'moved by the layer tracks (animate, origin) or with its outline drawn on (stroke.draw); a shape the segment ' +
    'cannot take is reported at render as shape_unavailable, and the render log also reports shape_downsampled, ' +
    'shape_too_large, shape_color and shape_draw_unavailable (outline up to 20,000 points; oversized shapes are ' +
    'skipped with shape_too_large); `type: "fx"` graphics are procedural light primitives ' +
    `and marks on a \`target\` (a card rect, pane, layer or kinetic block), effect one of: ${FX_EFFECTS}. ` +
    'Compose them by ' +
    "tuning each one's parameters (shape, colour, intensity, timing, repeat, seed) for the template instead " +
    'of using one stock look (get_motion_catalog → fx lists every field and when to use it); ' +
    'designed transitions include whip-left/right/up/down, drip (paint drips over the cut, color), bands ' +
    '(colour bands sweep across), spin / spin-ccw (the scene turns and zooms, the next one settles upright), zoom-blur (zoom-through with a radial blur on a beat), glitch / rgb-split / flash (beat cuts: a tear, a colour-plane wipe, a white ' +
    'flash; flash takes color), film-burn (an orange burn blooms from an edge, whites out the cut and decays) / light-leak (a soft warm leak sweeps through a dissolve), iris shape (star, heart, rounded-square) and zoom-through `through` a letter ' +
    'counter or shape; kinetic `clip` and layer options.clip reveal out of an invisible slot; ' +
    '`lowerThird.style` picks clean-bar, side-rule, kicker, stack-bars or pill. ' +
    'Call get_motion_catalog for presets, defaults, art-direction rules and a starter.',
  "Compose motion, don't pick it: derive it from meta.creativeDirection (audience, brand, energy), write a motion " +
    'intent per section, build each from engine primitives (kinetic, animate tracks with ease tokens or springs, ' +
    'camera, designed transitions, graphics, fx, roles, beats/cues for timing), then tune their parameters: never ' +
    'all defaults. Keep one or two signature moves per video. The library animations (inputs[] of type ' +
    '"animation" pointing at animations/*.apng: shine sweep, confetti, light leak…) are samples, a last resort; ' +
    'get_motion_catalog → samples names the primitives that replace each. validate_template flags stock motion ' +
    '(fx_untuned, effect_repeated, library_animation_sample, effect_off_theme, decor_overload).',
  'Masks, layouts and scripts: a kinetic block can `fill` its letters with a gradient, a texture image and/or a ' +
    'shimmer `sweep`; Arabic/Hebrew/Indic copy animates per line (bundled fonts noto-arabic, noto-hebrew). A ' +
    'section `layout` composes several media in one frame: { type: "split", sources: [...] } panes or ' +
    '{ type: "before-after", before, after, wipe }; a source is a section name (its colour, picture, video or ' +
    'clip), a media URL or a #colour. { type: "comparison", panes: [before, after], duration } lays two captures side by side; the section ' +
    'duration is derived (duration + slowmo stretch + hold, plus duration again for focus.mode ' +
    '"overview-then-focus"). hold { at, for } freezes the source frame at "at"; focus { rect: [x, y, w, h], at?, ' +
    'until?, ramp?, scale?, mode? } zooms into the rect while the hold shows (defaults: the hold window, ramp 0.4 s, ' +
    'a scale that fits the rect, up to 4); slowmo { at, span, factor } plays a span at "factor" speed (0.5 is half ' +
    'speed); spotlight { rect, dim?, color?, follow? } veils everything but the rect during the hold. focus and spotlight take rects: [before, after] for one rect per pane; focus.delay waits that long into the hold and keeps the zoom inside it, focus.padding keeps a margin (scale becomes a cap), focus.frame "pane" zooms the letterbox too; spotlight.follow and outline { rects, colors?, thickness? } draw on each pane before the zoom, for the whole hold. A section with a hold gets the cue "hold" (hold.at, after the overview pass), unless it names one. Rects are capture ' +
    'pixels (space "source") or output-frame pixels (space "canvas"); geometry sets padding, gap, top, bottom, pane ' +
    'and letterbox, and portrait captures get narrow centred panes. panes[].label draws a pill above the pane and panes[].chip a badge beside it (accent sets the pill colour; labels { font, size, chipSize, color, chipColor } styles them; labelHeight sets the pill height; geometry.border draws a square border of that many px around each pane, geometry.borderColor its colour). A hold names the cues hold and hold-end; the options.anchor of an input { pane, edge: above|below, gap } places it beside a pane, as wide as it. The captures are probed before the render: a capture shorter than ' +
    'trim.from + duration is refused (comparison_source_too_short), as are captures of different size (comparison_source_mismatch) or a ' +
    'source rect outside the capture (comparison_rect_outside_source). A graphic target { pane: 0|1, rect: [x, y, w, h] } frames a rect ' +
    'of a capture on its pane. reveal: "wipe" lays both captures in one pane where a divider sweeps across the hold ' +
    'and uncovers the after (both captures the same size; one shared focus or spotlight rect). { type: "walkthrough", ' +
    'source, trim?, redact?, geometry?, focus? } shows one capture in a pane of a colour section for its ' +
    'options.duration; focus { style: highlight | spotlight | zoom, steps: [{ at, rect? }] (1 to 4), ramp?, color?, ' +
    'thickness?, dim?, scale?, padding? } points at a capture region per step (a box, a dim around it, or a camera ' +
    'that zooms onto it); a probed capture a rect leaves is refused (walkthrough_rect_outside_source). Layers (image, animation, html) take options.blend (normal, multiply, ' +
    'screen, overlay, add, darken, lighten, difference) and options.motionBlur (true or { shutter 0..360, ' +
    'samples 2..16 }) on layers moved by animate tracks; kinetic blocks take motionBlur on travelling presets. ' +
    'options.clip cannot combine with a non-normal blend or motionBlur (schema error); clipped or filled kinetic ' +
    'blocks and entrance presets are not blurred. validate_template advises motion_blur_static and ' +
    'motion_blur_ignored; a build without blend or tmix falls back at render time (blend_unavailable, ' +
    'motion_blur_unavailable in the compile log). removeBlack: true on a layer or a global.animations entry ' +
    'drops the black of a black-background clip (.apng, .webp, .gif or .webm; an .mp4 animation input is skipped, ' +
    'convert it to .webm, validate_template advises animation_format_unsupported; sparks, fire, light leaks): a ' +
    'screen blend that adds the light and nothing where it is black, not a key, so dark or opaque artwork ' +
    'washes out; opacity scales the light; beside it blend can only be screen or add, and clip or mask ' +
    'cannot combine with it; a build without blend keys the black with colorkey instead (blend_unavailable).' +
    ' Masks: an image, animation or html input takes options.mask and a video / project_video section takes ' +
    'options.mask: a shape { type: "rect" | "ellipse" | "path", … } in px, or a track matte `layer` (another input ' +
    'of the section, read as alpha or luma, not drawn itself), with invert, feather (px) and animate tracks (x, y, ' +
    'scale, scaleX, scaleY, rotate) on shapes; a section mask shows `background` outside and layers draw on top. ' +
    'validate_template reports mask_layer_unknown, mask_layer_shared, mask_with_composite (a mask next to a ' +
    'non-normal blend or motionBlur), mask_path_invalid, mask_too_large and, for a ' +
    'build without alphamerge, mask_unavailable; get_motion_catalog compositing.masks lists the fields.',
  'Word-timed captions: section `subtitles` takes speech-to-text `words` [{text,start,end}] (grouped into phrases ' +
    'by `group`: pauses, sentence ends, maxWords, maxSeconds), authored `cues` [{at,end,text,words?}] or an inline ' +
    '`srt`. A caption DNA `style` (clean, loud, keynote, documentary, boxed, neon) sets font, colours, case, ' +
    'legibility and `karaoke` (word, fill, pop or false); each cue is shrunk to fit `maxLines` balanced lines, ' +
    'split when it still overflows, held for `minDuration`, and kept inside the global.platform safe zones. ' +
    '`crown` ("auto" or a phrase) enlarges the one payoff line. validate_template reports caption_split / ' +
    'caption_shrunk / subtitle_past_end in motionWarnings. `renderer` "html" draws the same captions through the ' +
    'HTML layers (CSS rounded plates, soft shadows) instead of the default "drawbox". The caption sugar also ' +
    'accepts wrap ("balanced") and fit.',
  'Motion roles: tag elements with `role` (micro, panel, camera, headline, accent, mascot) on kinetic blocks, ' +
    'graphics, drawtext filters, titleCard, lowerThird and camera instead of hand-picking eases; the role fills ' +
    'the ease (and duration) the element leaves unset, global.motion.roles overrides a role, and `$role.<name>` ' +
    'works as an ease or keyframe-duration token. Give each section a one-sentence `purpose` and a narrative ' +
    '`role` (hook, problem, product-intro, reveal, proof, cta, outro, bridge): metadata, never rendered; ' +
    'meta.brief or meta.requirePurpose makes validate_template warn section_without_purpose.',
  'Footage editing (video / project_video): options.fit cover|letterbox|blur|off (blur keeps the whole picture ' +
    'over a blurred, dimmed copy; options.fill tunes it), options.focus anchors a cover crop (left/right/top/' +
    'bottom, {x,y}, or keyframes that pan), options.clip {from,to} picks the in/out points in SOURCE seconds, ' +
    'options.speedRamp takes a preset (hero, montage, bullet, flash-in, flash-out) or [{at,speed,ease}] keys, ' +
    'options.freeze [{at,hold,flash}] holds frames. Ramps and freezes change the section length. ' +
    'get_motion_catalog lists footage presets and rules.',
  'Poster: global.poster { at?, footer? { html, css?, height 0..400 } } shapes the WebP still written next to ' +
    'the video by `leclap render --poster` and by compose_video `poster` (default: the middle of the first comparison hold). Footer placeholders: ' +
    '{{ poster.name }}, {{ poster.duration }}, {{ poster.megabytes }}, {{ poster.progress }}.',
  'Delivery platforms: set global.platform (tiktok, reels/ig, shorts/yt-shorts, youtube, x/twitter, linkedin, ' +
    'facebook, square-feed, instagram-feed/ig-feed, pinterest) when the video has a destination. It defaults the orientation (portrait for ' +
    'tiktok/reels/shorts, feed 4:5 for instagram-feed, tall 2:3 for pinterest), lifts the default caption above the app UI, aims loudnorm at the platform loudness, ' +
    'and validate_template then warns platform_ui_overlap (text under the app UI, per-edge safe zones such as ' +
    "TikTok's bottom 22%), platform_duration_exceeded and platform_fps_mismatch. get_motion_catalog lists " +
    'platforms[] with safe zones, max duration and loudness.',
  'Resolution: global.resolution (720p | 1080p | 4k; 4k renders 3840x2160 here, slower and heavier) sets the ' +
    'short side of the frame for every orientation: landscape 1280x720 / 1920x1080, portrait 720x1280 / 1080x1920, ' +
    'square 720x720 / 1080x1080, feed (4:5) 720x900 / 1080x1350, classic (4:3) 960x720, cinema (21:9) 1680x720, ' +
    'tall (2:3) 720x1080; global.aspect "W:H" (integers, 1:4 to 4:1, else aspect_invalid / aspect_out_of_range) renders any other ' +
    'ratio the same way. Omitted: 720p, and square 1080p. Write pixel values (font sizes, strokes, offsets) ' +
    'for the default size: they grow with the frame, so a 1080p render has the same layout, only sharper. ' +
    'compose_video { resolution } overrides it for one render.',
  'Emoji in any drawn text (captions, title cards, lower thirds, kinetic blocks, drawtext filters) render as ' +
    'bundled colour images composited into a measured gap, sharing the text timing, motion and fades ' +
    '(global.emoji "image", the default). About 250 common emoji ship (faces, hands, hearts, symbols, arrows, ' +
    'flags, keycaps, skin tones); validate_template warns emoji_missing_asset for one without an image (it is ' +
    'stripped) and emoji_overlay_cap past 24 per section. global.emoji "strip" drops them, "error" rejects them.',
  'One story, several formats: top-level `formats` ({ landscape?, portrait?, square?, feed?, classic?, cinema?, tall? }) holds per-orientation ' +
    'compositions, each a deep-merge patch ({ global, sections: { "<name>": patch | { remove: true } } }; arrays ' +
    'replace, or patch by element id with { byId: { "<id>": patch | { remove: true } } }). Any value may be ' +
    '{ "$format": { landscape, portrait, square, feed, classic, cinema, tall, default } } (feed and tall fall back to portrait, classic and cinema to landscape, a custom aspect to the nearest of the three, then default). Recompose, do not crop: vertical = fewer elements, ' +
    'larger type, its own camera path; square = tighter type, shorter holds. compose_video { format } renders one; ' +
    'validate_template checks every declared format. get_motion_catalog lists formats.merge.',
  'Text reveal easing accepts linear, ease-out, ease-in-out and ease-out-back. Back easing overshoots travel by ' +
    'about 10% while alpha remains bounded; leave space around the resting position and use it selectively. ' +
    'For per-word blur-rise, split-slide or elastic-stagger motion, animate the words of an HTML layer ' +
    '(inputs[].type "html" with a motion map) or use a `kinetic` block.',
  'Audio polish: `options.voice` (clean, broadcast, warm, rumble-cut, room-gate) cleans recorded speech on ' +
    'video/project_video sections; `options.audioAutomation` and `global.audio.automation` ([{ at, volume, ease? }], ' +
    'time references allowed) shape the clip sound and the music bed (music automation runs before ducking); ' +
    'section `sfx` / `global.sfx` ([{ id, at, volume? }]) place bundled sound effects (whoosh, swoosh-short, hit, ' +
    'boom, riser, click, tick, pop, shutter, ding, glitch, sparkle, thud, zap, notification, keystroke, blip, ' +
    'rise-short, coin, drum-roll, heartbeat, clap, snap, success, error, swoosh-long, sub-drop, reverse-cymbal, ' +
    'water-drop, whistle-up, camera-focus, paper, tada; riser, rise-short, drum-roll and reverse-cymbal end at ' +
    '`at`) and ' +
    '`global.audio.sfx: "auto"` places ' +
    'them from the motion. get_motion_catalog lists audio.sfx with when to use each sound. A cue may carry a ' +
    'composed `sound` instead of `id` ({ at, sound: { layers: [{ source: tone|noise|strike|silence, pitch, ' +
    'envelope, filter, drive, gain, pan, delay, repeat }], length?, anchor?, fx? } }) or a varied library sound ' +
    '({ sound: { preset, pitch?, length?, brightness?, room? } }): synthesized deterministically (seeded by ' +
    'global.seed and the cue path), bounded to 4 s and 8 layers, peak-normalised like the library. Measure one ' +
    'with analyze_sound; get_motion_catalog audio.compose has recipes by role.',
  'Music timing: call analyze_music on the music file for bpm, offset, beatsPerBar, confidence, usable and ' +
    'cues (build, drop, end); set global.beats to { bpm, offset, beatsPerBar } and put the drop into the cues ' +
    'of the section playing then, so "beat:n", "bar:n" and "cue:drop" land on the music. Section lengths may ' +
    'be options.duration { beats: n } / { bars: n }. global.beats { analyze: "music" } measures the track at ' +
    'compose time on this Node server. When usable is false (calm or ambient music), pace by phrases instead of beats.',
  'Captions from speech: subtitles { transcribe: { from?: "self" | section, language? } } is pinned into ' +
    'subtitles.words by compose_video (whisper.cpp on this server); or call transcribe_media on the clip and pin ' +
    'the words yourself (subtract clip.from). Transcribe once, then pin; have the user review low-confidence words.',
  'Recorded footage (video/project_video): look accepts { preset, strength } for the LUT looks; grade.lut ' +
    '{ url, strength? } applies a user .cube (e.g. Log → Rec.709) first; options.trimSilence cuts silent edges ' +
    'and long pauses (Node analysis; elsewhere pass options.keep [[from,to],…]; trimSilence.fillers {} ' +
    'also cuts "euh"/"um" hesitations in the language detected (20 known, ja/zh/hi included), opt-in, found by whisper.cpp and cut on the audio, it misses some); cutaways[] overlay B-roll ' +
    '({ url, at, duration, from?, audio: a|b|mix, fit }) while the main clip keeps running (keep/trimSilence/' +
    'cutaways do not combine with clip/speedRamp/freeze). probe_media reports hdr/vfr/rotation; ' +
    'get_motion_catalog lists footage.take rules.',
  'HTML layers: an inputs[] entry { name, type: "html", html, css?, width, height, options } lays out a card, ' +
    'badge, price tag or stat row with HTML + CSS (flexbox subset: tag/.class/descendant selectors, Satori) and ' +
    'composites it like an image: options.position/scale/motion/start/duration as usual. {{ field }} values are ' +
    'HTML-escaped; $color.*/$font.* tokens work inside css; fonts come from the registry or from global.fonts ' +
    '[{ family, src, weight?, style? }] (a brand .ttf/.otf/.woff/.woff2 in the fonts or media dir, or a data: URI; ' +
    'CSS @font-face is not supported) selected by font-family, and by the font of kinetic text, ' +
    'subtitles, captions, title cards and comparison labels ("font": "Brand" or { family, weight? }); images from template ' +
    'assets (no remote URLs, no scripts). Node, the browser and the phone render them, byte for byte alike; a ' +
    'host with no rasteriser registered reports html_unavailable. ' +
    'validate_template warns html_unsupported_css/markup, html_font_unknown, font_unused, html_missing_field and (measured) ' +
    'html_overflow; get_motion_catalog html lists the subset and recipes; render_frames previews the layer. ' +
    'Per-element motion: tag elements data-motion="name" and add motion { name: { x|y|scale|scaleX|scaleY|rotate|opacity|blur: ' +
    'keyframes, stagger: seconds } } on the input, so items come in one after another (scaleX/scaleY scale about ' +
    'transform-origin, e.g. left center for a sweep; blur is pixels, 0 to 64; key times are layer ' +
    'seconds from options.start; a reference like "end - 2" names a section moment and is converted); the card renders as a ' +
    'frame sequence over the animated span (8 s, 240 frames, 48 elements at most: html_motion_too_long, ' +
    'html_motion_too_many_targets; html_motion_unmatched for a name no element carries). ' +
    'get_motion_catalog html.recipes.staggeredList is a starting point.',
  'Note: any non-"cut" transition triggers a full-timeline re-encode (costly on WASM/on-device); ' +
    'cut-only templates use a fast stream-copy concat.',
  'Strings may contain `{{ variables }}` (from global.variables), `{{ colorN }}` (1-indexed from ' +
    'colorsList), and `{{ form_field }}` placeholders, all resolved at compose time. global.fields declares typed ' +
    'inputs filled into `{{ name }}`; a `list` field (items, minItems, maxItems 24 by default, 64 at most) takes an ' +
    'array and an `object` field (properties) an object in `fields`, read as `{{ name.key }}` or ' +
    '`{{ name.0.key }}`; a list or object alone in a whole-string placeholder keeps its type, inside text it is ' +
    'field_structured_in_text, and a key the object does not declare is field_unknown_key. A section (or partial ref) with ' +
    '`repeat: { over: "<list field>", as?: "item" }` renders once per list item, `{{ item.<path> }}` and ' +
    '`{{ item.index }}` filled per copy; an empty or unknown list is repeat_empty / repeat_unknown_list. Partial ref ' +
    '`variables` may be typed: a number, boolean, list or object alone in a whole-string placeholder keeps its type, null leaves the slot out. ' +
    'A template section (or partial ref) takes "$when" too: it is kept only when every test holds ("name", "!name" or "name=value", or a list of up to 8) on the declared fields, and one naming nothing known is section_when_unknown. ' +
    'An entry of the graphics, inputs or filters of a section, and of global.animations, takes the same "$when" and is dropped from its list when it fails; a time reference to an element only a dropped one carried is when_reference_dropped. ' +
    'Author variants (with or without a price badge, one side or two) as one template with gated branches, not one template per variant. ' +
    'A part a viewer may leave out (a logo sting, an end card, an optional clip) is gated on a toggle field: an enum with options ["on","off"] and default "on", read by "$when": "<field>=on"; builders show it as an include switch. ' +
    'In a partial definition an object with "$when":"name" (or a list of names) is dropped while a named variable is null, false or an empty text ' +
    '("name=value" also needs that value, a leading ! negates: "!style=kinetic"), a variable { "$first": [cases] } takes the first case whose $when holds (a given value or content carrying $first is content_structure), and ' +
    '"escape":true treats every variable as untrusted copy: escaped in an html layer `html`, refused (partial_variable_unsafe) in `css`, ' +
    'a style element, a style attribute or an unquoted attribute when it holds { } ; < > url( image-set( expression( @import, a backslash or ' +
    'a comment (unquoted attribute: also a space, a quote or =), and in a raw filter value (filters[].values.<key> but text, filters[].value, filters[].type) when it holds a filtergraph separator. A partial may hold `variants` (named variable sets); a ref picks one with "variant":"portrait". ' +
    'Typed variables, $when checks and the sections refs bring in share one budget per template expansion (partial_variables_too_large / _too_deep); the expansions and fills of one tool call (partials, repeat, scopes, fields) write at most 64 000 000 characters and reach at most 2 000 000 nodes, each copy a shared ref splices in counted (partial_expansion_too_large). ' +
    "A ref's `variables` are pre-filled before the partials expand: from a merged scope or `{{ project.* }}` (any value in an escaping partial, elsewhere only a value holding no text: a text keeps its placeholder and is guarded where it lands), from a declared " +
    'field in an escaping partial, from the repeat item; a whole-string placeholder takes the typed value, with no value its key is dropped ' +
    '(the partial default applies, null switches the feature off), inside text it is prefill_unresolved, and a value carrying a placeholder is ' +
    'prefill_placeholder_in_value. `global.scopes: { "<name>": { project?: "<block>", defaults?: {…} } }` declares a merged scope read as ' +
    '`{{ <name>.<path> }}`: defaults, then the project block, then `fields` (objects merge, lists replace, null switches a key off; in defaults a ' +
    '"$when" test may compare "path=value" or negate with "!", { "$first": [cases] } keeps the first open case, and a template string may write a ' +
    'scalar of the scope, guarded where it lands when content set it, also through a non-escaping partial ref (into an escaping one: ' +
    'prefill_scope_text_in_escaping_ref); content carrying $first or $when is content_structure; self-references fill in dependency order, a loop is scope_reference_loop); outside ' +
    'refs a whole-string placeholder that is null or missing drops its key (scope_unresolved inside text); a scope value is escaped in a layer `html`, ' +
    'refused in a raw filter value when it carries filtergraph separators (scope_unsafe_value) and when it carries a placeholder (scope_placeholder_in_value).',
  'project_video sections need user-supplied clips passed at compose time; the JSON Schema below is ' +
    'the authoritative shape.',
  '`effect` sections need a host renderer and @leclap/mcp ships none: validate_template and compose_video refuse them ' +
    'with effect_backend_unavailable. Animate the look with an HTML layer (inputs[].type "html" with a motion map).',
  "To remake a reference video's format, call extract_structure on it and build one section per listed shot, in order; " +
    'extract_style gives its palette.',
  'Author the descriptor from this schema — keep it premium and use only on-device-safe filters. ' +
    'For an animated intro that FFmpeg filters cannot produce, animate an HTML layer (inputs[].type "html" ' +
    'with a motion map). Run validate_template (no render) to check it before compose_video.',
].join('\n');

function describeSchema(): string {
  const jsonSchema = z.toJSONSchema(TemplateDescriptorSchema);

  return `${GUIDE}\n\nJSON Schema:\n${JSON.stringify(jsonSchema, null, 2)}`;
}

function fallbackText(): string {
  return `${GUIDE}\n\n(The machine-readable JSON Schema could not be generated. Consult docs/template-configuration.md for the full field reference.)`;
}

function buildText(): string {
  try {
    return describeSchema();
  } catch {
    return fallbackText();
  }
}

export function registerGetTemplateSchema(server: McpServer): void {
  server.registerTool(
    'get_template_schema',
    {
      title: 'Get Template Schema',
      description:
        'Return the JSON Schema for a template descriptor plus a short authoring guide. Use this to ' +
        'understand the full set of fields when building or editing a template for compose_video.',
    },
    () => ({
      content: [{ type: 'text', text: buildText() }],
    })
  );
}
