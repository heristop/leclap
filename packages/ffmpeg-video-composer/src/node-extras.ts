// Feature exports of the Node entry, kept out of index.ts for its line budget: per-format compositions
// (core/formats), probed media traits, and music analysis (the platform-neutral analyzer, and decoding a file with FFmpeg first).
export * from './core/formats';
export { analyzeBeats, detectOnsets, MIN_CONFIDENCE, type BeatAnalysis, type MusicCues } from './core/audio/beats';
export { applyMusicAnalysis, beatsFromAnalysis, type MusicAnalysis } from './core/audio/apply-analysis';
export { analyzeMusicFile, type AnalyzeMusicOptions } from './services/beats-analysis-node';
export { decodeMonoPcm, ANALYSIS_SAMPLE_RATE } from './platform/ffmpeg/decode-pcm-node';
// Probed source traits (HDR transfer, bit depth, VFR, rotation), shared with the MCP probe_media tool.
export { mediaTraits, type ProbeVideoStream } from './core/footage/media-traits';
// The FFmpeg capability doctor (`leclap diagnose --json`, MCP get_capabilities).
export * from './platform/ffmpeg/capability-exports-node';
// Partial expansion with its advisories (partial_compressed) and structured failures.
export { expandPartialsReport, PartialError, type PartialFinding } from './core/partials';
// Frame snapshots, comparisons, the whole-video timeline and catalog search (services/snapshot-api-node.ts).
export * from './services/snapshot-api-node';
// The WebP poster `leclap render --poster` writes next to the video (global.poster).
export {
  renderPoster,
  defaultPosterTime,
  posterTime,
  PosterError,
  type PosterResult,
  type PosterErrorCode,
} from './services/poster-node';
// The template as the render drew it (fields expanded, format resolved): the poster moment is read from it.
export { posterDescriptor, type PosterDescriptorOptions } from './core/poster/poster-plan';
// The looping WebP preview `leclap render --preview` writes next to the video, and the FFmpeg the platform selected.
export {
  renderPreview,
  previewWindow,
  PreviewError,
  PREVIEW_DEFAULTS,
  type PreviewOptions,
  type PreviewResult,
  type PreviewErrorCode,
} from './services/preview-node';
export { selectedFfmpeg } from './platform/ffmpeg/selected-binaries';
// The walkthrough cursor's pointer tracks (the CLI reads a content file's track files with it).
export {
  parseCursorTrack,
  CURSOR_MAX_EVENTS,
  type CursorTrack,
  type CursorEvent,
  type ParsedCursorTrack,
} from './core/cursor/cursor-track';
export { PosterSchema, type Poster } from './schemas/poster.schemas';
// Agent-facing helpers shared with @leclap/mcp and the web builder: RFC 6902 patches over a template and
// plain-text validation findings (template revisions come with core/determinism).
export {
  applyJsonPatch,
  parsePointer,
  JsonPatchError,
  JSON_PATCH_MAX_DEPTH,
  type ApplyJsonPatchOptions,
  type JsonPatchErrorCode,
  type JsonPatchOperation,
} from './core/json-patch';
export { findingLine, invalidTemplateText, summarizeErrors } from './services/validation-format';
// Sound synthesis (pure): render and measure a composed `sound` or a varied library preset (MCP analyze_sound).
export * from './core/audio/sound-api';
// Typed template fields (`global.fields`): coercion, resolution, advisories and the resolved descriptor.
export * from './core/fields';
export { fieldAdvisories } from './services/field-advisories';
export { resolveTemplate, type ResolvedTemplate } from './services/resolve-template';
export {
  FIELD_TYPES,
  FieldsSchema,
  type FieldType,
  type FieldSpec,
  type TemplateField,
  type FieldsDeclaration,
} from './schemas/fields.schemas';
// Template links: a descriptor in the web builder's URL fragment (leclap studio, MCP open_in_builder).
export * from './core/template-link';
// Auto-captions: the platform-neutral transcript helpers, and whisper.cpp transcription on Node
// (services/transcribe-node): one media file, or a template's `subtitles.transcribe` requests pinned.
export * from './core/captions/transcript-exports';
export {
  transcribeMediaFile,
  fileDigest,
  type TranscribeMediaOptions,
} from './services/transcribe-node/transcribe-media-node';
export {
  transcribeTemplate,
  clipOfSection,
  type TranscribeTemplateOptions,
  type TranscribeTemplateResult,
} from './services/transcribe-node/transcribe-template-node';
export { detectSpokenLanguage, type DetectLanguageOptions } from './services/transcribe-node/detect-language-node';
export type { DetectedLanguage } from './core/footage/detection-window';
export {
  planTakeTrim,
  clipSilenceThreshold,
  type TakeTrim,
  type PlanTakeTrimOptions,
} from './services/transcribe-node/plan-take-trim-node';
export { pinFillers } from './core/footage/filler-pin';
export {
  WHISPER_MODELS,
  DEFAULT_WHISPER_MODEL,
  ensureWhisperModel,
  whisperCacheDir,
  cachedModels,
  type WhisperModelName,
} from './services/transcribe-node/whisper-models';
export {
  detectWhisperBackend,
  transcriberUnavailable,
  type WhisperBackend,
} from './services/transcribe-node/whisper-detect';
export {
  findWhisperGap,
  WHISPER_PROJECT,
  type WhisperGap,
  type WhisperNeed,
} from './services/transcribe-node/whisper-gap';
export {
  whisperNeeds,
  type TemplateWhisperNeed,
  type WhisperNeedsOptions,
} from './services/transcribe-node/whisper-needs';
export type { TranscriptPin } from './director/transcription';
export type { FillerRecord } from './schemas/transcribe.schemas';
export type { TrimSilence } from './core/types';
// The project file (leclap.config.json), the evidence config and the content-file schemas.
export { ProjectFileSchema, PROJECT_BLOCK_SCHEMAS, projectFileJsonSchema } from './schemas/project-file.schemas';
export { EvidenceConfigSchema, evidenceConfigJsonSchema, type EvidenceConfig } from './schemas/evidence.schemas';
export { contentJsonSchema, fieldJsonSchema } from './services/content-schema';
export type { ProjectFile } from './schemas/project-file.schemas';
// Registered JSON effects: the reference schema and the resolver a desktop host runs before compiling.
export { EffectReferenceSchema, JsonValueSchema } from './schemas/effect-reference.schema';
export type { EffectReference, JsonValue } from './schemas/effect-reference.schema';
export { EffectSectionSchema } from './schemas/section.schemas';
export type { EffectSection } from './schemas/section.schemas';
export { resolveTemplateEffects } from './core/resolve-template-effects';
export type {
  EffectRenderResult,
  EffectRenderer,
  ResolveTemplateEffectsOptions,
  ResolvedEffectProvenance,
  ResolvedTemplateEffects,
} from './core/resolve-template-effects';
// The evidence capture helpers (pointer recorder, rect converters) a Playwright flow drives; Node only.
export * from './services/capture';
