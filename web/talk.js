"use strict"
// One spoken response at a time. Request the next sentence while the previous one plays.
let generation = 0,
  speaking = false,
  output = null,
  speechQueue = [],
  speechRequest = null
const guideAudio = new Map()
const maxGuideBytes = 8 * 1024 * 1024
let guideBytes = 0
function clearGuideAudio() {
  guideAudio.clear()
  guideBytes = 0
}
let job = null,
  measurement = null
function stopSpeech() {
  generation++
  if (output) {
    output.stop()
    output = null
  }
  speechRequest?.abort()
  speechRequest = null
  speechQueue = []
  speaking = false
}
function cancelTurn() {
  turn++
  stopSpeech()
  if (job) {
    const id = job.id
    job.controller.abort()
    api("cancel", { job: id }, 4000).catch(() => {})
    job = null
  }
  busy = false
  setBusy()
}
function showStats(m) {
  if (measurement !== m) return
  const fields = []
  if (m.stt) fields.push("Speech in " + m.stt)
  if (m.kind) fields.push(m.kind)
  if (m.first) fields.push("First text " + m.first)
  if (m.voice) fields.push("First audio " + m.voice)
  if (m.total) fields.push("Full text " + m.total)
  if (m.rate) fields.push(m.rate + " tok/s")
  $("perf").textContent = fields.join(" · ")
}
// Keep decoded guide speech in this tab only. Never cache model replies or recordings.
async function prepareSpeech(item, token) {
  const { text, reusable } = item
  if (reusable && guideAudio.has(text)) return guideAudio.get(text)
  const controller = new AbortController()
  speechRequest = controller
  try {
    const blob = await api("speak", { text }, 30000, controller.signal)
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
    const size = buffer.length * buffer.numberOfChannels * 4
    if (reusable && token === generation && size <= maxGuideBytes) {
      while (guideBytes + size > maxGuideBytes) {
        const key = guideAudio.keys().next().value
        const old = guideAudio.get(key)
        guideBytes -= old.length * old.numberOfChannels * 4
        guideAudio.delete(key)
      }
      guideBytes += size
      guideAudio.set(text, buffer)
    }
    return buffer
  } catch {
    return null
  } finally {
    if (speechRequest === controller) speechRequest = null
  }
}
function preload(token) {
  const next = speechQueue[0]
  if (next && !next.buffer) next.buffer = prepareSpeech(next, token)
}
async function playQueue(token) {
  speaking = true
  try {
    while (speechQueue.length && token === generation) {
      preload(token)
      const item = speechQueue.shift()
      const buffer = await item.buffer
      if (token !== generation) return
      if (!buffer) throw Error("Voice unavailable")
      if (ctx.state === "suspended") await ctx.resume()
      if (token !== generation) return
      const node = (output = ctx.createBufferSource())
      node.buffer = buffer
      node.connect(ctx.destination)
      await new Promise((resolve) => {
        node.onended = resolve
        node.start()
        const stats = item.stats
        if (stats && !stats.voice) {
          stats.voice = elapsed(stats.start)
          showStats(stats)
        }
        // Keep only one sentence ahead so Stop never leaves a backlog of syntheses.
        preload(token)
      })
      node.disconnect()
      if (token === generation) output = null
    }
    if (token === generation) speaking = false
  } catch {
    if (token === generation) {
      stopSpeech()
      line("Playback failed. Try Test voice in Devices.", "Audio")
    }
  }
}
function speakPart(text, token, stats, reusable = false) {
  if (!text.trim() || token !== generation || !voiceReady || !sound) return
  speechQueue.push({ text: text.trim(), stats, reusable })
  if (!speaking) playQueue(token)
  else if (output) preload(token)
}
function say(text, stats = null, reusable = false) {
  stopSpeech()
  if (!ctx || !sound) return
  const local = reusable || text === instruction()
  // Start the first instruction before rendering a whole multi-sentence recipe.
  for (const sentence of text.split(/(?<=[.!?])\s+/)) speakPart(sentence, generation, stats, local)
}
async function* responseEvents(data, signal) {
  const r = await fetch("/stream", {
    method: "POST",
    headers: { "X-Mise": "1" },
    body: JSON.stringify(data),
    signal: AbortSignal.any([signal, AbortSignal.timeout(100000)]),
  })
  if (!r.ok) throw Error("Connection failed. Restart both apps with the same version.")
  const stream = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ""
  try {
    while (true) {
      const { value, done } = await stream.read()
      if (done) break
      const rows = (rest + value).split("\n")
      rest = rows.pop()
      for (const row of rows) {
        const part = JSON.parse(row)
        if (part.error) {
          if (part.offline) reachable(false)
          throw Error(part.error)
        }
        yield part
        if (part.done) return
      }
    }
    throw Error("Incomplete answer. Try again.")
  } finally {
    stream.cancel().catch(() => {})
  }
}
// Don't pronounce unfinished decimals, measurements or arbitrary token fragments.
function sentenceEnd(text) {
  const found = /[?!](?=\s|$)|\.(?=\s)/.exec(text)
  if (found) return found.index + 1
  // A full stop after a word can arrive a token before the next space.
  // Wait for lookahead after numbers (1.2), initials and common abbreviations.
  if (/[a-z]{3,}\.$/i.test(text) && !/\b(?:etc|approx|min|sec|tsp|tbsp|oz|temp)\.$/i.test(text))
    return text.length
  // For a long answer, start on a complete clause. Leave short lists intact.
  const clause = /[,;](?= (?:and|then|but|so|while|before|until|if|which|using|keeping|stirring|whisking) )/i.exec(text)
  return clause && clause.index >= 42 ? clause.index + 1 : 0
}
function wantsFrame(text, mode) {
  if (mode === "always") return true
  if (mode === "manual") return false
  return /\b(look|view|frame|check|see|watch|picture|photo|camera|colour|color|show|visible|these|this|those|here|they|my pan|browning|burning|brown enough|done yet|ready yet|overcrowded|too thick|too thin|how thick are|can i flip|should i flip|have i cut|what am i|what is in)\b/i.test(
    text,
  )
}
function sceneChanged() {
  // A tiny local RGB thumbnail avoids repeatedly sending an unchanged worktop.
  if (!view || $("video").readyState < 2) return false
  const c = document.createElement("canvas")
  c.width = 32
  c.height = 18
  const g = c.getContext("2d")
  g.drawImage($("video"), 0, 0, c.width, c.height)
  const pixels = g.getImageData(0, 0, c.width, c.height).data
  let change = 0
  if (previousFrame) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (
        Math.abs(pixels[i] - previousFrame[i]) > 18 ||
        Math.abs(pixels[i + 1] - previousFrame[i + 1]) > 18 ||
        Math.abs(pixels[i + 2] - previousFrame[i + 2]) > 18
      )
        change++
    }
    if (change < 16 && Date.now() - lastFrameTime < 90000) return false
  }
  previousFrame = pixels
  lastFrameTime = Date.now()
  return true
}
let previousFrame = null,
  lastFrameTime = 0

const timings = []
function recordTiming(m) {
  timings.push(m)
  if (timings.length > 30) timings.shift()
}
function timingReport() {
  if (!timings.length) return "No completed requests yet."
  const rows = ["Session medians · " + timings.length + " completed"]
  for (const kind of ["Local command", "Text", "Camera", "Watch"]) {
    const group = timings.filter((t) => t.kind === kind)
    if (!group.length) continue
    const parts = [kind + " × " + group.length]
    for (const [key, title, unit] of [
      ["stt", "STT", "s"],
      ["first", "first text", "s"],
      ["voice", "first audio", "s"],
      ["total", "full text", "s"],
      ["model", "model", "ms"],
      ["rate", "speed", " tok/s"],
    ]) {
      const numbers = group
        .map((t) => parseFloat(t[key]))
        .filter((x) => Number.isFinite(x) && (key !== "rate" || x > 0))
        .sort((a, b) => a - b)
      if (!numbers.length) continue
      const mid = Math.floor(numbers.length / 2)
      const median = (numbers[mid] + numbers[Math.floor((numbers.length - 1) / 2)]) / 2
      parts.push(title + " " + Number(median.toFixed(2)) + unit)
    }
    rows.push(parts.join(" · "))
  }
  return rows.join("\n")
}
