"use strict"
function stopTracks(stream) {
  stream?.getTracks().forEach((t) => t.stop())
}
function device(id) {
  return $(id).value ? { deviceId: { exact: $(id).value } } : {}
}
async function refreshDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices()
  for (const [id, kind] of [
    ["cams", "videoinput"],
    ["mics", "audioinput"],
  ]) {
    const target = $(id),
      chosen = target.value || settings.getItem(id)
    target.replaceChildren(new Option("System default", ""))
    devices
      .filter((d) => d.kind === kind && d.deviceId)
      .forEach((d, i) => target.add(new Option(d.label || kind + " " + (i + 1), d.deviceId)))
    if (chosen && [...target.options].some((o) => o.value === chosen)) target.value = chosen
  }
}
$("settings").onclick = () => {
  $("devices").showModal()
  refreshDevices().catch((e) => ($("devStatus").textContent = e.message))
}
$("detect").onclick = async () => {
  const errors = []
  for (const type of ["video", "audio"]) {
    try {
      stopTracks(await navigator.mediaDevices.getUserMedia({ [type]: true }))
    } catch (e) {
      errors.push(type + " unavailable: " + e.message)
    }
  }
  await refreshDevices()
  $("devStatus").textContent = errors.join(". ") || "Choose a camera and microphone above."
}
$("testVoice").onclick = () => {
  awake()
  if (sound && voiceReady) {
    say("Kitchen audio is ready.")
    $("devStatus").textContent = "Playing a test sentence."
  } else $("devStatus").textContent = "Turn voice on and wait for the models to load."
}
function cameraOff() {
  if (job) cancelTurn()
  setWatch(false)
  stopTracks(view)
  view = null
  $("video").srcObject = null
  $("video").classList.remove("on")
  $("standby").hidden = false
  $("live").textContent = "Camera off"
  $("live").classList.remove("active")
  $("camera").textContent = "Start camera"
  setBusy()
}
$("cams").onchange = () => {
  settings.setItem("cams", $("cams").value)
  cameraOff()
}
$("camera").onclick = async () => {
  if (view) {
    cameraOff()
    return
  }
  $("camera").disabled = true
  try {
    view = await navigator.mediaDevices.getUserMedia({
      video: { ...device("cams"), width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    })
    view.getVideoTracks()[0].onended = cameraOff
    $("video").srcObject = view
    await $("video").play()
    $("video").classList.add("on")
    $("standby").hidden = true
    cameraLabel()
    $("live").classList.add("active")
    $("camera").textContent = "Stop camera"
    setBusy()
    await refreshDevices()
  } catch (e) {
    cameraOff()
    line("Camera unavailable. Check Devices and close other camera apps. " + e.message, "Camera")
  } finally {
    $("camera").disabled = false
  }
}

let recording = false,
  processing = false,
  micEpoch = 0,
  transcriptId = 0,
  source,
  worklet,
  workletLoading,
  press = false
let floor = 0.005,
  frames = [],
  preRoll = [],
  quiet = 0,
  voiced = 0,
  lastMeter = 0,
  pausedUntil = 0
// Calibrate only on request. The sample contains 100 levels, no audio buffers.
let noiseLevels = null,
  noiseTimeout = null
const noiseHelp = $("noiseNote").textContent
function finishNoise(message) {
  clearTimeout(noiseTimeout)
  noiseLevels = null
  $("noise").disabled = !handsFree
  $("noiseNote").textContent = message
  discardClip()
}
function sampleLevel(rms) {
  noiseLevels.push(rms)
  if (noiseLevels.length < 100) return
  noiseLevels.sort((a, b) => a - b)
  const typical = noiseLevels[49]
  if (typical > 0.075) {
    finishNoise("Very loud background. Move the mic closer or select Only while holding Space.")
    return
  }
  floor = typical
  finishNoise("Noise measured. Try a short command with the fan still on.")
}
$("noise").onclick = () => {
  if (!handsFree || noiseLevels) return
  $("stop").click()
  noiseLevels = []
  $("noise").disabled = true
  $("noiseNote").textContent = "Measuring now. Stay quiet for two seconds."
  noiseTimeout = setTimeout(() => finishNoise("No microphone signal. Check your input device."), 5500)
}
$("devices").addEventListener("close", () => {
  if (noiseLevels) finishNoise("Measurement cancelled.")
})
function discardClip() {
  recording = false
  frames = []
  preRoll = []
  quiet = 0
  voiced = 0
}
function micOff() {
  micEpoch++
  handsFree = false
  floor = 0.005
  finishNoise(noiseHelp)
  press = false
  if (worklet) {
    worklet.port.onmessage = null
    worklet.disconnect()
    worklet = null
  }
  source?.disconnect()
  stopTracks(mic)
  mic = null
  discardClip()
  processing = false
  $("mic").textContent = "Start listening"
  $("mic").classList.remove("active")
  $("mic").setAttribute("aria-pressed", "false")
  $("level").value = 0
  $("voice").textContent = voiceReady ? "Ready · English" : "Loading voice models"
}
$("mics").onchange = () => {
  settings.setItem("mics", $("mics").value)
  micOff()
}
function waveClip(chunks, rate) {
  const n = chunks.reduce((total, x) => total + x.byteLength, 0)
  const header = new DataView(new ArrayBuffer(44))
  const str = (i, s) => [...s].forEach((ch, j) => header.setUint8(i + j, ch.charCodeAt(0)))
  str(0, "RIFF")
  header.setUint32(4, 36 + n, true)
  str(8, "WAVEfmt ")
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, rate, true)
  header.setUint32(28, rate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  str(36, "data")
  header.setUint32(40, n, true)
  return new Blob([header, ...chunks], { type: "audio/wav" })
}
// A newer deliberate action supersedes a clip still being transcribed.
// In particular an old "cancel the timer" must not target a replacement timer.
function supersedeClip() {
  transcriptId++
  processing = false
  discardClip()
  press = false
}
async function recognise(blob, epoch) {
  const id = ++transcriptId
  const started = performance.now()
  $("voice").textContent = "Transcribing…"
  processing = true
  try {
    const r = await api("listen", blob, 30000)
    if (id !== transcriptId || epoch !== micEpoch) return
    if (r.text) ask(r.text, false, started, false, elapsed(started))
    else $("perf").textContent = "No clear speech. Try holding Space."
  } catch (e) {
    if (id === transcriptId && epoch === micEpoch) line(e.message, "Microphone")
  } finally {
    if (id === transcriptId && epoch === micEpoch) processing = false
  }
}
function finishClip() {
  const enough = voiced >= 6 || (press && frames.length >= 10)
  const samples = frames
  discardClip()
  press = false
  if (enough && !processing) recognise(waveClip(samples, ctx.sampleRate), micEpoch)
}
function handleAudio({ samples, rms }) {
  if (noiseLevels) {
    if (speaking || performance.now() < pausedUntil)
      finishNoise("Measurement interrupted. Try again when quiet.")
    else sampleLevel(rms)
    return
  }
  const now = performance.now()
  const manual = $("listenMode").value === "button"
  const blocked =
    (manual && !press) ||
    processing ||
    now < pausedUntil ||
    ((speaking || (busy && !job?.background)) && !$("interrupt").checked && !press)
  if (now - lastMeter > 100) {
    $("level").value = Math.min(100, Math.sqrt(rms) * 250)
    $("voice").textContent = processing
      ? "Transcribing…"
      : manual && !press
        ? "Hold Space"
        : blocked
          ? speaking
            ? "Speaking…"
            : busy
              ? "Checking…"
              : "Paused"
          : press
            ? "Release to send"
            : recording
              ? "Hearing you…"
              : "Listening…"
    lastMeter = now
  }
  if (blocked) {
    discardClip()
    return
  }
  // Keep the first quarter second. Adapt to steady fan noise between utterances.
  const gate = Math.max(Number($("sensitivity").value), Math.min(0.11, floor * 2.7))
  const loud = rms > gate
  if (!recording) {
    preRoll.push(samples)
    if (preRoll.length > 13) preRoll.shift()
    if (!press && !loud) {
      floor = 0.975 * floor + 0.025 * rms
      return
    }
    frames = preRoll
    preRoll = []
    recording = true
  } else frames.push(samples)
  if (loud) {
    voiced++
    quiet = 0
    if (voiced === 7 && (busy || speaking)) cancelTurn()
  } else quiet++
  if (
    (!press && quiet >= Number($("pauseLength").value)) ||
    frames.length >= Math.min(850, Math.floor(95000000 / ctx.sampleRate))
  ) {
    finishClip()
  }
}
$("mic").onclick = async () => {
  if (handsFree) {
    micOff()
    return
  }
  awake()
  $("mic").disabled = true
  const epoch = ++micEpoch
  try {
    if (!ctx.audioWorklet) throw Error("Open this page in Edge or Chrome on the kitchen computer.")
    workletLoading ??= ctx.audioWorklet.addModule("/capture.js")
    await workletLoading
    if (epoch !== micEpoch) return
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...device("mics"),
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    // A device change or reset can happen while permission is pending.
    if (epoch !== micEpoch) return stopTracks(stream)
    mic = stream
    mic.getAudioTracks()[0].onended = () => {
      if (epoch === micEpoch) micOff()
    }
    source = ctx.createMediaStreamSource(mic)
    worklet = new AudioWorkletNode(ctx, "kitchen-mic", { numberOfOutputs: 0 })
    worklet.port.onmessage = (e) => {
      if (epoch === micEpoch) handleAudio(e.data)
    }
    source.connect(worklet)
    handsFree = true
    $("noise").disabled = false
    $("noiseNote").textContent = "Keep the fan running and stay quiet during the check."
    $("mic").textContent = "Stop listening"
    $("mic").classList.add("active")
    $("mic").setAttribute("aria-pressed", "true")
    $("voice").textContent = "Listening…"
    await refreshDevices()
    if ($("listenMode").value === "button") $("messages").focus({ preventScroll: true })
  } catch (e) {
    if (epoch !== micEpoch) return
    workletLoading = null
    micOff()
    line("Microphone unavailable. " + e.message, "Audio")
  } finally {
    $("mic").disabled = !voiceReady
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
    $("stop").click()
    discardClip()
    press = false
  }
  if (
    e.code !== "Space" ||
    e.target.closest("input,select,textarea,button,dialog") ||
    !handsFree ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey
  )
    return
  e.preventDefault()
  if (e.repeat || processing || noiseLevels) return
  cancelTurn()
  discardClip()
  press = true
})
document.addEventListener("keyup", (e) => {
  if (e.code === "Space" && press) {
    e.preventDefault()
    finishClip()
  }
})
window.addEventListener("blur", () => {
  if (press) {
    discardClip()
    press = false
  }
})

function cameraLabel() {
  if (!view) return
  $("live").textContent =
    "Live · " + { auto: "auto", manual: "manual", always: "all questions" }[$("frameMode").value]
}
for (const id of ["frameMode", "detail", "sensitivity", "pauseLength", "interrupt", "listenMode"]) {
  const node = $(id),
    key = "mise-" + id
  const stored = settings.getItem(key)
  if (node.type === "checkbox") node.checked = stored === "true"
  else if ([...node.options].some((o) => o.value === stored)) node.value = stored
  node.onchange = () => {
    settings.setItem(key, node.type === "checkbox" ? String(node.checked) : node.value)
    cameraLabel()
  }
}
