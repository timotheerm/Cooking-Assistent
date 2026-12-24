"use strict"
// Compact facts for the fixed 3–4 person menu. Match dish names before using current focus.
const recipes = [
  {
    match: /\b(gratin|potatoes|potato|dauphinois)\b/,
    facts:
      "1.2 kg potatoes, 350 ml cream, 300 ml milk, garlic, butter, nutmeg. Slice 2–3 mm. Bake at 170°C conventional for 70–90 minutes. Check after 60 minutes and rest 10 minutes.",
  },
  {
    match: /\b(red wine|wine reduction|reduction)\b/,
    facts:
      "2 shallots, thyme, 250 ml red wine, 300 ml unsalted beef or veal stock. Reduce wine by two thirds before the stock. Finish off heat with 20 g cold butter.",
  },
  {
    match: /\bleeks?\b/,
    facts:
      "3 leeks, 35 g butter, pinch of salt and a splash of water. Cover and soften for 15–20 minutes. Finish uncovered.",
  },
  {
    match: /\bcarrots?\b/,
    facts:
      "600 g carrots, 25 g butter, 1 teaspoon honey, salt and water halfway up. Simmer covered until nearly tender. Glaze uncovered at service.",
  },
  {
    match: /\b(beurre blanc|butter sauce|lemon sauce|white wine)\b/,
    facts:
      "1 shallot, 60 ml dry white wine, 1 tablespoon white wine vinegar, 150 g cold butter and lemon juice to taste. Reduce to 1 tablespoon then whisk in butter over very low heat.",
  },
  {
    match: /\b(scallops?|saint jacques)\b/,
    facts:
      "12 large scallops, rapeseed oil, butter, chives, lemon zest and sourdough. Sear in batches. Cook until flesh is pearly or white and opaque.",
  },
  {
    match: /\b(duck|magret)\b/,
    facts:
      "4 duck breasts, salt and pepper. Score the fat. Render skin down from a cold pan. Use a probe to verify 74°C in the thickest part of each breast. Rest 5–10 minutes.",
  },
  {
    match: /\bmushrooms?\b/,
    facts:
      "400 g mushrooms, butter, minced garlic and thyme. Brown in batches and add garlic at the end. Finish vegetables and sauce as the duck rests.",
  },
]
function identify(text) {
  return recipes.findIndex((d) => d.match.test(text.toLowerCase()))
}
function recipeContext(text) {
  const n = identify(text)
  const i = n < 0 ? state.index : n
  const completed = menu.flatMap(([name, , steps], j) =>
    state.steps[j] && j !== state.index ? [name + " " + state.steps[j] + "/" + steps.length] : [],
  )
  return [
    "Dinner for 3–4. " + menu[i][0] + ": " + recipes[i].facts,
    "Current task: " + dish()[0] + ". " + instruction(),
    ...completed,
    ...state.timers.slice(0, 8).map((t) => t.name + " " + clock(t) + " remaining (min:sec)"),
  ].join(" · ")
}
// Do not delegate physical measurements or food safety decisions to a photograph.
function physicalCheck(s) {
  const subject = identify(s)
  const focus = subject < 0 ? state.index : subject
  const sliced = /\b(slices?|potatoes|potato|gratin|cut|chopped|sliced)\b/.test(s)
  if (
    (sliced || focus === 0) &&
    /\b(thin enough|thick enough|too (thin|thick)|how (thin|thick) (is|are)|how many (mm|millim[e]+t(er|re)s)|right thickness)\b/.test(
      s,
    ) &&
    !/sauce|cream|liquid|soup|reduction/.test(s)
  ) {
    return (
      (focus === 0 ? "Aim for even potato slices, 2–3 mm thick. " : "") +
      "I can't measure thickness from a photo. Check the edge of a slice against a ruler."
    )
  }
  if (
    /\b(safe to eat|safe to serve|cooked through|undercooked|raw inside|done yet|is it done|are they done|fully cooked|can i eat|cooked enough)\b/.test(
      s,
    ) ||
    (focus === 6 && /\b(internal temp|temperature|done|safe|ready|pink|cooked|eat it|rare)\b/.test(s))
  ) {
    if (focus === 6)
      return "Check the thickest part of each duck breast with a food thermometer. Verify 74 degrees Celsius. Colour and a camera image cannot establish safety."
    if (focus === 5 && subject === 5)
      return "Check the scallops directly. The flesh should be pearly or white and opaque. I can't verify safety from a photo."
    return "I can't verify doneness or food safety from a picture. Check the food directly and use a food thermometer for meat."
  }
  return null
}
function offlineGuide(s) {
  const named = identify(s)
  const i = named < 0 ? state.index : named
  if (
    /^(?:switch to|open|show me|go to|work on|start) (?:the )?/.test(s) &&
    named >= 0 &&
    !/how|what|when/.test(s)
  ) {
    state.index = named
    render()
    return dish()[0] + ". " + instruction()
  }
  if (
    /\b(see|visible|camera|look|picture|photo|in frame|on screen|in the pan|in my pan|in the bowl)\b/.test(
      s,
    )
  )
    return null
  if (
    /^(?:read |list )?(?:the )?ingredients|^what (?:do i|will i|ingredients do i) need|^how (?:many|much)\b/.test(
      s,
    )
  ) {
    if (
      /how (?:much|many)/.test(s) &&
      named < 0 &&
      !/\b(cream|milk|butter|wine|garlic|stock|thyme|honey|shallots?|vinegar|lemon|people|portions)\b/.test(
        s,
      )
    )
      return null
    if (/how (?:much|many) (?:time|long|minutes|seconds|hours)|should i add|calories|cost/.test(s))
      return null
    if (named < 0 && /\bbutter\b/.test(s) && ![1, 2, 3, 4].includes(i)) return null
    if (/how (?:much|many)/.test(s)) {
      const term = s.match(
        /how (?:much|many) (?:cold |dry |heavy |large )?(cream|milk|butter|stock|honey|shallots?|vinegar|carrots?|leeks?|potatoes|scallops?|mushrooms?|duck|red wine|white wine)\b/,
      )
      if (term) {
        const keyword = term[1].replace(/s$/, "")
        const matching = recipes[i].facts
          .split(". ")[0]
          .split(", ")
          .find((x) => x.includes(keyword))
        if (matching && /\d/.test(matching)) return menu[i][0] + ". Use " + matching + "."
      }
    }
    return menu[i][0] + ". " + recipes[i].facts
  }
  if (i === 0 && /drying out|too dry|dry gratin|browning too (fast|quickly)|top (is )?burning/.test(s))
    return "Cover the gratin loosely with foil if the top is browning early. If the edges are dry and the centre is still firm, add a small splash of warm milk around the edge."
  if (i === 0 && /how (thin|thick) (do|should|to)|what thickness/.test(s))
    return "Aim for even slices, two to three millimetres thick. Keep the starch on them."
  if (i === 0 && /oven temperature|what temperature|how (hot|high).*oven/.test(s))
    return "Bake the gratin at 170 degrees Celsius in a conventional oven. Check the centre after 60 minutes."
  if (i === 0 && /how long.*(bake|gratin|potatoes|oven)/.test(s))
    return menu[0][2][2] + " " + menu[0][2][3]
  if (/^(what('s| is) (the )?(current dish|current step)|where am i|what am i cooking)$/.test(s))
    return dish()[0] + ". " + instruction()
  if (/^(list|show|read) (the )?(menu|dishes)$/.test(s)) return menu.map((d) => d[0]).join(", ") + "."
  return null
}
function remainingWords(t) {
  const s = remaining(t),
    m = Math.floor(s / 60)
  return (
    t.name +
    (s
      ? " has " +
        [
          m ? m + (m === 1 ? " minute" : " minutes") : "",
          s % 60 ? (s % 60) + (s % 60 === 1 ? " second" : " seconds") : "",
        ]
          .filter(Boolean)
          .join(" ") +
        " left"
      : " is finished")
  )
}
function timerCommand(s) {
  const normal = s.replace(/^(?:please |could you |can you )/, "").replace(/ please$/, "")
  if (
    /^(timers|how much time is left|check timers|time left|list timers|how long is left)$/.test(normal)
  )
    return state.timers.map(remainingWords).join(". ") || "No timers running."
  const query = normal
    .replace(/^(?:how (?:much time|long)(?: is)? left|time left) on /, "check ")
    .replace(/^(check|cancel|dismiss|stop|remove) (?:the |my )?timer for (?:the )?(.+)$/, "$1 $2 timer")
  const action = query.match(/^(cancel|remove|dismiss|stop|check) (?:the |my )?(?:(.+) )?timer$/)
  const extend = normal.match(/^add (.+) to (?:the |my )?(?:(.+) )?timer$/)
  if (action || extend) {
    const target = (action || extend)[2]?.toLowerCase()
    const exact = state.timers.filter((t) => !target || t.name.toLowerCase() === target)
    const matches = exact.length
      ? exact
      : state.timers.filter((t) => target && t.name.toLowerCase().split(" ").includes(target))
    if (matches.length === 0) return "No matching timer."
    if (matches.length > 1) return "Several timers match. Use the timer panel to choose one."
    const t = matches[0]
    if (extend) return extendTimer(t, durationSeconds(extend[1]))
    if (action[1] === "check") return remainingWords(t)
    if (action[1] === "dismiss" && remaining(t)) return "That timer is still running."
    removeTimer(t)
    return t.name + " timer cleared."
  }
  if (!/\btimers?\b/.test(s)) return null
  if (
    !/^(?:set |start |at a timer |(?:a )?timer )/.test(normal) ||
    /\b(?:don.t|not|never|cancel|stop)\b/.test(normal)
  )
    return "No timer changed. Say set a timer for five minutes."
  let work = normal.replace(/^(?:set|start|at) /, "").replace(/^(?:a |an |the )/, "")
  let label = ""
  const prefix = work.match(/^(?:(.{1,40}?) )?timer (?:for )?(.+)$/)
  if (prefix && !/\b(seconds?|minutes?|hours?)\b/.test(prefix[1] || "")) {
    label = prefix[1] || ""
    work = prefix[2]
  } else {
    work = work.replace(/ timer(?= |$)/, "")
  }
  const labeled = work.match(/^(.+?) (?:called|for|named) (.{1,40})$/)
  if (labeled && !label) {
    work = labeled[1]
    label = labeled[2]
  }
  if (/\b(seconds?|minutes?|hours?|timer)\b/.test(label))
    return "I heard more than one duration. Set one timer at a time."
  const seconds = durationSeconds(work)
  if (seconds === null) return "I didn't change any timers. Try saying set a timer for five minutes."
  return startTimer(seconds, label)
}

function durationSeconds(work) {
  const words =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
      " ",
    )
  const tens = new Map([
    ["thirty", 30],
    ["forty", 40],
    ["fifty", 50],
    ["sixty", 60],
    ["a", 1],
    ["an", 1],
  ])
  work = work
    .replace(/\b[a-z]+\b/g, (w) => (words.includes(w) ? words.indexOf(w) : (tens.get(w) ?? w)))
    .replace(/\b(20|30|40|50)[ -]([1-9])\b/g, (_, a, b) => Number(a) + Number(b))
    .replace(/(\d)-(minute|second|hour)/g, "$1 $2")
  const parts = work.match(
    /^(?:(\d+) hours?)?(?:\s*(?:and )?(\d+) minutes?)?(?:\s*(?:and )?(\d+) seconds?)?$/,
  )
  if (!parts || !work) return null
  const [, h = 0, m = 0, sec = 0] = parts
  return Number(h) * 3600 + Number(m) * 60 + Number(sec)
}

function extendTimer(t, seconds) {
  if (!Number.isInteger(seconds) || seconds < 1 || remaining(t) + seconds > 43200)
    return "No timer changed. Add a positive duration and keep the total under twelve hours."
  supersedeClip()
  const now = Date.now()
  t.end = Math.max(now, t.end) + seconds * 1000
  t.rang = false
  save()
  tick()
  return remainingWords(t) + "."
}

function removeTimer(t) {
  supersedeClip()
  const row = $(t.id)
  const focused = row?.contains(document.activeElement)
  state.timers = state.timers.filter((x) => x !== t)
  row?.remove()
  save()
  tick()
  if (focused) {
    // Repeated Enter must not change another timer.
    $("add").focus()
    $("announce").textContent = t.name + " timer cleared."
  }
}

// A suggested timer is an explicit check-in, never a claim that food is done.
const reminders = {
  "0-2": [60, "Check gratin", "Start the wine reduction while the gratin bakes."],
  "0-3": [10, "Rest gratin", "Cut the gratin only after it has rested."],
  "2-1": [15, "Check leeks", "While the leeks soften, slice the carrots and quarter the mushrooms."],
  "6-3": [5, "Rest duck", "Finish the mushrooms, carrots and red wine sauce while the duck rests."],
}
function suggested() {
  return reminders[state.index + "-" + state.steps[state.index]]
}
function suggestTimer() {
  const item = suggested()
  if (!item) return "There is no suggested timer for this step."
  const current = state.timers.find((t) => t.name === item[1])
  if (current) return remainingWords(current)
  return startTimer(60 * item[0], item[1]) + " " + item[2]
}
function whileWaiting() {
  for (const t of state.timers) {
    const r = Object.values(reminders).find((x) => x[1] === t.name)
    if (r && remaining(t)) return remainingWords(t) + ". " + r[2]
  }
  return instruction()
}
