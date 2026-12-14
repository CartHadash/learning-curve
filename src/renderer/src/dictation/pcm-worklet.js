/* global AudioWorkletProcessor, registerProcessor */
/* eslint-disable @typescript-eslint/explicit-function-return-type -- plain JavaScript: the sound thread loads this file as it is */
/**
 * Runs on the browser's sound thread. Gathers the microphone's samples into pieces of a tenth of
 * a second and posts each to the window. A 'flush' message posts what is left, then null.
 */
const PIECE = 1600

class LcPcm extends AudioWorkletProcessor {
  constructor() {
    super()
    this.piece = new Float32Array(PIECE)
    this.filled = 0
    this.port.onmessage = (e) => {
      if (e.data !== 'flush') return
      if (this.filled > 0) this.port.postMessage(this.piece.slice(0, this.filled))
      this.filled = 0
      this.port.postMessage(null)
    }
  }

  process(inputs) {
    const samples = inputs[0] && inputs[0][0]
    if (samples) {
      for (let i = 0; i < samples.length; i++) {
        this.piece[this.filled++] = samples[i]
        if (this.filled === PIECE) {
          this.port.postMessage(this.piece.slice())
          this.filled = 0
        }
      }
    }
    return true
  }
}

registerProcessor('lc-pcm', LcPcm)
