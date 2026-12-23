// Fixed-duration mono blocks on the audio thread, independent of dashboard rendering.
class KitchenMic extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frames = new Int16Array(Math.round(sampleRate * 0.02))
    this.used = 0
    this.energy = 0
  }
  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const v = Math.max(-1, Math.min(1, channel[i]))
      this.frames[this.used++] = Math.round(32767 * v)
      this.energy += v * v
      if (this.used === this.frames.length) {
        const samples = this.frames
        this.port.postMessage({ samples, rms: Math.sqrt(this.energy / this.used) }, [samples.buffer])
        this.frames = new Int16Array(this.used)
        this.used = 0
        this.energy = 0
      }
    }
    return true
  }
}
registerProcessor("kitchen-mic", KitchenMic)
