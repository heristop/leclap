// What the on-device OpenH264 encoder accepts for a frame. A leaf module: no imports.

/** The most pixels (width x height) OpenH264 opens an encoder for; past it, init fails (a 21:9 4K frame, 5040x2160). */
export const OPENH264_MAX_FRAME_PIXELS = 9_437_184;

/** Whether a "W:H" frame fits OpenH264's limit (a frame that cannot be read is let through). */
export function frameFitsOpenH264(scale: string | undefined): boolean {
  const [width, height] = (scale ?? '').split(':').map(Number);

  if (!(width > 0) || !(height > 0)) return true;

  return width * height <= OPENH264_MAX_FRAME_PIXELS;
}
