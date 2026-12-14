/**
 * The ideas a practice session starts from, without any he deleted meanwhile. If every chosen
 * idea is gone, starting would be pointless, so it says so instead.
 */
export function liveTargets(ids: number[], exists: (id: number) => boolean): number[] {
  const live = ids.filter(exists)
  if (ids.length && !live.length) throw new Error('Those ideas are no longer in your graph.')
  return live
}
