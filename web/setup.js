"use strict"
let connectionRevision = 0
function reachable(ok) {
  connectionRevision++
  modelOnline = !!paired && ok
  if (!modelOnline && watch) setWatch(false)
  setBusy()
  $("connect").textContent = solo
    ? ok
      ? "Solo online"
      : paired
        ? "Solo offline"
        : "Solo setup"
    : paired
      ? ok
        ? "Desktop online"
        : "Desktop offline"
      : "Connect desktop"
  $("connect").classList.toggle("active", !!paired && ok)
}
async function ping() {
  const revision = connectionRevision
  const target = paired
  if (!target) return
  try {
    await api("ping", {}, 8000)
    if (revision === connectionRevision) reachable(true)
  } catch (e) {
    if (revision !== connectionRevision) return
    reachable(false)
    // An older desktop can leave a stream hanging long after its ping fails.
    // Free hands-free capture immediately, without replaying the question.
    if (job && !job.background) {
      cancelTurn()
      $("perf").textContent = "No complete answer"
      line("Connection lost. Answer interrupted. Steps and timers still work.", "Connection")
    }
  }
}
// Leave an online relay alone between checks. After an outage, detect recovery sooner.
let pinging = false
async function probe() {
  if (pinging || !paired) return
  pinging = true
  try {
    await ping()
  } finally {
    pinging = false
  }
}
setInterval(() => {
  if (!modelOnline) probe()
}, 6000)
setInterval(probe, 30000)
window.addEventListener("online", probe)
function pairing(ip) {
  paired = ip
  reachable(false)
  probe()
  $("paired").textContent = solo ? "Local model" : ip ? "Saved desktop · " + ip : "No desktop saved"
  $("test").disabled = $("forget").disabled = !ip
  if (!paired) {
    setWatch(false)
    historyLog = []
    lastAnswer = ""
    clearGuideAudio()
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
    cancelTurn()
    setWatch(false)
    historyLog = []
    lastAnswer = ""
    clearGuideAudio()
    pairing(r.ip)
    $("networkStatus").textContent = "Paired. Try a question or run the connection test."
  } catch (e) {
    $("networkStatus").textContent = e.message
  }
}
$("forget").onclick = async () => {
  cancelTurn()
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
    solo = !!status.solo
    if (solo) {
      $("pair").hidden = true
      $("forget").hidden = true
      $("pairHelp").textContent =
        "Solo runs the model on this computer. The test measures loopback speed only."
      if (!measurement)
        $("perf").textContent = status.model === "Ready" ? "Waiting for first question" : status.model
      $("setupNote").textContent =
        "Solo uses this PC for speech, recipes and vision. No pairing or Wi-Fi is required after setup."
    }
    if (status.ip !== paired || !$("paired").textContent) pairing(status.ip)
    voiceReady = status.voice === "Ready"
    $("mic").disabled = !voiceReady
    if (!handsFree) $("voice").textContent = voiceReady ? "Ready · English" : status.voice
    if (status.voice.startsWith("Loading") || status.model?.startsWith("Starting"))
      setTimeout(init, 2000)
  } catch (e) {
    $("voice").textContent = "Restart Kitchen.cmd and reload this page."
  }
}
function large(active) {
  document.body.classList.toggle("large", active)
  $("large").setAttribute("aria-pressed", active)
}
large(settings.getItem("mise-large") === "true")
$("large").onclick = () => {
  const active = !document.body.classList.contains("large")
  settings.setItem("mise-large", String(active))
  large(active)
}
function checks() {
  const online = modelOnline
  const entries = [
    [
      "modelCheck",
      online,
      online
        ? $("connect").textContent
        : solo
          ? "Local AI is starting or unavailable. Check the console."
          : "Connect Desktop to answer AI questions.",
    ],
    [
      "voiceCheck",
      voiceReady,
      voiceReady ? "English voice models loaded." : "Speech is loading or unavailable.",
    ],
    [
      "camCheck",
      !!view,
      view ? "Preview active. Check framing." : "Camera off. Connect your Osmo by USB.",
    ],
    [
      "micCheck",
      handsFree,
      handsFree
        ? "Microphone active. Check the level meter."
        : "Microphone off. Click Start listening for voice commands.",
    ],
  ]
  for (const [id, ok, label] of entries) {
    $(id).textContent = label
    $(id).classList.toggle("ok", ok)
  }
}
$("help").onclick = () => {
  checks()
  $("sessionStats").textContent = timingReport()
  $("guide").showModal()
}
setInterval(() => {
  if ($("guide").open) checks()
}, 1000)
$("goDevices").onclick = () => {
  $("guide").close()
  $("settings").click()
}
$("goPair").onclick = () => {
  $("guide").close()
  $("connect").click()
}
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("report").textContent + "\n" + timingReport())
    $("copy").textContent = "Copied"
  } catch {
    $("copy").textContent = "Select text below"
  }
}
function chart() {
  const c = document.createElement("canvas")
  c.width = Number($("detail").value)
  c.height = Math.round((c.width * 9) / 16)
  const g = c.getContext("2d")
  g.fillStyle = "white"
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = "blue"
  const side = c.height / 2
  g.fillRect((c.width - side) / 2, side / 2, side, side)
  return c.toDataURL("image/jpeg", 0.85)
}
$("bench").onclick = async () => {
  awake()
  cancelTurn()
  setWatch(false)
  micOff()
  const check = new AbortController()
  const abort = () => check.abort()
  $("guide").addEventListener("close", abort)
  $("bench").disabled = true
  $("copy").disabled = true
  $("copy").textContent = "Copy results"
  const notes = [
    "Mise 0.3 · " + (solo ? "Solo" : "Kitchen"),
    "Snapshots · " + $("frameMode").value + " / " + $("detail").value + " px",
  ]
  const status = (msg) => ($("report").textContent = [...notes, msg].join("\n"))
  try {
    if (voiceReady) {
      status("Checking local speech…")
      try {
        const t = performance.now()
        const voice = await api("speak", { text: "Set a timer for five minutes." }, 30000)
        const synth = elapsed(t)
        if (sound && !check.signal.aborted) {
          const audio = ctx.createBufferSource()
          audio.buffer = await ctx.decodeAudioData(await voice.arrayBuffer())
          audio.connect(ctx.destination)
          audio.start()
        }
        const start = performance.now()
        const stt = await api("listen", voice, 30000)
        const ok = /\b(five|5) minutes?\b/i.test(stt.text)
        notes.push(
          "Voice " +
            synth +
            " · transcription " +
            elapsed(start) +
            (ok ? " · matched duration" : " · check recognition"),
        )
      } catch {
        notes.push("Speech failed. Check the console.")
      }
    } else notes.push("Speech unavailable. Wait for Ready.")
    check.signal.throwIfAborted()
    if (!paired) {
      notes.push("No model connected. Try again when online.")
      return
    }
    status("Checking connection…")
    const lan = await api("test", {}, 25000)
    notes.push(
      (solo ? "Loopback" : "LAN") +
        " median " +
        lan.median +
        " ms · peak " +
        lan.max +
        " ms · upload " +
        lan.mbps +
        " Mbps",
    )
    for (const mode of ["Text", "Vision"]) {
      const photo = mode === "Vision"
      status(photo ? "Checking the model with a test image…" : "Timing a text-only question…")
      const data = {
        job: crypto.randomUUID(),
        image: photo ? chart() : null,
        context: "Synthetic test. No cooking advice.",
        question: photo
          ? "Identify the colour and shape in the centre. Answer in three words."
          : "Repeat exactly these three words: ready to cook",
      }
      const t = performance.now()
      let answer = "",
        first = ""
      const signal = check.signal
      const cancel = () => api("cancel", { job: data.job }, 4000).catch(() => {})
      signal.throwIfAborted()
      signal.addEventListener("abort", cancel, { once: true })
      try {
        for await (const part of responseEvents(data, signal)) {
          if (part.delta) {
            first ||= elapsed(t)
            answer += part.delta
          }
          if (part.done) {
            notes.push(
              mode +
                " first text " +
                first +
                " · full " +
                elapsed(t) +
                (part.tokens_s ? " · " + part.tokens_s + " tok/s" : ""),
            )
            if (photo)
              notes.push(
                /blue/i.test(answer) && /square/i.test(answer)
                  ? "Chart matched · blue square"
                  : "Chart mismatch. Expected a blue square.",
              )
          }
        }
      } finally {
        signal.removeEventListener("abort", cancel)
      }
    }
  } catch (e) {
    if (!check.signal.aborted) notes.push("Check failed. " + e.message)
  } finally {
    $("guide").removeEventListener("close", abort)
    status(
      check.signal.aborted ? "Checks stopped." : "Checks finished. Camera and mic were not sampled.",
    )
    $("bench").disabled = false
    $("copy").disabled = false
  }
}

render()
tick()
init()
refreshDevices().catch(() => {})
line(
  "Try “What’s next?” or “Set a timer for five minutes.” Use Check this for a photo, or ask a question by voice.",
)
