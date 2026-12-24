"use strict"
const $ = (id) => document.getElementById(id)
const store = "mise-service-v1"
const blank = () => ({ index: 0, steps: menu.map(() => 0), timers: [] })
// A blocked or full browser store must not disable live timers and device controls.
const memory = new Map()
const settings = {
  getItem(key) {
    if (memory.has(key)) return memory.get(key)
    try {
      return localStorage.getItem(key)
    } catch {
      $("temporary").hidden = false
      return null
    }
  },
  setItem(key, value) {
    memory.set(key, value)
    try {
      localStorage.setItem(key, value)
    } catch {
      $("temporary").hidden = false
    }
  },
}
function restore() {
  const recovered = blank()
  try {
    const old = JSON.parse(settings.getItem(store))
    if (!old) return recovered
    if (Number.isInteger(old.index) && menu[old.index]) recovered.index = old.index
    if (Array.isArray(old.steps) && old.steps.length === menu.length) {
      recovered.steps = old.steps.map((n, i) =>
        Number.isInteger(n) && n >= 0 && n <= menu[i][2].length ? n : 0,
      )
    }
    // Timers are independent of menu progress. Retain every valid deadline.
    const seen = new Set()
    for (const t of Array.isArray(old.timers) ? old.timers : []) {
      if (
        !t ||
        !/^t[0-9a-f-]{36}$/i.test(t.id) ||
        seen.has(t.id) ||
        typeof t.name !== "string" ||
        !Number.isFinite(t.end)
      )
        continue
      seen.add(t.id)
      recovered.timers.push({
        id: t.id,
        name: t.name,
        end: t.end,
        rang: t.rang === true && t.end <= Date.now(),
      })
    }
  } catch {
    $("recovery").hidden = false
  }
  return recovered
}
let state = restore()
const save = () => settings.setItem(store, JSON.stringify(state))
const dish = () => menu[state.index]
const instruction = () =>
  dish()[2][state.steps[state.index]] || "Dish complete. Select another dish to continue."
let lastAnswer = ""
let historyLog = [],
  paired = "",
  modelOnline = false,
  voiceReady = false,
  sound = true,
  solo = false
let view = null,
  mic = null,
  watch = false,
  busy = false,
  handsFree = false,
  turn = 0
let lastWarning = "",
  lastTime = 0,
  watchEpoch = 0

async function api(path, data = {}, timeout = 100000, signal = null) {
  const r = await fetch("/" + path, {
    method: "POST",
    headers: { "X-Mise": "1" },
    body: data instanceof Blob ? data : JSON.stringify(data),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout),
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
  const message = document.createElement("span")
  message.textContent = text
  if (text && author !== "You") $("announce").textContent = text
  p.append(b, message)
  const box = $("messages")
  box.append(p)
  if (box.children.length > 24) box.firstChild.remove()
  box.scrollTop = box.scrollHeight
  return message
}
function reply(text) {
  awake()
  line(text)
  say(text)
}
function elapsed(start) {
  const seconds = (performance.now() - start) / 1000
  return seconds.toFixed(seconds < 0.1 ? 3 : 2) + "s"
}
$("stop").onclick = () => {
  cancelTurn()
  supersedeClip()
  $("perf").textContent = "Stopped"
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
    if (state.index === i) button.setAttribute("aria-current", "step")
    button.classList.toggle("finished", complete)
    button.onclick = () => {
      cancelTurn()
      supersedeClip()
      state.index = i
      render()
      $("list").children[i].focus({ preventScroll: true })
    }
    $("list").append(button)
  })
  const n = state.steps[state.index]
  $("step").textContent =
    n === dish()[2].length ? "Complete" : "Step " + (n + 1) + " of " + dish()[2].length
  $("dish").textContent = dish()[0]
  $("instruction").textContent = instruction()
  const item = suggested()
  $("suggest").hidden = !item
  if (item) $("suggest").textContent = "Start " + item[0] + " min · " + item[1]
  $("prev").disabled = !n
  $("next").disabled = n === dish()[2].length
  $("next").textContent = $("next").disabled ? "Complete" : "Finish step"
  if (busy) cancelTurn()
  previousFrame = null
  watchEpoch++
  save()
}
function move(delta) {
  supersedeClip()
  const i = state.index
  state.steps[i] = Math.max(0, Math.min(dish()[2].length, state.steps[i] + delta))
  if (delta > 0 && state.steps[i] === dish()[2].length) {
    const future = menu.map((d, j) => j).filter((j) => state.steps[j] < menu[j][2].length)
    state.index = future.find((j) => j > i) ?? future[0] ?? i
  }
  render()
  return dish()[0] + ". " + instruction()
}
$("suggest").onclick = () => reply(suggestTimer())
$("prev").onclick = () => move(-1)
$("next").onclick = () => move(1)
$("read").onclick = () => {
  awake()
  say(instruction())
}
$("reset").onclick = () => {
  if (confirm("Clear all meal progress, conversation and timers?")) {
    cancelTurn()
    micOff()
    setWatch(false)
    setBusy()
    historyLog = []
    lastAnswer = ""
    clearGuideAudio()
    timings.length = 0
    measurement = null
    $("perf").textContent = "Waiting for first question"
    $("recovery").hidden = true
    state = blank()
    $("messages").replaceChildren()
    render()
    tick()
    line("Service reset. Start with the gratin.")
  }
}

let ctx, wake
function awake() {
  if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" })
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
$("arm").onclick = () => {
  awake()
  beep()
}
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
const timerAlerts = document.querySelectorAll(".timer-alert")
function tick() {
  $("arm").hidden = !state.timers.length || ctx?.state === "running"
  const alerts = []
  const expired = []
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
      btn.onclick = () => removeTimer(t)
      const extend = document.createElement("button")
      extend.textContent = "+1 min"
      extend.className = "outline"
      extend.setAttribute("aria-label", "+1 min · " + t.name + " timer")
      extend.onclick = () => reply(extendTimer(t, 60))
      el.append(label, document.createElement("strong"), btn, extend)
      box.append(el)
    }
    const done = !remaining(t)
    el.classList.toggle("expired", done)
    const display = done ? "Done" : clock(t)
    if (el.children[1].textContent !== display) el.children[1].textContent = display
    const action = done ? "Dismiss" : "Cancel"
    if (el.children[2].textContent !== action) {
      el.children[2].textContent = action
      el.children[2].setAttribute("aria-label", action + " " + t.name + " timer")
    }
    if (done) expired.push(t.name)
    if (done && !t.rang) {
      alerts.push(t.name)
      t.rang = true
    }
  }
  if (!state.timers.length && box.textContent !== "No active timers")
    box.textContent = "No active timers"
  const message = expired.length ? "Timer finished · " + expired.join(", ") : ""
  // A modal makes the rest of the document inert, including live regions.
  for (const alert of timerAlerts) {
    if (alert.textContent !== message) alert.textContent = message
  }
  if (alerts.length) {
    save()
    cancelTurn()
    pausedUntil = performance.now() + 900
    beep()
    reply("Timer finished. " + alerts.join(", ") + ".")
  }
}
function startTimer(seconds, name) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 43200)
    return "Choose a duration between one second and twelve hours."
  supersedeClip()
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
function normalise(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/’/g, "'")
    .replace(/[.,?!]+$/g, "")
    .replace(/, /g, " ")
    .replace(/^(hey )?(chef|mise) /, "")
    .replace(/^(?:please |could you |can you )/, "")
    .replace(/ please$/, "")
    .trim()
}
const repeatRequest = /^(?:repeat(?: that| (?:the |your )?last answer)?|say that again)$/
function command(text) {
  const s = normalise(text)
  if (
    /^(what('s| is) next|what (should|shall|do) i (do )?next|read( the)?( current)? step|repeat( the)? step|next instruction)$/.test(
      s,
    )
  )
    return instruction()
  if (/^(next step|finish step|step (done|complete))$/.test(s)) return move(1)
  if (/^(back|previous step)$/.test(s)) return move(-1)
  if (/^(start|set) (the )?(suggested|recommended) timer$/.test(s)) return suggestTimer()
  if (/^(what (should|can) i do while i wait|while i wait)$/.test(s)) return whileWaiting()
  // Under fan noise Whisper can mishear "stop listening" as "start listening".
  // A voice command can turn capture off. Only a user click can turn it back on.
  if (/^(?:start|resume) listening$/.test(s)) {
    if (handsFree) micOff()
    return "Microphone off. Click Start listening to resume."
  }
  if (/^(?:(?:pause|stop) listening|mute (?:the |my )?(?:mic|microphone))$/.test(s)) {
    micOff()
    return "Microphone off. Click Start listening to resume."
  }
  if (/^(?:stop|turn off) (?:the )?camera$/.test(s)) {
    cameraOff()
    return "Camera and Watch off."
  }
  if (/^(?:stop watching|turn off watch)$/.test(s)) {
    setWatch(false)
    return "Watch off."
  }
  if (repeatRequest.test(s)) return lastAnswer || "No previous answer yet."
  const timer = timerCommand(s)
  if (timer !== null) return timer
  if (/^(stop|stop talking|quiet)$/.test(s)) {
    stopSpeech()
    return "Stopped."
  }
  if (/(split|broken|separat|oily)/.test(s) && /butter sauce|beurre blanc/.test(s))
    return "Take the sauce off the heat. In a clean bowl, whisk a teaspoon of cool water and slowly drizzle in the split sauce while whisking."
  return physicalCheck(s) ?? offlineGuide(s)
}

function snapshot(background = false) {
  const v = $("video")
  if (!view || !v.videoWidth || v.readyState < 2)
    throw Error("No camera frame. Check the preview and try again.")
  const scale = Math.min(
    1,
    (background ? 384 : Number($("detail").value)) / Math.max(v.videoWidth, v.videoHeight),
  )
  const c = document.createElement("canvas")
  c.width = Math.round(v.videoWidth * scale)
  c.height = Math.round(v.videoHeight * scale)
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height)
  return c.toDataURL("image/jpeg", 0.78)
}
function setBusy() {
  $("look").disabled = !view
  $("watch").disabled = !view || !modelOnline
  $("question").lastElementChild.textContent = busy && !job?.background ? "Ask again" : "Ask"
}
async function ask(
  text,
  background = false,
  started = performance.now(),
  forceFrame = false,
  transcription = "",
) {
  if (background && (!modelOnline || busy || speaking || recording || processing)) return
  if (!background) {
    awake()
    supersedeClip()
    cancelTurn()
    line(text, "You")
    const check =
      /^(?:(?:hey )?(?:mise|chef)[, ]+)?(?:please )?(?:check this|check my work|check the current step)(?: please)?[.!?]*$/i.test(
        text.trim(),
      )
    if (check && view && $("frameMode").value !== "manual") forceFrame = true
    const answer = forceFrame
      ? null
      : check
        ? view
          ? "Manual camera mode. Press Check this to send one photo."
          : "Start the camera before asking me to check your work."
        : command(text)
    if (answer !== null) {
      const m = (measurement = { start: started, stt: transcription, kind: "Local command" })
      recordTiming(m)
      showStats(m)
      // Replaying an action must never execute it again.
      const replay = repeatRequest.test(normalise(text))
      if (!replay) lastAnswer = answer
      line(answer)
      if (answer !== "Stopped.") say(answer, m, !replay)
      return
    }
    if (paired && !modelOnline) {
      const message = (solo ? "Solo" : "Desktop") + " offline. Steps and timers still work."
      line(message, "Connection")
      $("perf").textContent = "Offline · request not sent"
      say(message)
      probe()
      return
    }
    if (!paired) {
      say(
        solo
          ? "The model is still offline."
          : "Desktop not connected. You can still ask for recipe steps and timers.",
      )
      line(
        solo
          ? "The local model isn't ready yet. Check the console for download progress."
          : "Connect the desktop or start Solo for AI answers. The meal guide and timers work offline.",
        "Mise",
      )
      return
    }
  }
  const id = ++turn,
    epoch = watchEpoch,
    token = generation
  const request = (job = { id: crypto.randomUUID(), controller: new AbortController(), background })
  const attach = !!view && (background || forceFrame || wantsFrame(text, $("frameMode").value))
  const stats = (measurement = {
    start: started,
    stt: transcription,
    kind: background ? "Watch" : attach ? "Camera" : "Text",
  })
  busy = true
  setBusy()
  let result = "",
    unsaid = "",
    bubble = null
  try {
    const context = attach && !forceFrame && !background ? "" : recipeContext(text)
    $("perf").textContent = background
      ? "Checking camera…"
      : attach
        ? "Sending snapshot…"
        : "Asking without a photo…"
    const payload = {
      job: request.id,
      question: forceFrame ? checkPrompt : text,
      context,
      history: background || (attach && !forceFrame) ? [] : historyLog,
      image: attach ? snapshot(background) : null,
      watch: background,
      coach: forceFrame,
    }
    for await (const part of responseEvents(payload, request.controller.signal)) {
      if (id !== turn || epoch !== watchEpoch) return
      if (part.delta) {
        result += part.delta
        if (!stats.first) {
          reachable(true)
          stats.first = elapsed(started)
          showStats(stats)
        }
        if (background) continue
        if (!bubble) bubble = line("", attach ? "Mise · Camera" : "Mise")
        bubble.textContent = result.trimStart()
        const log = $("messages")
        log.scrollTop = log.scrollHeight
        unsaid += part.delta
        const n = sentenceEnd(unsaid)
        if (n) {
          speakPart(unsaid.slice(0, n), token, stats)
          unsaid = unsaid.slice(n)
        }
      }
      if (part.done) {
        stats.total = elapsed(started)
        stats.rate = part.tokens_s
        stats.model = part.model_ms
        recordTiming(stats)
        showStats(stats)
        result = result.trim()
        if (!result) throw Error("Empty answer. Try asking again.")
        if (background) {
          if (
            !watch ||
            performance.now() - started > 12000 ||
            /silent/i.test(result) ||
            result === lastWarning ||
            Date.now() - lastTime < 90000 ||
            recording ||
            processing ||
            document.hidden
          )
            return
          lastWarning = result
          lastTime = Date.now()
          line(result, "Watch")
          say(result, stats)
        } else {
          if (!part.truncated) lastAnswer = result
          $("announce").textContent = result
          if (part.truncated) bubble.textContent += " …"
          else speakPart(unsaid, token, stats)
          historyLog.push({ role: "user", content: text }, { role: "assistant", content: result })
          historyLog = historyLog.slice(-6)
        }
      }
    }
  } catch (e) {
    if (id === turn) {
      $("perf").textContent = "No complete answer"
      stopSpeech()
      if (bubble) bubble.textContent += " [interrupted]"
      line(e.message, "Connection")
      if (background) setWatch(false)
      if (!background && !request.controller.signal.aborted)
        say("I lost the answer. Please try again. Timers still work.")
    }
  } finally {
    if (id === turn) {
      job = null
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
const checkPrompt = "Check this view against the current step. What should I adjust, if anything?"
$("look").onclick = () => ask("Check this", false, performance.now(), true)
function setWatch(active) {
  if (job?.background) cancelTurn()
  previousFrame = null
  watch = active
  $("watch").setAttribute("aria-pressed", watch)
  $("watch").classList.toggle("active", watch)
  $("watch").textContent = watch ? "Watching" : "Watch off"
}
$("watch").onclick = () => {
  if (
    !watch &&
    !confirm(
      "Check for changes every 20 seconds and send snapshots to " +
        (solo ? "this PC" : "your paired desktop") +
        " for occasional tips? Watch can miss changes. Stay with the food.",
    )
  )
    return
  setWatch(!watch)
}
setInterval(() => {
  if (
    watch &&
    !speaking &&
    !busy &&
    !recording &&
    !noiseLevels &&
    !processing &&
    !document.hidden &&
    Date.now() - lastTime >= 90000 &&
    sceneChanged()
  )
    ask("", true)
}, 20000)
