"use strict"
const $ = (id) => document.getElementById(id)
const store = "mise-service-v1"
const blank = () => ({ index: 0, steps: menu.map(() => 0), timers: [] })
let state = JSON.parse(localStorage.getItem(store)) || blank()
const save = () => localStorage.setItem(store, JSON.stringify(state))
const dish = () => menu[state.index]
const instruction = () =>
  dish()[2][state.steps[state.index]] || "Dish complete. Select another dish to continue."
let historyLog = [],
  paired = "",
  voiceReady = false,
  sound = true,
  audio,
  generation = 0,
  speaking = false
let view = null,
  mic = null,
  watch = false,
  busy = false,
  handsFree = false,
  turn = 0
let lastWarning = "",
  lastTime = 0,
  lastSTT = 0,
  watchEpoch = 0

async function api(path, data = {}, timeout = 100000) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "X-Mise": "1" },
    body: data instanceof Blob ? data : JSON.stringify(data),
    signal: AbortSignal.timeout(timeout),
  })
  if (path === "speak" && r.ok) return r.blob()
  const result = await r.json()
  if (!r.ok || result.error) throw Error(result.error || "Request failed")
  return result
}
function line(text, author = "Mise") {
  const p = document.createElement("p"),
    b = document.createElement("b")
  b.textContent = author
  p.append(b, document.createTextNode(text))
  const box = $("messages")
  box.append(p)
  if (box.children.length > 24) box.firstChild.remove()
  box.scrollTop = box.scrollHeight
}
function stopSpeech() {
  generation++
  if (audio) {
    audio.pause()
    URL.revokeObjectURL(audio.src)
    audio = null
  }
  speaking = false
}
async function say(text, started = 0) {
  stopSpeech()
  if (!voiceReady || !sound) return
  const token = generation
  speaking = true
  try {
    const start = performance.now()
    const blob = await api("speak", { text }, 30000)
    if (token !== generation) return
    const a = (audio = new Audio(URL.createObjectURL(blob)))
    a.onended = () => {
      if (token === generation) stopSpeech()
    }
    await a.play()
    if (started && token === generation)
      $("perf").textContent += " · speech " + elapsed(start) + " · total " + elapsed(started)
  } catch (e) {
    if (token === generation) {
      stopSpeech()
      line("Audio playback failed. Check Devices and Windows output.", "Audio")
    }
  }
}
function reply(text) {
  line(text)
  say(text)
}
function elapsed(start) {
  return ((performance.now() - start) / 1000).toFixed(2) + "s"
}
$("stop").onclick = () => {
  stopSpeech()
  turn++
  busy = false
  setBusy()
}
$("sound").onclick = () => {
  sound = !sound
  $("sound").textContent = sound ? "Voice on" : "Voice off"
  $("sound").setAttribute("aria-pressed", sound)
  if (!sound) stopSpeech()
}
function render() {
  const total = menu.reduce((s, d) => s + d[2].length, 0),
    done = state.steps.reduce((s, n) => s + n, 0)
  $("progress").textContent = done + " of " + total + " steps"
  $("done").max = total
  $("done").value = done
  $("list").replaceChildren()
  menu.forEach(([name, course, steps], i) => {
    const button = document.createElement("button"),
      complete = state.steps[i] === steps.length
    button.innerHTML =
      '<span class="n">' +
      (complete ? "✓" : i + 1) +
      "</span><span>" +
      name +
      "<small>" +
      course +
      " · " +
      state.steps[i] +
      "/" +
      steps.length +
      "</small></span>"
    button.classList.toggle("chosen", state.index === i)
    button.classList.toggle("finished", complete)
    button.onclick = () => {
      state.index = i
      render()
    }
    $("list").append(button)
  })
  const n = state.steps[state.index]
  $("step").textContent =
    n === dish()[2].length ? "Complete" : "Step " + (n + 1) + " of " + dish()[2].length
  $("dish").textContent = dish()[0]
  $("instruction").textContent = instruction()
  $("prev").disabled = !n
  $("next").disabled = n === dish()[2].length
  $("next").textContent = $("next").disabled ? "Complete" : "Finish step"
  watchEpoch++
  save()
}
function move(delta) {
  const i = state.index
  state.steps[i] = Math.max(0, Math.min(dish()[2].length, state.steps[i] + delta))
  if (delta > 0 && state.steps[i] === dish()[2].length) {
    const future = menu.map((d, j) => j).filter((j) => state.steps[j] < menu[j][2].length)
    state.index = future.find((j) => j > i) ?? future[0] ?? i
  }
  render()
  return dish()[0] + ". " + instruction()
}
$("prev").onclick = () => move(-1)
$("next").onclick = () => move(1)
$("read").onclick = () => say(instruction())
$("reset").onclick = () => {
  if (confirm("Clear all meal progress, conversation and timers?")) {
    stopSpeech()
    turn++
    busy = false
    setWatch(false)
    setBusy()
    historyLog = []
    state = blank()
    $("messages").replaceChildren()
    render()
    tick()
    line("Service reset. Start with the gratin.")
  }
}

let ctx, wake
function awake() {
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === "suspended") ctx.resume()
  if (!wake || wake.released)
    navigator.wakeLock
      ?.request("screen")
      .then((w) => (wake = w))
      .catch(() => {})
}
document.addEventListener("click", awake)
document.addEventListener("visibilitychange", () => {
  if (ctx && !document.hidden) awake()
})
function beep() {
  if (!ctx) return
  for (const delay of [0, 0.28, 0.56]) {
    const o = ctx.createOscillator(),
      gain = ctx.createGain(),
      start = ctx.currentTime + delay
    o.frequency.value = 780
    gain.gain.value = 0.12
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.21)
    o.connect(gain)
    gain.connect(ctx.destination)
    o.start(start)
    o.stop(start + 0.22)
  }
}
function remaining(t) {
  return Math.max(0, Math.ceil((t.end - Date.now()) / 1000))
}
function clock(t) {
  const s = remaining(t)
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
}
function tick() {
  const alerts = []
  const box = $("clocks")
  for (const t of state.timers) {
    let el = $(t.id)
    if (!el) {
      if (!box.children.length) box.textContent = ""
      el = document.createElement("div")
      el.className = "clock"
      el.id = t.id
      const label = document.createElement("span"),
        btn = document.createElement("button")
      label.textContent = t.name
      btn.onclick = () => {
        state.timers = state.timers.filter((x) => x !== t)
        el.remove()
        save()
        tick()
      }
      el.append(label, document.createElement("strong"), btn)
      box.append(el)
    }
    const done = !remaining(t)
    el.classList.toggle("expired", done)
    el.children[1].textContent = done ? "Done" : clock(t)
    el.children[2].textContent = done ? "Dismiss" : "Cancel"
    if (done && !t.rang) {
      alerts.push(t.name)
      t.rang = true
      save()
    }
  }
  if (!state.timers.length) box.textContent = "No active timers"
  if (alerts.length) {
    beep()
    reply("Timer finished. " + alerts.join(", ") + ".")
  }
}
function startTimer(seconds, name) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 43200)
    return "Choose a duration between one second and twelve hours."
  state.timers.push({
    id: "t" + crypto.randomUUID(),
    name: name || dish()[0],
    end: Date.now() + seconds * 1000,
  })
  save()
  tick()
  return (
    (name || dish()[0]) +
    " timer started for " +
    (seconds >= 60 ? Math.floor(seconds / 60) + (seconds < 120 ? " minute" : " minutes") : "") +
    (seconds % 60
      ? (seconds >= 60 ? " " : "") + (seconds % 60) + (seconds % 60 === 1 ? " second" : " seconds")
      : "") +
    "."
  )
}
$("add").onclick = () => {
  $("label").value = dish()[0]
  $("custom").showModal()
}
$("newTimer").onsubmit = (e) => {
  e.preventDefault()
  $("custom").close()
  reply(startTimer(60 * Number($("mins").value) + Number($("secs").value), $("label").value.trim()))
}
document
  .querySelectorAll("[data-min]")
  .forEach((b) => (b.onclick = () => reply(startTimer(60 * Number(b.dataset.min)))))
setInterval(tick, 500)
function command(text) {
  let s = text
    .toLowerCase()
    .replace(/[.,?!]+$/g, "")
    .replace(/, /g, " ")
    .replace(/^(hey )?(chef|mise) /, "")
    .trim()
  if (
    /^(what('s| is) next|what should i do next|read( the)?( current)? step|repeat( that)?|next instruction)$/.test(
      s,
    )
  )
    return instruction()
  if (/^(next step|finish step|step (done|complete))$/.test(s)) return move(1)
  if (/^(back|previous step)$/.test(s)) return move(-1)
  if (/^(timers|how much time is left|check timers)$/.test(s))
    return state.timers.map((t) => t.name + " " + clock(t)).join(". ") || "No timers running."
  if (/^(stop|stop talking|quiet)$/.test(s)) {
    stopSpeech()
    return "Stopped."
  }
  if (/(split|broken|separat|oily)/.test(s) && /butter sauce|beurre blanc/.test(s))
    return "Take the sauce off the heat. In a clean bowl, whisk a teaspoon of cool water and slowly drizzle in the split sauce while whisking."
  if (/duck/.test(s) && /temperature|done|safe|ready|pink/.test(s))
    return "Check the thickest part of each duck breast with a food thermometer. Verify 74 degrees Celsius. Colour and a camera image cannot establish safety."
  if (!/\btimer\b/.test(s)) return null
  const numbers =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
      " ",
    )
  const tens = { thirty: 30, forty: 40, fifty: 50, sixty: 60 }
  s = s.replace(/\b[a-z]+\b/g, (w) => (numbers.includes(w) ? numbers.indexOf(w) : (tens[w] ?? w)))
  s = s
    .replace(/\b(20|30|40|50)[ -]([1-9])\b/g, (_, a, b) => Number(a) + Number(b))
    .replace(/\b(an?) (minute|second|hour)\b/g, "1 $2")
  const m = s.match(
    /^(?:(?:set|start|at) )?(?:a )?(?:timer (?:for )?)?(\d+)[ -](seconds?|minutes?|hours?)(?: timer)?(?: (?:called|for) (.+))?$/,
  )
  if (!m) return "I didn't change any timers. Try saying set a timer for five minutes."
  return startTimer(Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2][0]], m[3])
}

function snapshot() {
  const v = $("video")
  if (!view || !v.videoWidth || v.readyState < 2)
    throw Error("No camera frame. Check the preview and try again.")
  const scale = Math.min(1, 704 / Math.max(v.videoWidth, v.videoHeight))
  const c = document.createElement("canvas")
  c.width = Math.round(v.videoWidth * scale)
  c.height = Math.round(v.videoHeight * scale)
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height)
  return c.toDataURL("image/jpeg", 0.78)
}
function setBusy() {
  $("look").disabled = !view || busy
  $("watch").disabled = !view || !paired
  $("question").lastElementChild.textContent = busy ? "Wait…" : "Ask"
}
async function ask(text, background = false, started = performance.now()) {
  if (!background) {
    line(text, "You")
    const answer = command(text)
    if (answer !== null) {
      if (started < performance.now() - 50)
        $("perf").textContent = "STT " + lastSTT + "s · local command"
      line(answer)
      say(answer, started < performance.now() - 50 ? started : 0)
      return
    }
    if (busy) {
      line("Still checking. Use Stop reply to interrupt.")
      return
    }
    stopSpeech()
  }
  if (busy) return
  const id = ++turn,
    epoch = watchEpoch,
    start = performance.now()
  busy = true
  setBusy()
  try {
    const recipes = menu.filter(([name]) =>
      name
        .toLowerCase()
        .split(" ")
        .some((w) => w.length > 3 && text.toLowerCase().includes(w)),
    )
    const context = [
      dish()[0] + ": " + instruction(),
      ...menu.flatMap(([n, , steps], i) =>
        state.steps[i] && i !== state.index ? [n + " " + state.steps[i] + "/" + steps.length] : [],
      ),
      ...state.timers.map((t) => t.name + " " + clock(t) + " remaining (min:sec)"),
      ...recipes.map((d) => d[0] + " " + d[2].join(" ")),
    ].join(" · ")
    $("perf").textContent = background ? "Checking camera…" : "Waiting for desktop…"
    const data = await api("ask", {
      question: text,
      context,
      history: background ? [] : historyLog,
      image: view ? snapshot() : null,
      watch: background,
    })
    if (id !== turn) return
    if (epoch !== watchEpoch) {
      $("perf").textContent = "View changed · result discarded"
      return
    }
    $("perf").textContent =
      (started < start - 50 ? "STT " + lastSTT + "s · " : "") +
      "Model " +
      data.model_ms +
      "ms · round trip " +
      elapsed(start) +
      (data.tokens_s ? " · " + data.tokens_s + " tok/s" : "")
    if (background) {
      if (
        !watch ||
        performance.now() - start > 12000 ||
        /silent/i.test(data.text) ||
        data.text === lastWarning ||
        Date.now() - lastTime < 90000
      )
        return
      lastWarning = data.text
      lastTime = Date.now()
    } else {
      historyLog.push({ role: "user", content: text }, { role: "assistant", content: data.text })
      historyLog = historyLog.slice(-6)
    }
    line(data.text, background ? "Watch" : "Mise")
    say(data.text, started)
  } catch (e) {
    if (id === turn) {
      $("perf").textContent = "No answer"
      line(e.message, "Connection")
      if (background) setWatch(false)
    }
  } finally {
    if (id === turn) {
      busy = false
      setBusy()
    }
  }
}
$("question").onsubmit = (e) => {
  e.preventDefault()
  const query = $("ask").value.trim()
  if (query) ask(query)
  $("ask").value = ""
}
$("look").onclick = () =>
  ask("Check this view against the current step. What should I adjust, if anything?")
function setWatch(active) {
  watch = active
  watchEpoch++
  $("watch").classList.toggle("active", watch)
  $("watch").textContent = watch ? "Watching" : "Watch off"
}
$("watch").onclick = () => {
  if (
    !watch &&
    !confirm(
      "Send one frame to your paired PC every 20 seconds for occasional tips? Watch can miss changes. Stay with the food.",
    )
  )
    return
  setWatch(!watch)
}
setInterval(() => {
  if (watch && !speaking && !busy && !recording && !document.hidden) ask("", true)
}, 20000)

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
      chosen = target.value || localStorage.getItem(id)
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
  if (sound && voiceReady) {
    say("Kitchen audio is ready.")
    $("devStatus").textContent = "Playing a test sentence."
  } else $("devStatus").textContent = "Turn voice on and wait for the models to load."
}
function cameraOff() {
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
  localStorage.setItem("cams", $("cams").value)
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
    $("live").textContent = "Live · attach to questions"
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
  meterId,
  source,
  recorder,
  processing = false,
  micEpoch = 0
function micOff() {
  micEpoch++
  handsFree = false
  clearInterval(meterId)
  if (recorder?.state === "recording") recorder.stop()
  source?.disconnect()
  stopTracks(mic)
  mic = null
  recording = false
  processing = false
  $("mic").textContent = "Start listening"
  $("mic").classList.remove("active")
  $("voice").textContent = voiceReady ? "Ready · English" : "Loading voice models"
}
$("mics").onchange = () => {
  localStorage.setItem("mics", $("mics").value)
  micOff()
}
async function recognise(blob, epoch) {
  if (epoch !== micEpoch) return
  const started = performance.now()
  $("voice").textContent = "Transcribing…"
  processing = true
  try {
    const r = await api("listen", blob, 30000)
    if (epoch !== micEpoch) return
    lastSTT = elapsed(started).slice(0, -1)
    if (r.text) await ask(r.text, false, started)
  } catch (e) {
    if (epoch === micEpoch) line(e.message, "Microphone")
  } finally {
    if (epoch === micEpoch) {
      processing = false
      $("voice").textContent = "Listening…"
    }
  }
}
$("mic").onclick = async () => {
  if (handsFree) {
    micOff()
    return
  }
  awake()
  try {
    mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...device("mics"),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    const epoch = ++micEpoch
    mic.getAudioTracks()[0].onended = micOff
    source = ctx.createMediaStreamSource(mic)
    const meter = ctx.createAnalyser()
    meter.fftSize = 2048
    source.connect(meter)
    const buffer = new Float32Array(meter.fftSize)
    handsFree = true
    $("mic").textContent = "Stop listening"
    $("mic").classList.add("active")
    $("voice").textContent = "Listening…"
    // Short, independently decodable WebM clips. Keep up to 2 s of pre-roll.
    let lastLoud = 0,
      began = 0,
      speechStart = 0
    function openClip() {
      const r = (recorder = new MediaRecorder(mic))
      const chunks = []
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        if (r.keep && epoch === micEpoch) {
          if (chunks.length) recognise(new Blob(chunks, { type: r.mimeType }), epoch)
          else processing = false
        }
      }
      r.start()
      began = performance.now()
    }
    meterId = setInterval(() => {
      if (processing || busy || speaking) {
        if (!processing) $("voice").textContent = speaking ? "Speaking…" : "Checking…"

        if (recorder?.state === "recording") recorder.stop()
        recording = false
        return
      }
      if (!recorder || recorder.state !== "recording") {
        $("voice").textContent = "Listening…"
        openClip()
      }
      meter.getFloatTimeDomainData(buffer)
      const rms = Math.sqrt(buffer.reduce((s, x) => s + x * x, 0) / buffer.length)
      const now = performance.now()
      if (rms > 0.026) {
        if (!recording) {
          speechStart = now
          $("voice").textContent = "Hearing you…"
        }
        recording = true
        lastLoud = now
      }
      if (recording && (now - lastLoud > 740 || now - began > 17000)) {
        recorder.keep = lastLoud - speechStart >= 120
        recording = false
        recorder.stop()
        if (recorder.keep) processing = true
        else $("voice").textContent = "Listening…"
      } else if (!recording && now - began > 2000) recorder.stop()
    }, 50)
    await refreshDevices()
  } catch (e) {
    micOff()
    line("Microphone unavailable. " + e.message, "Audio")
  }
}

function reachable(ok) {
  $("connect").textContent = paired ? (ok ? "Desktop online" : "Desktop offline") : "Connect desktop"
  $("connect").classList.toggle("active", !!paired && ok)
}
async function ping() {
  const target = paired
  if (!target) return
  try {
    await api("ping", {}, 8000)
    if (target === paired) reachable(true)
  } catch (e) {
    if (target === paired) reachable(false)
  }
}
setInterval(ping, 30000)
function pairing(ip) {
  paired = ip
  reachable(false)
  ping()
  $("paired").textContent = ip ? "Saved desktop · " + ip : "No desktop saved"
  $("test").disabled = $("forget").disabled = !ip
  if (!paired) {
    setWatch(false)
    historyLog = []
  }
  setBusy()
}
$("connect").onclick = () => $("network").showModal()
$("pair").onsubmit = async (e) => {
  e.preventDefault()
  $("networkStatus").textContent = "Connecting…"
  try {
    const r = await api("pair", { code: $("code").value }, 9000)
    $("code").value = ""
    pairing(r.ip)
    $("networkStatus").textContent = "Paired. Try a question or run the connection test."
  } catch (e) {
    $("networkStatus").textContent = e.message
  }
}
$("forget").onclick = async () => {
  await api("forget")
  pairing("")
  $("networkStatus").textContent = "Pairing cleared."
}
$("test").onclick = async () => {
  $("networkStatus").textContent = "Testing…"
  try {
    const r = await api("test")
    $("networkStatus").textContent =
      "Median " + r.median + " ms · peak " + r.max + " ms · effective upload " + r.mbps + " Mbps"
  } catch (e) {
    $("networkStatus").textContent = e.message
  }
}
async function init() {
  try {
    const status = await api("status")
    pairing(status.ip)
    voiceReady = status.voice === "Ready"
    $("mic").disabled = !voiceReady
    $("voice").textContent = voiceReady ? "Ready · English" : status.voice
    if (status.voice.startsWith("Loading")) setTimeout(init, 2500)
  } catch (e) {
    $("voice").textContent = "Restart Kitchen.cmd and reload this page."
  }
}
render()
tick()
init()
refreshDevices().catch(() => {})
line(
  "Try “What’s next?” or “Set a timer for five minutes.” With the camera on, each AI question includes a fresh snapshot.",
)
