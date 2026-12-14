import { useMediaQuery } from '../scenes/useAppearance'

/**
 * Whether a stage may move: as told by the tour (which knows Appearance › Motion), otherwise
 * following the system's reduced motion setting.
 */
export function useStageMotion(motion?: boolean): boolean {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  return motion ?? !reduced
}
