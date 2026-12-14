/** The app's own fonts for visuals, served at lc-demo://kit/ so no page has to carry a copy. */
import sansLatin400 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?inline'
import sansLatin500 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2?inline'
import sansLatin600 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2?inline'
import sansCyrillic400 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-cyrillic-400-normal.woff2?inline'
import sansCyrillic500 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-cyrillic-500-normal.woff2?inline'
import sansCyrillic600 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-cyrillic-600-normal.woff2?inline'
import textLatin from '@fontsource-variable/golos-text/files/golos-text-latin-wght-normal.woff2?inline'
import textCyrillic from '@fontsource-variable/golos-text/files/golos-text-cyrillic-wght-normal.woff2?inline'
import serifLatin from '@fontsource-variable/literata/files/literata-latin-opsz-normal.woff2?inline'
import serifCyrillic from '@fontsource-variable/literata/files/literata-cyrillic-opsz-normal.woff2?inline'
import monoLatin400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?inline'
import monoLatin600 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2?inline'
import monoCyrillic400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-cyrillic-400-normal.woff2?inline'
import monoCyrillic600 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-cyrillic-600-normal.woff2?inline'

const FILES: Record<string, string> = {
  'sans-latin-400': sansLatin400,
  'sans-latin-500': sansLatin500,
  'sans-latin-600': sansLatin600,
  'sans-cyrillic-400': sansCyrillic400,
  'sans-cyrillic-500': sansCyrillic500,
  'sans-cyrillic-600': sansCyrillic600,
  'text-latin': textLatin,
  'text-cyrillic': textCyrillic,
  'serif-latin': serifLatin,
  'serif-cyrillic': serifCyrillic,
  'mono-latin-400': monoLatin400,
  'mono-latin-600': monoLatin600,
  'mono-cyrillic-400': monoCyrillic400,
  'mono-cyrillic-600': monoCyrillic600
}

/** The bytes of a font by its name in kit.css, or null. */
export function kitFont(name: string): Buffer | null {
  const url = Object.hasOwn(FILES, name) ? FILES[name] : undefined
  return url ? Buffer.from(url.slice(url.indexOf(',') + 1), 'base64') : null
}
