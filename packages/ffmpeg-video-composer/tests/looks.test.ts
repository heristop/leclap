import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  lookToFilters,
  gradeToFilters,
  motionToFilters,
  layersToFilters,
  letterboxToFilters,
} from '@/editor/presets/looks';
import type { Filter } from '@/core/types';
import { LOOK_PRESETS, LUT_LOOK_PRESETS } from '@/schemas/effects-visual.schemas';
import { cubeFor, LUT_NAMES } from '@/editor/presets/lut-library';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { assertSafeFilterOptions, assertSafeFilterValue } from '@/editor/utils/filter-option-guard';
import { validateTakeEdits } from '@/services/take-validation';
import type { Grade, MotionEffect, BackgroundLayer } from '@/schemas/template.schemas';

// ---------------------------------------------------------------------------
// NOTE on FormatterManager round-trips:
// FormatterManager is DI-injected (tsyringe) and requires a live container with
// project/template/segment/logger registrations. Instantiating it standalone
// without a DI container would require a complex mock harness. The exact ffmpeg
// string output is fully deterministic from the Filter shape alone — FormatterManager
// applies: value path → `type=value`; values path → `type=k1=v1:k2=v2` (with
// special-casing for color/text/duration keys). The exact string assertions below
// prove the filter shapes are correct by construction. To verify the round-trip
// manually: `new FormatterManager(...).formatMultipleTypesValue(f)` for value
// filters and `.formatMultipleTypesValues(f)` for values filters.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// lookToFilters
// ---------------------------------------------------------------------------

describe('lookToFilters', () => {
  it('returns [] for undefined', () => {
    expect(lookToFilters(undefined)).toEqual([]);
  });

  it('returns [] for unknown look', () => {
    expect(lookToFilters('unknown_look')).toEqual([]);
  });

  it('cinematic: eq with contrast/saturation/gamma + colorbalance', () => {
    const filters = lookToFilters('cinematic');
    expect(filters).toEqual<Filter[]>([
      { type: 'eq', value: 'contrast=1.12:saturation=1.18:gamma=0.95' },
      { type: 'colorbalance', value: 'bs=0.06:rs=-0.03' },
    ]);
  });

  it('warm: single colorbalance', () => {
    expect(lookToFilters('warm')).toEqual<Filter[]>([{ type: 'colorbalance', value: 'rs=0.08:rm=0.05:bs=-0.06' }]);
  });

  it('cool: single colorbalance', () => {
    expect(lookToFilters('cool')).toEqual<Filter[]>([{ type: 'colorbalance', value: 'bs=0.08:bm=0.04:rs=-0.05' }]);
  });

  it('vintage: curves preset + eq saturation', () => {
    expect(lookToFilters('vintage')).toEqual<Filter[]>([
      { type: 'curves', value: 'preset=vintage' },
      { type: 'eq', value: 'saturation=0.85' },
    ]);
  });

  it('noir: hue + eq contrast/brightness', () => {
    expect(lookToFilters('noir')).toEqual<Filter[]>([
      { type: 'hue', value: 's=0' },
      { type: 'eq', value: 'contrast=1.25:brightness=0.02' },
    ]);
  });

  it('vivid: single eq saturation/contrast', () => {
    expect(lookToFilters('vivid')).toEqual<Filter[]>([{ type: 'eq', value: 'saturation=1.35:contrast=1.08' }]);
  });

  it('dreamy: gblur + eq brightness/saturation', () => {
    expect(lookToFilters('dreamy')).toEqual<Filter[]>([
      { type: 'gblur', value: 'sigma=0.8' },
      { type: 'eq', value: 'brightness=0.04:saturation=1.1' },
    ]);
  });

  it('purity: mutating a returned filter does not corrupt subsequent calls', () => {
    const first = lookToFilters('warm');
    first[0].value = 'MUTATED';
    const second = lookToFilters('warm');
    expect(second[0].value).toBe('rs=0.08:rm=0.05:bs=-0.06');
  });

  it('duotone: desaturate + channel mix + contrast lutyuv', () => {
    expect(lookToFilters('duotone')).toEqual<Filter[]>([
      { type: 'hue', value: 's=0' },
      { type: 'colorchannelmixer', value: 'rr=1.1:gg=0.95:bb=0.75:rb=0.1' },
      {
        type: 'lutyuv',
        value:
          "y='clip(pow(clip((val/255-0.5)*1.08+0.5+0,0,1),1/1)*255,0,255)':u='clip((val-128)*1+128,0,255)':v='clip((val-128)*1+128,0,255)'",
      },
    ]);
  });

  it('posterize: single lutyuv quantizing y/u/v to 48-level steps', () => {
    expect(lookToFilters('posterize')).toEqual<Filter[]>([
      {
        type: 'lutyuv',
        value: "y='floor(val/48)*48':u='floor(val/48)*48':v='floor(val/48)*48'",
      },
    ]);
  });

  it('sketch: edgedetect colormix + contrast/brightness lutyuv', () => {
    expect(lookToFilters('sketch')).toEqual<Filter[]>([
      { type: 'edgedetect', value: 'mode=colormix:high=0.3:low=0.1' },
      {
        type: 'lutyuv',
        value:
          "y='clip(pow(clip((val/255-0.5)*1.15+0.5+0.05,0,1),1/1)*255,0,255)':u='clip((val-128)*1+128,0,255)':v='clip((val-128)*1+128,0,255)'",
      },
    ]);
  });

  it('glitch: rgbashift channel offset + noise', () => {
    expect(lookToFilters('glitch')).toEqual<Filter[]>([
      { type: 'rgbashift', value: 'rh=-5:bh=5:edge=wrap' },
      { type: 'noise', value: 'alls=6:allf=t' },
    ]);
  });

  it('soft-vignette: single vignette filter', () => {
    expect(lookToFilters('soft-vignette')).toEqual<Filter[]>([{ type: 'vignette', value: 'angle=PI/5' }]);
  });
});

// ---------------------------------------------------------------------------
// gradeToFilters
// ---------------------------------------------------------------------------

describe('gradeToFilters', () => {
  it('returns [] for undefined', () => {
    expect(gradeToFilters(undefined)).toEqual([]);
  });

  it('returns [] for empty grade object', () => {
    expect(gradeToFilters({})).toEqual([]);
  });

  it('brightness only → single eq with brightness', () => {
    expect(gradeToFilters({ brightness: 0.1 })).toEqual<Filter[]>([{ type: 'eq', value: 'brightness=0.1' }]);
  });

  it('contrast only → single eq with contrast', () => {
    expect(gradeToFilters({ contrast: 1.2 })).toEqual<Filter[]>([{ type: 'eq', value: 'contrast=1.2' }]);
  });

  it('full grade object → eq (4 fields) + hue + colorbalance + gblur + curves in stable order', () => {
    const grade: Grade = {
      brightness: 0.1,
      contrast: 1.2,
      saturation: 1.3,
      gamma: 0.9,
      hue: 45,
      colorBalance: {
        shadows: { r: 0.1, g: 0.0, b: -0.1 },
        midtones: { r: 0.05 },
        highlights: { b: 0.08 },
      },
      blur: 1.5,
      curvesPreset: 'darker',
    };

    const filters = gradeToFilters(grade);

    expect(filters).toEqual<Filter[]>([
      { type: 'eq', value: 'brightness=0.1:contrast=1.2:saturation=1.3:gamma=0.9' },
      { type: 'hue', value: 'h=45' },
      { type: 'colorbalance', value: 'rs=0.1:gs=0:bs=-0.1:rm=0.05:bh=0.08' },
      { type: 'gblur', value: 'sigma=1.5' },
      { type: 'curves', value: 'preset=darker' },
    ]);
  });

  it('hue only → single hue filter', () => {
    expect(gradeToFilters({ hue: -30 })).toEqual<Filter[]>([{ type: 'hue', value: 'h=-30' }]);
  });

  it('blur=0 → no gblur filter emitted', () => {
    const filters = gradeToFilters({ blur: 0 });
    expect(filters.some((f) => f.type === 'gblur')).toBe(false);
  });

  it('blur > 0 → gblur emitted', () => {
    expect(gradeToFilters({ blur: 2 })).toEqual<Filter[]>([{ type: 'gblur', value: 'sigma=2' }]);
  });

  it('colorBalance shadows only → colorbalance with rs/gs/bs', () => {
    expect(gradeToFilters({ colorBalance: { shadows: { r: 0.05, g: -0.02, b: 0.01 } } })).toEqual<Filter[]>([
      { type: 'colorbalance', value: 'rs=0.05:gs=-0.02:bs=0.01' },
    ]);
  });

  it('colorBalance with empty sub-objects → no colorbalance filter', () => {
    const filters = gradeToFilters({ colorBalance: { shadows: {} } });
    expect(filters.some((f) => f.type === 'colorbalance')).toBe(false);
  });

  it('curvesPreset only → single curves filter', () => {
    expect(gradeToFilters({ curvesPreset: 'vintage' })).toEqual<Filter[]>([
      { type: 'curves', value: 'preset=vintage' },
    ]);
  });

  it('grain=0 → no noise filter emitted', () => {
    const filters = gradeToFilters({ grain: 0 });
    expect(filters.some((f) => f.type === 'noise')).toBe(false);
  });

  it('grain undefined → no noise filter emitted', () => {
    const filters = gradeToFilters({ blur: 1 });
    expect(filters.some((f) => f.type === 'noise')).toBe(false);
  });

  it('grain=1 → single noise filter at full strength', () => {
    expect(gradeToFilters({ grain: 1 })).toEqual<Filter[]>([{ type: 'noise', value: 'alls=20:allf=t+u' }]);
  });

  it('grain=0.5 → noise filter rounds strength to 10', () => {
    expect(gradeToFilters({ grain: 0.5 })).toEqual<Filter[]>([{ type: 'noise', value: 'alls=10:allf=t+u' }]);
  });

  it('grain=0.02 → rounds strength to 0 → no-op, no noise filter emitted', () => {
    const filters = gradeToFilters({ grain: 0.02 });
    expect(filters.some((f) => f.type === 'noise')).toBe(false);
  });

  it('grain=0.03 → rounds strength to 1 → noise filter emitted', () => {
    expect(gradeToFilters({ grain: 0.03 })).toEqual<Filter[]>([{ type: 'noise', value: 'alls=1:allf=t+u' }]);
  });

  it('grain emits after gblur and before curves', () => {
    const filters = gradeToFilters({ blur: 2, grain: 0.5, curvesPreset: 'darker' });
    expect(filters).toEqual<Filter[]>([
      { type: 'gblur', value: 'sigma=2' },
      { type: 'noise', value: 'alls=10:allf=t+u' },
      { type: 'curves', value: 'preset=darker' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// letterboxToFilters
// ---------------------------------------------------------------------------

const SCALE_LANDSCAPE = { scale: '1280:720' }; // frame aspect 1.778 (< 2.39)

describe('letterboxToFilters', () => {
  it('returns [] for undefined', () => {
    expect(letterboxToFilters(undefined, SCALE_LANDSCAPE)).toEqual([]);
  });

  it('aspect wider than frame → two drawbox bars, top and bottom, default black', () => {
    const filters = letterboxToFilters({ aspect: 2.39 }, SCALE_LANDSCAPE);
    expect(filters).toEqual<Filter[]>([
      { type: 'drawbox', values: { x: 0, y: 0, w: 'iw', h: '(ih-iw/2.39)/2', c: 'black@1', t: 'fill' } },
      {
        type: 'drawbox',
        values: { x: 0, y: 'ih-(ih-iw/2.39)/2', w: 'iw', h: '(ih-iw/2.39)/2', c: 'black@1', t: 'fill' },
      },
    ]);
  });

  it('custom color is honoured on both bars', () => {
    const filters = letterboxToFilters({ aspect: 2.39, color: '#111111' }, SCALE_LANDSCAPE);
    expect((filters[0].values as Record<string, unknown>).c).toBe('#111111@1');
    expect((filters[1].values as Record<string, unknown>).c).toBe('#111111@1');
  });

  it('aspect equal to frame aspect → no-op ([])', () => {
    // 1280:720 = 16:9 = 1.7777...78 exactly
    expect(letterboxToFilters({ aspect: 1280 / 720 }, SCALE_LANDSCAPE)).toEqual([]);
  });

  it('aspect narrower than frame → no-op ([]), never emits a non-positive height drawbox', () => {
    expect(letterboxToFilters({ aspect: 1.5 }, SCALE_LANDSCAPE)).toEqual([]);
  });

  it('aspect barely wider than frame (1.78 on a 1280x720/1.778 frame) → sub-pixel bar → no-op ([])', () => {
    // Bar height = (720 - 1280/1.78)/2 ≈ 0.45px. FFmpeg's drawbox treats an h that truncates to 0
    // as "full input height", so emitting this would fill the whole frame with the bar colour.
    expect(letterboxToFilters({ aspect: 1.78 }, SCALE_LANDSCAPE)).toEqual([]);
  });

  it('aspect 2.39 on the same frame still emits bars (bar height well over 1px)', () => {
    expect(letterboxToFilters({ aspect: 2.39 }, SCALE_LANDSCAPE)).toHaveLength(2);
  });

  it('portrait frame: an aspect wider than the portrait ratio still emits bars', () => {
    const filters = letterboxToFilters({ aspect: 1.5 }, { scale: '720:1280' }); // frame aspect 0.5625
    expect(filters).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// motionToFilters
// ---------------------------------------------------------------------------

const CTX_6S = { duration: 6, scale: '1280:720', fps: 30 };

// The exact sub-pixel zoom (core/motion/zoom-exact.ts): restamp, per-frame scale, 4:4:4, zoompan d=1.
const ZOOM_SHAPE = ['setpts', 'scale', 'format', 'zoompan', 'format'];

function zoompanOf(filters: Filter[]): string {
  return String(filters.find((f) => f.type === 'zoompan')?.value);
}

describe('motionToFilters', () => {
  it('returns [] for undefined', () => {
    expect(motionToFilters(undefined, CTX_6S)).toEqual([]);
  });

  it('returns [] for empty array', () => {
    expect(motionToFilters([], CTX_6S)).toEqual([]);
  });

  describe('kenburns in', () => {
    it('lowers to the exact zoom: one frame per frame, zoom linear over the duration', () => {
      const filters = motionToFilters([{ type: 'kenburns', direction: 'in', intensity: 1.15 }], CTX_6S);
      expect(filters.map((f) => f.type)).toEqual(ZOOM_SHAPE);
      expect(filters[0]).toEqual<Filter>({ type: 'setpts', value: 'N/(30*TB)' });
      expect(String(filters[1].value)).toContain(':eval=frame:flags=bicubic');

      const val = zoompanOf(filters);
      expect(val).toContain('max(1,1+0.15*min(it/6,1))');
      expect(val).toContain(':d=1:s=1280x720:fps=30');
      // No whole-pixel pre-upscale any more.
      expect(filters.some((f) => f.value === '2560:-2')).toBe(false);
    });

    it('uses default intensity 1.15 and direction in when both omitted', () => {
      expect(zoompanOf(motionToFilters([{ type: 'kenburns' }], CTX_6S))).toContain('1+0.15*min(it/6,1)');
    });
  });

  describe('kenburns out', () => {
    it('starts at the intensity and settles to 1', () => {
      const val = zoompanOf(motionToFilters([{ type: 'kenburns', direction: 'out', intensity: 1.15 }], CTX_6S));
      expect(val).toContain('max(1,1.15-0.15*min(it/6,1))');
    });
  });

  describe('kenburns pans', () => {
    // The view centre travels the whole overscan, W*(intensity-1)/2 each side, in output px.
    it.each([
      ['left', 'x', '96*(2*min(it/6,1)-1)'],
      ['right', 'x', '96*(1-2*min(it/6,1))'],
      ['up', 'y', '54*(2*min(it/6,1)-1)'],
      ['down', 'y', '54*(1-2*min(it/6,1))'],
    ] as const)('%s pans %s at a held zoom', (direction, axis, pan) => {
      const val = zoompanOf(motionToFilters([{ type: 'kenburns', direction, intensity: 1.15 }], CTX_6S));
      expect(val).toContain(`${axis}='round((${axis === 'x' ? 640 : 360}+(${pan})/(max(1,1.15)))`);
    });
  });

  // Video sections must not be time-stretched: an fps conform first, then the zoom maps frames 1:1,
  // calibrated over the clip's real (probed) length.
  describe('kenburns on video', () => {
    const CTX_VIDEO = { duration: 9, scale: '1280:720', fps: 30, isVideo: true };

    it('conforms fps, then the exact zoom calibrated over the real length', () => {
      const filters = motionToFilters([{ type: 'kenburns', direction: 'in', intensity: 1.2 }], CTX_VIDEO);
      expect(filters.map((f) => f.type)).toEqual(['fps', ...ZOOM_SHAPE]);
      expect(filters[0]).toEqual<Filter>({ type: 'fps', value: '30' });
      expect(zoompanOf(filters)).toContain('1+0.2*min(it/9,1)');
    });

    it('stills skip the conform (their stream is already on the frame clock)', () => {
      const stillCtx = { duration: 9, scale: '1280:720', fps: 30 };
      const filters = motionToFilters([{ type: 'kenburns', direction: 'in', intensity: 1.2 }], stillCtx);
      expect(filters.map((f) => f.type)).toEqual(ZOOM_SHAPE);
    });
  });

  describe('rotate', () => {
    it('emits rotate filter with angle expression', () => {
      const filters = motionToFilters([{ type: 'rotate', angle: 90 }], CTX_6S);
      expect(filters).toEqual<Filter[]>([{ type: 'rotate', value: '90*PI/180:c=black' }]);
    });

    it('supports negative angles', () => {
      const filters = motionToFilters([{ type: 'rotate', angle: -45 }], CTX_6S);
      expect(filters[0]).toEqual<Filter>({ type: 'rotate', value: '-45*PI/180:c=black' });
    });

    it('ffmpeg string check: value filter shape', () => {
      const [f] = motionToFilters([{ type: 'rotate', angle: 90 }], CTX_6S);
      expect(`${f.type}=${f.value}`).toBe('rotate=90*PI/180:c=black');
    });
  });

  describe('crop', () => {
    it('emits crop with explicit w/h/x/y', () => {
      const filters = motionToFilters([{ type: 'crop', w: 640, h: 360, x: 10, y: 20 }], CTX_6S);
      expect(filters).toEqual<Filter[]>([{ type: 'crop', value: '640:360:10:20' }]);
    });

    it('uses default (iw-ow)/2 and (ih-oh)/2 when x and y omitted', () => {
      const filters = motionToFilters([{ type: 'crop', w: 640, h: 360 }], CTX_6S);
      expect(filters).toEqual<Filter[]>([{ type: 'crop', value: '640:360:(iw-ow)/2:(ih-oh)/2' }]);
    });

    it('supports string expressions for w/h/x/y', () => {
      const filters = motionToFilters([{ type: 'crop', w: 'iw/2', h: 'ih/2', x: 'iw/4', y: 'ih/4' }], CTX_6S);
      expect(filters[0]).toEqual<Filter>({ type: 'crop', value: 'iw/2:ih/2:iw/4:ih/4' });
    });
  });

  describe('flip', () => {
    it('horizontal axis → hflip (no value)', () => {
      const filters = motionToFilters([{ type: 'flip', axis: 'horizontal' }], CTX_6S);
      expect(filters).toEqual<Filter[]>([{ type: 'hflip' }]);
    });

    it('vertical axis → vflip (no value)', () => {
      const filters = motionToFilters([{ type: 'flip', axis: 'vertical' }], CTX_6S);
      expect(filters).toEqual<Filter[]>([{ type: 'vflip' }]);
    });

    it('ffmpeg string check: bare-type filter shape', () => {
      const [f] = motionToFilters([{ type: 'flip', axis: 'horizontal' }], CTX_6S);
      expect(f.type).toBe('hflip');
      expect(f.value).toBeUndefined();
    });
  });

  // shake: a crop window that wanders over time (handheld jitter), then scaled back to ctx.scale.
  // The trailing scale is the geometry-uniformity invariant — crop alone shrinks the frame, and a
  // downstream concat/xfade needs every section's output at the same WxH, so shake must restore it.
  describe('shake', () => {
    it('emits crop (default intensity=6, frequency=2) then scale back to ctx.scale', () => {
      const filters = motionToFilters([{ type: 'shake' }], CTX_6S);
      expect(filters).toEqual<Filter[]>([
        { type: 'crop', value: 'iw-12:ih-12:6+6*sin(t*2*2*PI):6+6*cos(t*2*1.7*PI)' },
        { type: 'scale', value: '1280:720' },
      ]);
    });

    it('honours explicit intensity and frequency', () => {
      const filters = motionToFilters([{ type: 'shake', intensity: 10, frequency: 4 }], CTX_6S);
      expect(filters[0]).toEqual<Filter>({
        type: 'crop',
        value: 'iw-20:ih-20:10+10*sin(t*4*2*PI):10+10*cos(t*4*1.7*PI)',
      });
    });

    it('geometry-uniformity invariant: the trailing scale always restores ctx.scale', () => {
      const narrowCtx = { duration: 6, scale: '720:1280', fps: 30 };
      const filters = motionToFilters([{ type: 'shake', intensity: 3 }], narrowCtx);
      expect(filters).toHaveLength(2);
      expect(filters[1]).toEqual<Filter>({ type: 'scale', value: '720:1280' });
    });
  });

  // pulse: a rhythmic zoom around the frame centre through the same exact zoom (output at ctx.scale).
  describe('pulse', () => {
    it('oscillates between 1 and the intensity (defaults 1.08, 1 Hz)', () => {
      const filters = motionToFilters([{ type: 'pulse' }], CTX_6S);
      expect(filters.map((f) => f.type)).toEqual(ZOOM_SHAPE);
      expect(zoompanOf(filters)).toContain('1+0.080*0.5*(1+sin(2*PI*1*it))');
      expect(zoompanOf(filters)).toContain(':d=1:s=1280x720:fps=30');
    });

    it('honours explicit intensity and frequency', () => {
      const filters = motionToFilters([{ type: 'pulse', intensity: 1.2, frequency: 0.5 }], CTX_6S);
      expect(zoompanOf(filters)).toContain('1+0.200*0.5*(1+sin(2*PI*0.5*it))');
    });

    it('conforms fps first on video', () => {
      const filters = motionToFilters([{ type: 'pulse' }], { ...CTX_6S, isVideo: true });
      expect(filters.map((f) => f.type)).toEqual(['fps', ...ZOOM_SHAPE]);
    });
  });

  it('concatenates multiple effects in order', () => {
    const motion: MotionEffect[] = [
      { type: 'flip', axis: 'horizontal' },
      { type: 'rotate', angle: 10 },
    ];
    const filters = motionToFilters(motion, CTX_6S);
    expect(filters).toHaveLength(2);
    expect(filters[0].type).toBe('hflip');
    expect(filters[1].type).toBe('rotate');
  });

  it('kenburns + flip emits the zoom then hflip', () => {
    const motion: MotionEffect[] = [
      { type: 'kenburns', direction: 'in' },
      { type: 'flip', axis: 'horizontal' },
    ];
    const filters = motionToFilters(motion, CTX_6S);
    expect(filters.map((f) => f.type)).toEqual([...ZOOM_SHAPE, 'hflip']);
  });
});

// ---------------------------------------------------------------------------
// layersToFilters
// ---------------------------------------------------------------------------

describe('layersToFilters', () => {
  it('returns [] for undefined', () => {
    expect(layersToFilters(undefined)).toEqual([]);
  });

  it('returns [] for empty array', () => {
    expect(layersToFilters([])).toEqual([]);
  });

  it('single solid layer with all fields → drawbox with filled defaults', () => {
    const layers: BackgroundLayer[] = [{ color: '#FF0000', opacity: 0.5, x: 10, y: 20, w: 100, h: 50 }];
    expect(layersToFilters(layers)).toEqual<Filter[]>([
      {
        type: 'drawbox',
        values: { x: 10, y: 20, w: 100, h: 50, c: '#FF0000@0.5', t: 'fill' },
      },
    ]);
  });

  it('layer with color but no x/y/w/h → defaults to 0/0/iw/ih', () => {
    const layers: BackgroundLayer[] = [{ color: 'black' }];
    expect(layersToFilters(layers)).toEqual<Filter[]>([
      {
        type: 'drawbox',
        values: { x: 0, y: 0, w: 'iw', h: 'ih', c: 'black@1', t: 'fill' },
      },
    ]);
  });

  it('layer with color but no opacity → defaults opacity to 1', () => {
    const [f] = layersToFilters([{ color: 'white' }]);
    expect((f.values as Record<string, unknown>).c).toBe('white@1');
  });

  it('gradient layer → skipped', () => {
    const layers: BackgroundLayer[] = [{ gradient: { from: '#000000', to: '#FFFFFF', direction: 'vertical' } }];
    expect(layersToFilters(layers)).toEqual([]);
  });

  it('layer with neither color nor gradient → skipped', () => {
    const layers: BackgroundLayer[] = [{ x: 0, y: 0, w: 100, h: 100 }];
    expect(layersToFilters(layers)).toEqual([]);
  });

  it('two solid layers, one gradient → only solid layers emitted', () => {
    const layers: BackgroundLayer[] = [
      { color: 'red' },
      { gradient: { from: '#000', to: '#FFF' } },
      { color: 'blue', opacity: 0.8 },
    ];
    const filters = layersToFilters(layers);
    expect(filters).toHaveLength(2);
    expect((filters[0].values as Record<string, unknown>).c).toBe('red@1');
    expect((filters[1].values as Record<string, unknown>).c).toBe('blue@0.8');
  });

  it('layer with color and gradient → gradient takes precedence (layer skipped)', () => {
    // When both color and gradient are present, gradient wins (skip the layer)
    const layers: BackgroundLayer[] = [{ color: 'red', gradient: { from: '#000', to: '#FFF' } }];
    expect(layersToFilters(layers)).toEqual([]);
  });

  it('layer with fill and border → fill drawbox then outline drawbox on the same geometry', () => {
    const layers: BackgroundLayer[] = [
      { color: '#FF0000', opacity: 0.5, x: 10, y: 20, w: 100, h: 50, border: { color: '#FFFFFF', width: 4 } },
    ];
    expect(layersToFilters(layers)).toEqual<Filter[]>([
      { type: 'drawbox', values: { x: 10, y: 20, w: 100, h: 50, c: '#FF0000@0.5', t: 'fill' } },
      { type: 'drawbox', values: { x: 10, y: 20, w: 100, h: 50, c: '#FFFFFF@0.5', t: 4 } },
    ]);
  });

  it('border-only layer (no color) → a single outline drawbox with default geometry', () => {
    const layers: BackgroundLayer[] = [{ border: { color: 'white', width: 6 } }];
    expect(layersToFilters(layers)).toEqual<Filter[]>([
      { type: 'drawbox', values: { x: 0, y: 0, w: 'iw', h: 'ih', c: 'white@1', t: 6 } },
    ]);
  });

  it('border inherits the layer opacity default of 1', () => {
    const [f] = layersToFilters([{ border: { color: '#00FF00', width: 2 } }]);
    expect((f.values as Record<string, unknown>).c).toBe('#00FF00@1');
    expect((f.values as Record<string, unknown>).t).toBe(2);
  });

  it('gradient layer with a border → still skipped (compiled by the maps pipeline)', () => {
    const layers: BackgroundLayer[] = [
      { gradient: { from: '#000', to: '#FFF' }, border: { color: 'white', width: 4 } },
    ];
    expect(layersToFilters(layers)).toEqual([]);
  });

  it('ffmpeg string check: values-object filter shape (drawbox)', () => {
    const [f] = layersToFilters([{ color: '#FF0000', opacity: 0.5, x: 10, y: 20, w: 100, h: 50 }]);
    // FormatterManager.formatMultipleTypesValues iterates Object.keys and uses:
    // - x, y, w, h, t: default path → `key=${val}` (no quotes)
    // - c: color path → `c='#FF0000@0.5'` (with quotes)
    const values = f.values as Record<string, unknown>;
    expect(values.x).toBe(10);
    expect(values.y).toBe(20);
    expect(values.w).toBe(100);
    expect(values.h).toBe(50);
    expect(values.c).toBe('#FF0000@0.5');
    expect(values.t).toBe('fill');
  });

  it('purity: mutating a returned values object does not affect subsequent calls', () => {
    const first = layersToFilters([{ color: 'red' }]);
    (first[0].values as Record<string, unknown>).c = 'MUTATED';
    const second = layersToFilters([{ color: 'red' }]);
    expect((second[0].values as Record<string, unknown>).c).toBe('red@1');
  });
});

describe('gradeToFilters: curves preset', () => {
  it('refuses a name that is not an FFmpeg curves preset', () => {
    expect(() => gradeToFilters({ curvesPreset: 'vintage,metadata=print' } as never)).toThrow(/curvesPreset/);
  });
});

// ---------------------------------------------------------------------------
// grade looks added in the LUT family: golden-hour, cyberpunk, vaporwave, bleach-bypass, classic-chrome
// ---------------------------------------------------------------------------

describe('LUT grade looks', () => {
  const NEW_LOOKS = ['golden-hour', 'cyberpunk', 'vaporwave', 'bleach-bypass', 'classic-chrome'] as const;

  it.each(NEW_LOOKS)('%s is a registered preset', (name) => {
    expect(LOOK_PRESETS).toContain(name);
    expect(LUT_LOOK_PRESETS).toContain(name);
  });

  it.each(NEW_LOOKS)('%s lowers to a single lut3d on the device filter set', (name) => {
    const filters = lookToFilters(name);
    expect(filters).toEqual<Filter[]>([{ type: 'lut3d', value: name }]);
    expect(filters).not.toEqual(lookToFilters('cinematic'));
  });

  it.each(NEW_LOOKS)('%s has a generated LUT', (name) => {
    expect(LUT_NAMES).toContain(name);
    expect(cubeFor(name, 5)).not.toBeNull();
  });

  it.each(NEW_LOOKS)('%s accepts a strength', (name) => {
    expect(lookToFilters({ preset: name, strength: 0.5 })).toEqual<Filter[]>([{ type: 'lut3d', value: `${name}@0.5` }]);
  });

  // Samples a LUT at an exact grid point of a 5^3 cube (steps of 0.25), red varying fastest.
  const sample = (name: string, r: number, g: number, b: number): number[] => {
    const at = (x: number) => Math.round(x * 4);
    const rows = cubeFor(name, 5)!
      .split('\n')
      .filter((l) => /^[0-9]/.test(l));

    return rows[at(r) + at(g) * 5 + at(b) * 25].split(' ').map(Number);
  };
  const spread = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);

  it('each new LUT grades a colour sample differently from the others and from existing LUTs', () => {
    const existing = ['teal-orange', 'warm-film', 'mono', 'noir', 'vivid'];
    const mids = [...NEW_LOOKS, ...existing].map((name) => sample(name, 0.75, 0.5, 0.25).join(' '));
    expect(new Set(mids).size).toBe(mids.length);
  });

  it('each new look differs from the cinematic look pipeline', () => {
    for (const name of NEW_LOOKS) {
      expect(lookToFilters(name)).not.toEqual(lookToFilters('cinematic'));
    }
  });

  it('golden-hour warms mid-grey (r > b)', () => {
    const [r, , b] = sample('golden-hour', 0.5, 0.5, 0.5);
    expect(r).toBeGreaterThan(b);
  });

  it('cyberpunk tints mid-grey magenta (r and b above g) and crushes blacks', () => {
    const [r, g, b] = sample('cyberpunk', 0.5, 0.5, 0.5);
    expect(r).toBeGreaterThan(g);
    expect(b).toBeGreaterThan(g);
    expect(sample('cyberpunk', 0, 0, 0).every((c) => c < 0.02)).toBe(true);
  });

  it('vaporwave lifts black', () => {
    expect(sample('vaporwave', 0, 0, 0).every((c) => c > 0.03)).toBe(true);
  });

  it('bleach-bypass desaturates a saturated input', () => {
    expect(spread(sample('bleach-bypass', 1, 0.5, 0))).toBeLessThan(spread([1, 0.5, 0]));
    expect(spread(sample('bleach-bypass', 1, 0, 0))).toBeLessThan(0.7);
  });

  it('classic-chrome mutes saturated red, more than vivid-style LUTs', () => {
    const muted = spread(sample('classic-chrome', 1, 0, 0));
    expect(muted).toBeLessThan(1);
    expect(muted).toBeLessThan(spread(sample('vivid', 1, 0, 0)) + 1e-9);
    expect(muted).toBeLessThan(spread(sample('teal-orange', 1, 0, 0)));
  });
});

// ---------------------------------------------------------------------------
// retro looks: vhs, vhs-tracking, super-8, old-film
// ---------------------------------------------------------------------------

describe('retro looks', () => {
  const RETRO = ['vhs', 'vhs-tracking', 'super-8', 'old-film'] as const;
  const FORBIDDEN = ['eq', 'geq', 'displace', 'boxblur'];

  it.each(RETRO)('%s is a registered, non-LUT preset', (name) => {
    expect(LOOK_PRESETS).toContain(name);
    expect(LUT_LOOK_PRESETS).not.toContain(name);
  });

  it.each(RETRO)('%s lowers to device-only filters', (name) => {
    const filters = lookToFilters(name);
    expect(filters.length).toBeGreaterThan(2);
    for (const f of filters) {
      expect(DEVICE_FILTERS.has(f.type)).toBe(true);
      expect(FORBIDDEN).not.toContain(f.type);
    }
  });

  it.each(RETRO)('%s seeds every noise and is deterministic', (name) => {
    const noises = lookToFilters(name).filter((f) => f.type === 'noise');
    expect(noises.length).toBeGreaterThan(0);
    for (const n of noises) expect(String(n.value)).toMatch(/all_seed=\d+/);
    expect(lookToFilters(name)).toEqual(lookToFilters(name));
  });

  it.each(RETRO)('%s returns defensive copies', (name) => {
    lookToFilters(name)[0].type = 'mutated';
    expect(lookToFilters(name)[0].type).not.toBe('mutated');
    for (const filter of lookToFilters(name)) {
      if (filter.values) filter.values.y = 'mutated';
    }
    for (const filter of lookToFilters(name)) {
      expect(filter.values?.y).not.toBe('mutated');
    }
  });

  it.each(RETRO)('%s keeps one geometry: a crop is followed by a scale back and a setsar', (name) => {
    const types = lookToFilters(name).map((f) => f.type);
    const crops = types.flatMap((type, i) => (type === 'crop' ? [i] : []));
    for (const crop of crops) {
      expect(types[crop + 1]).toBe('scale');
      expect(types[crop + 2]).toBe('setsar');
    }
  });

  // Render-level: the weave's non-uniform scale back must not leak a non-square SAR or change the size.
  describe('rendered geometry', () => {
    const chain = (name: (typeof RETRO)[number]) =>
      lookToFilters(name)
        .map((f) => {
          const options = f.values
            ? Object.entries(f.values)
                .map(([k, v]) => `${k}=${v}`)
                .join(':')
            : String(f.value ?? '');
          return options ? `${f.type}=${options}` : f.type;
        })
        .join(',');

    it.each(RETRO.flatMap((name) => [`${name} 1280x720`, `${name} 720x1280`, `${name} 721x405`]))(
      '%s keeps size and SAR 1:1',
      (label) => {
        const [name, size] = label.split(' ') as [(typeof RETRO)[number], string];
        const [w, h] = size.split('x').map(Number);
        const run = spawnSync(
          'ffmpeg',
          [
            '-v',
            'error',
            '-f',
            'lavfi',
            '-i',
            `testsrc=s=${size}:r=30:d=1,setsar=1`,
            '-vf',
            `${chain(name)},format=yuv420p`,
            '-frames:v',
            '3',
            '-f',
            'null',
            '-',
          ],
          { encoding: 'utf8' }
        );
        expect(run.stderr).toBe('');
        const info = spawnSync(
          'ffmpeg',
          [
            '-v',
            'info',
            '-f',
            'lavfi',
            '-i',
            `testsrc=s=${size}:r=30:d=1,setsar=1`,
            '-vf',
            `${chain(name)},format=yuv420p,showinfo`,
            '-frames:v',
            '1',
            '-f',
            'null',
            '-',
          ],
          { encoding: 'utf8' }
        );
        const shown = /showinfo.*?sar:(\d+)\/(\d+).*?s:(\d+)x(\d+)/.exec(info.stderr);
        expect(shown?.slice(1).map(Number)).toEqual([1, 1, w, h]);
      },
      60_000
    );

    it.each(RETRO)(
      '%s keeps every frame and its timestamp',
      (name) => {
        const ptsOf = (vf: string) => {
          const run = spawnSync(
            'ffmpeg',
            [
              '-v',
              'info',
              '-f',
              'lavfi',
              '-i',
              'testsrc=s=320x180:r=30:d=0.5',
              '-vf',
              `${vf}showinfo`,
              '-f',
              'null',
              '-',
            ],
            { encoding: 'utf8' }
          );
          return [...run.stderr.matchAll(/showinfo.*? pts:\s*(\d+)/g)].map((m) => Number(m[1]));
        };
        const source = ptsOf('');
        expect(source).toHaveLength(15);
        expect(ptsOf(`${chain(name)},format=yuv420p,`)).toEqual(source);
      },
      60_000
    );
  });

  const drawboxes = (name: string) => lookToFilters(name).filter((f) => f.type === 'drawbox');
  // `between(mod(t,C),a,b)`: a window [a, b] of a repeating C-second cycle.
  const windowOf = (filter: Filter) => {
    const match = /between\(mod\(t,([\d.]+)\),([\d.]+),([\d.]+)\)/.exec(String(filter.values?.enable));
    return match ? { cycle: Number(match[1]), from: Number(match[2]), to: Number(match[3]) } : undefined;
  };

  it('vhs lowers its chroma resolution: a chroma-only blur on yuv planes, wider than the luma smear', () => {
    const filters = lookToFilters('vhs');
    const types = filters.map((f) => f.type);
    const format = types.indexOf('format');
    expect(filters[format].value).toBe('yuv420p');
    const blurs = filters.filter((f) => f.type === 'gblur').map((f) => String(f.value));
    const chroma = blurs.find((v) => v.includes('planes=6'));
    const luma = blurs.find((v) => v.includes('planes=1'));
    expect(types.indexOf('gblur')).toBeGreaterThan(format);
    const sigma = (v = '') => Number(/sigma=([\d.]+)/.exec(v)?.[1]);
    expect(sigma(chroma)).toBeGreaterThan(sigma(luma));
    expect(types).toEqual(expect.arrayContaining(['curves', 'noise']));
  });

  it('vhs tears only its bottom lines (head switching), with a gap that changes every frame', () => {
    const boxes = drawboxes('vhs');
    expect(boxes.length).toBeGreaterThan(2);
    for (const box of boxes) expect(String(box.values?.y)).toMatch(/^ih-ih\//);
    const gated = boxes.filter((box) => box.values?.enable !== undefined);
    expect(new Set(gated.map((box) => box.values?.enable)).size).toBeGreaterThan(2);
    for (const box of gated) expect(String(box.values?.enable)).toMatch(/floor\(t\*25\)/);
  });

  it('vhs-tracking is vhs plus a band that appears only in the first half of its cycle', () => {
    const vhs = lookToFilters('vhs');
    const tracking = lookToFilters('vhs-tracking');
    const band = tracking.filter((f) => f.type === 'drawbox' && !String(f.values?.y).startsWith('ih-'));
    expect(tracking.filter((f) => !band.includes(f))).toEqual(vhs);
    const windows = band.map(windowOf);
    for (const w of windows) {
      expect(w).toBeDefined();
      expect(w!.to).toBeLessThanOrEqual(w!.cycle / 2);
      expect(w!.from).toBeLessThan(w!.to);
    }
    // drawbox reads its geometry once (no per-frame y), so the band hops through gated positions.
    expect(new Set(windows.map((w) => w!.from)).size).toBeGreaterThanOrEqual(8);
    const rows = band.filter((f) => f.values?.w === 'iw');
    expect(new Set(rows.map((f) => f.values?.y)).size).toBe(rows.length);
  });

  it.each(['super-8', 'old-film'] as const)('%s has warm curves, grain, vignette, jitter and flicker', (name) => {
    const types = lookToFilters(name).map((f) => f.type);
    expect(types).toEqual(expect.arrayContaining(['curves', 'noise', 'vignette', 'crop', 'scale', 'hue']));
    const flicker = lookToFilters(name).filter((f) => f.type === 'hue' && String(f.value).includes('b='));
    expect(flicker).toHaveLength(1);
  });

  it.each(['super-8', 'old-film'] as const)('%s flickers per camera frame from a stateless hash of t', (name) => {
    const flicker = String(lookToFilters(name).find((f) => f.type === 'hue' && String(f.value).includes('b='))?.value);
    expect(flicker).toMatch(/mod\(sin\(floor\(t\*\d+\)\*[\d.]+\)\*43758\.5453,1\)/);
    expect(flicker).not.toMatch(/random/);
  });

  it.each([
    ['super-8', 8],
    ['old-film', 12],
  ] as const)('%s weaves smoothly inside its crop margin', (name, margin) => {
    const crop = String(lookToFilters(name).find((f) => f.type === 'crop')?.value);
    expect(crop).toContain(`w=iw-${margin}:h=ih-${margin}`);
    expect(crop).toContain('exact=1');
    const clips = crop.match(new RegExp(`,0,${margin}\\)`, 'g')) ?? [];
    expect(clips).toHaveLength(2);
    expect(crop).toMatch(/sin\(t\*/);
  });

  it('old-film is monochrome before it is toned', () => {
    const [first] = lookToFilters('old-film');
    expect(first).toEqual({ type: 'hue', value: 's=0' });
  });

  it('old-film scratches and dust are seeded drawboxes, each gated to a short window of its cycle', () => {
    const marks = drawboxes('old-film');
    expect(marks.length).toBeGreaterThanOrEqual(20);
    expect(marks).toEqual(drawboxes('old-film'));
    for (const mark of marks) {
      const w = windowOf(mark);
      expect(w).toBeDefined();
      expect(w!.from).toBeGreaterThanOrEqual(0);
      expect(w!.to).toBeLessThanOrEqual(w!.cycle);
      expect(w!.to - w!.from).toBeLessThanOrEqual(0.5);
      // Relative geometry (the same marks at 720p and 1080p), and a size that never truncates to 0:
      // drawbox reads w=0 or h=0 as the full frame.
      expect(String(mark.values?.x)).toMatch(/^(0|iw\*0\.\d+)$/);
      expect(String(mark.values?.y)).toMatch(/^(0|ih\*0\.\d+)$/);
      expect(String(mark.values?.w)).toMatch(/^'max\([12],iw/);
      expect(String(mark.values?.h)).toMatch(/^(ih|ih\*0\.\d+|'max\(2,iw\*0\.\d+\)')$/);
    }
    // Scattered, not stacked: the seed spreads them over the frame.
    expect(new Set(marks.map((m) => m.values?.x)).size).toBeGreaterThan(marks.length / 2);
  });

  it('old-film is heavier than super-8', () => {
    const grain = (name: string) =>
      Number(/(?:alls|c0s)=(\d+)/.exec(String(lookToFilters(name).find((f) => f.type === 'noise')?.value))?.[1]);
    expect(grain('old-film')).toBeGreaterThan(grain('super-8'));
  });

  // Retro looks scale every component by strength (retro-look-options.test.ts); other non-LUT looks still refuse it.
  it.each(RETRO)('%s accepts a strength', (name) => {
    const template = {
      sections: [{ type: 'video', name: 'clip', options: { duration: 4 }, look: { preset: name, strength: 0.5 } }],
    };
    expect(validateTakeEdits(template as never).map((e) => e.code)).not.toContain('look_strength_unsupported');
  });

  it('a stylized look still rejects a strength', () => {
    const template = {
      sections: [{ type: 'video', name: 'clip', options: { duration: 4 }, look: { preset: 'glitch', strength: 0.5 } }],
    };
    expect(validateTakeEdits(template as never).map((e) => e.code)).toContain('look_strength_unsupported');
  });
});

describe('retro looks through the option guard', () => {
  it.each(['vhs', 'vhs-tracking', 'super-8', 'old-film'])('%s passes assertSafeFilterOptions', (name) => {
    for (const f of lookToFilters(name)) {
      if (f.value !== undefined) expect(() => assertSafeFilterOptions(f.type, String(f.value))).not.toThrow();
      for (const [key, value] of Object.entries(f.values ?? {})) {
        expect(() => assertSafeFilterValue(key, String(value))).not.toThrow();
      }
    }
  });
});
