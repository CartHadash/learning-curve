// Made-up AI settings views for renderer tests.
import {
  CATALOGUE,
  PROVIDER_IDS,
  tierDefaults,
  withAdded,
  type AiView,
  type ProviderId,
  type ProviderView
} from '../../src/core/ai/providers'

/** A view with `active` in use (and chosen), every provider on its preset's values, and `active`
 *  added unless it is a subscription (as main keeps it). */
export function viewWith(active: ProviderId): AiView {
  const providers = {} as Record<ProviderId, ProviderView>
  for (const id of PROVIDER_IDS) {
    const p = CATALOGUE[id]
    providers[id] = {
      address: p.kind !== 'compatible' ? null : (p.address ?? ''),
      models: { ...p.defaults },
      defaults: tierDefaults(id, {}),
      key: p.key === 'none' ? null : { saved: false, hint: null, unreadable: false },
      missing: []
    }
  }
  return { active, chosen: active, added: withAdded([], active), keychain: true, providers }
}
