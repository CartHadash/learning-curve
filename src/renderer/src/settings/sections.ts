/** The Settings tab's sections (Settings tab design 2026-12-04). */

/** In the order the list shows them. */
export const SETTINGS_SECTIONS = [
  'general',
  'ai',
  'appearance',
  'sound',
  'personas',
  'inbox',
  'connections',
  'brief',
  'folders',
  'data',
  'guide'
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]
