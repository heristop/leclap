// The shared look + grade + letterbox block rendered inside the "Effects" disclosure of every visual
// section card (video / color / image). LookGallery writes `look`, RetroLookPanel its `lookTune` (a retro
// look's strength and options); GradePanel writes `grade`;
// LetterboxField writes `letterbox` (effects-pack cinemascope bars). Animation lives in its own
// sibling disclosure (AnimationGallery), not here.
import type { Grade, Letterbox, LookTune } from '../../templateEditorModel';
import { LookGallery } from '../LookGallery';
import { GradePanel } from '../GradePanel';
import { RetroLookPanel } from '../retro-look-panel';
import { LetterboxField } from './LetterboxField';

interface VisualEffectsProps {
  look: string | undefined;
  lookTune: LookTune | undefined;
  grade: Grade | undefined;
  letterbox: Letterbox | undefined;
  /** A new preset drops the previous look's tune (options belong to one look). */
  onLook: (look: string | undefined) => void;
  onLookTune: (tune: LookTune | undefined) => void;
  onGrade: (grade: Grade | undefined) => void;
  onLetterbox: (letterbox: Letterbox | undefined) => void;
}

export const VisualEffects = ({
  look,
  lookTune,
  grade,
  letterbox,
  onLook,
  onLookTune,
  onGrade,
  onLetterbox,
}: VisualEffectsProps) => (
  <div className="space-y-3">
    <LookGallery look={look} tune={lookTune} onChange={onLook} />
    <RetroLookPanel preset={look} tune={lookTune} onChange={onLookTune} />
    <GradePanel grade={grade} onChange={onGrade} />
    <LetterboxField letterbox={letterbox} onChange={onLetterbox} />
  </div>
);
