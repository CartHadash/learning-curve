// A provider's name in the interface: the catalogue's brand name, else the locale's.
import { CATALOGUE, localeId, type ProviderId } from '../../../core/ai/catalogue'
import type { TFunction } from '../../../shared/i18n'

/** A provider's full name, as the list shows it. */
export const providerName = (id: ProviderId, t: TFunction): string =>
  CATALOGUE[id].name ??
  t(`settings.ai.providers.${localeId(id)}.name` as 'settings.ai.providers.claude_sub.name')

/** A provider's short name, for "Until then, … keeps teaching." */
export const providerShort = (id: ProviderId, t: TFunction): string =>
  CATALOGUE[id].name ??
  t(`settings.ai.providers.${localeId(id)}.short` as 'settings.ai.providers.claude_sub.short')
