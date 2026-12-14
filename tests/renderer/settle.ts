import { act } from '@testing-library/react'

/**
 * Lets React finish its last render before a test presses a key on the window. Listeners and the
 * handlers they read are set up in effects, which React runs in a task of its own a moment after
 * the screen changes (later still on a busy machine, as when the whole suite runs). A key pressed
 * before then reaches no listener, or the last screen's handler.
 */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setImmediate(resolve))
  })
}
