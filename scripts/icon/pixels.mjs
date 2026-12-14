/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Whether a captured icon has ink at its centre. Every drawing's centre is the solid blue-violet
 * body, so a transparent centre means the hidden window was captured before it painted, and
 * the icon files would come out blank (final review, app icon 2026-12-03).
 * `bitmap` is BGRA, four bytes a pixel, as Electron's NativeImage.toBitmap() gives it.
 */
export function hasInkAtCentre(bitmap, width, height) {
  const centre = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4
  return bitmap[centre + 3] > 0
}
