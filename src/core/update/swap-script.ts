/**
 * The small shell script that swaps the app for its update once the app has quit
 * (docs/plans/2026-12-17-updater.md §5). Run detached as
 * `sh swap.sh <pid> <current .app> <staged .app> <dmg> <log> <opener>`, where opener is
 * /usr/bin/open (tests pass /usr/bin/true).
 *
 * The old app is renamed aside first and put back if the new one can't take its place, so a failed
 * swap never leaves him without an app. Every path comes in as an argument, never written into the
 * script, and the script refuses to run unless both apps end in ".app". The log's one word
 * (ok, swap-failed, restore-failed, timeout) is read on the next start; every outcome but ok
 * opens the dmg so he can drag the app across by hand.
 */
export const SWAP_SCRIPT = `#!/bin/sh
pid="$1"; current="$2"; staged="$3"; dmg="$4"; log="$5"; opener="$6"
case "$current" in *.app) ;; *) exit 2 ;; esac
case "$staged" in *.app) ;; *) exit 2 ;; esac
[ -d "$staged" ] || exit 2

i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -gt 600 ]; then
    echo timeout > "$log"
    rm -rf "$staged"
    "$opener" "$dmg"
    exit 1
  fi
  sleep 0.1
done

aside="$current.before-update"
rm -rf "$aside"
if mv "$current" "$aside" 2>/dev/null; then
  if mv "$staged" "$current" 2>/dev/null; then
    rm -rf "$aside"
    echo ok > "$log"
    "$opener" "$current"
    exit 0
  fi
  if ! mv "$aside" "$current" 2>/dev/null; then
    # Neither app is in place: keep both copies and let him drag the app across from the dmg.
    echo restore-failed > "$log"
    "$opener" "$dmg"
    exit 1
  fi
fi
echo swap-failed > "$log"
rm -rf "$staged"
"$opener" "$current"
"$opener" "$dmg"
exit 1
`

/** What the last swap left in its log, read on the next start. */
export type SwapResult = 'ok' | 'swap-failed' | 'restore-failed' | 'timeout' | null

export function readSwapLog(text: string | null): SwapResult {
  const word = text?.trim()
  return word === 'ok' || word === 'swap-failed' || word === 'restore-failed' || word === 'timeout'
    ? word
    : null
}
