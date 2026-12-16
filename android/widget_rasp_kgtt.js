// Расписание КГТТ (Яндекс.Диск, файлы studentam_ГГГГ-ММ-ДД.xlsx) на виджете Android (Scriptable for Android)
// Версия для Android-порта Scriptable: https://github.com/champion3k/scriptable-android
// Источник: папка «Расписание занятий» https://disk.360.yandex.ru/d/g3_4Rr1v5k-WDQ
// Группа по умолчанию — 2ИСИП-24-9, меняется в настройках виджета (Parameter)

// ===== НАСТРОЙКИ =====
const PUBLIC_URL = "https://disk.360.yandex.ru/d/g3_4Rr1v5k-WDQ"
const GROUP = (args.widgetParameter || "").trim() || "2ИСИП-24-9"
const REFRESH_MIN = 15
// расписание звонков 2026-2027: [начало, конец]
const PAIR_TIMES = {
  1: ["08:30", "10:00"],
  2: ["10:20", "11:50"],
  3: ["12:10", "13:40"],
  4: ["14:00", "15:30"],
  5: ["15:40", "17:10"],
  6: ["17:15", "18:45"],
}

const now = new Date()
const p2 = n => String(n).padStart(2, "0")
const TODAY = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`
const toMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m }
const mins = now.getHours() * 60 + now.getMinutes()

const fm = FileManager.local()
const libPath = fm.joinPath(fm.documentsDirectory(), "xlsx.full.min.js")
const cachePath = fm.joinPath(fm.documentsDirectory(), "sched_cache.json")

// цвета: в Android-порте Color.dynamic возвращает тёмный вариант, а виджет Scriptable
// по умолчанию рисуется на тёмном фоне (#1C1C1E) — палитра всегда тёмная
const C = {
  text: Color.dynamic(Color.black(), Color.white()),
  sub: Color.dynamic(new Color("6b6b70"), new Color("a0a0a8")),
  panel: Color.dynamic(new Color("f2f2f7"), new Color("1e1e24")),
  pill: Color.dynamic(new Color("e5e5ea"), new Color("2c2c34")),
  pillText: Color.dynamic(new Color("55555a"), new Color("b8b8c0")),
  accent: Color.dynamic(new Color("b36a00"), new Color("ffd60a")),
  dotOn: Color.dynamic(Color.black(), Color.white()),
  dotOff: Color.dynamic(new Color("c9c9cf"), new Color("48484e")),
}

// SheetJS: в scriptable-android код выполняется в strict mode (WebView, new Function),
// поэтому прямой eval не создаёт глобальный XLSX. new Function выполняет библиотеку
// в отдельной нестрогой функции и возвращает готовый объект XLSX (или exports/module.exports).
function evalLib() {
  const src = fm.readString(libPath)
  let x = null
  try {
    const load = new Function(
      src + "\n;return (typeof XLSX !== 'undefined' && XLSX && typeof XLSX.read === 'function') ? XLSX" +
      " : (typeof module !== 'undefined' && module && module.exports && typeof module.exports.read === 'function') ? module.exports" +
      " : (typeof exports !== 'undefined' && exports && typeof exports.read === 'function') ? exports : null;"
    )
    x = load()
  } catch (e) {
    x = null
  }
  if (!x) return false
  globalThis.XLSX = x
  return true
}
async function ensureLib() {
  if (fm.fileExists(libPath) && evalLib()) return
  const lib = await new Request("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js").loadString()
  fm.writeString(libPath, lib)
  if (!evalLib()) throw new Error("SheetJS не загрузился")
}
await ensureLib()

// Бинарное скачивание: в scriptable-android у Request нет load(),
// поэтому файл забирается через сетевой мост WebView (Bridge.httpBase64) в base64
function httpBase64(url) {
  const bridge = globalThis.Bridge
  if (!bridge || typeof bridge.httpBase64 !== "function") throw new Error("Bridge.httpBase64 недоступен")
  const res = JSON.parse(bridge.httpBase64(JSON.stringify({ url: String(url), method: "GET", headers: {}, body: null })))
  if (!res.ok) throw new Error(res.error || ("HTTP " + res.status))
  return res.base64 || ""
}

// аудитория/место: числа, «121а», «сам.изуч», «max»
// (в файлах встречается и «cам.изуч» с латинской c — учитываем оба варианта)
const isRoom = v => {
  if (typeof v === "number") return true
  const s = String(v).trim()
  return s === "сам.изуч" || s === "cам.изуч" || s === "max" || /^\d{1,3}[а-яё]?$/i.test(s)
}

// эмодзи предметов
const SUBJECT_EMOJI = [
  [/(информатик|программ|баз данн|приложен|цифров|компьютер|модул)/i, "💻"],
  [/(сет|сервер|инфраструктур)/i, "🖥"],
  [/(математик|матем)/i, "📐"],
  [/физик/i, "⚛️"],
  [/хими/i, "🧪"],
  [/русск/i, "✍️"],
  [/(иностранный|английск|немецк|французск)/i, "🇬🇧"],
  [/(физическ|физкульт)/i, "⚽️"],
  [/истор/i, "🏛"],
  [/литератур/i, "📖"],
  [/(экономик)/i, "💰"],
  [/(геолог|горн|маркшейдерск)/i, "⛏️"],
  [/(электро|энерго)/i, "⚡️"],
  [/(инженерн|черчен|чертеж|графика)/i, "📐"],
  [/психолог/i, "🧠"],
  [/прав/i, "⚖️"],
  [/(бухгалтер|налог)/i, "🧾"],
  [/(документ|секретарск|архив)/i, "📄"],
  [/(охрана труда|безопасност|бжд)/i, "🦺"],
  [/(менеджмент|обществознан)/i, "💼"],
  [/(труд|слесар|механик|ремонт|монтаж|наладк|обслуживани)/i, "🔧"],
]
const emojiFor = name => {
  for (const [re, e] of SUBJECT_EMOJI) if (re.test(name)) return e
  return "📚"
}
const short = (s, max) => s.length > max ? s.slice(0, max - 1) + "…" : s

// прямая ссылка на файл; null если файла нет
async function downloadMeta(fileName) {
  const base = "https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=" +
    encodeURIComponent(PUBLIC_URL)
  const date = fileName.replace(/^studentam_/, "").replace(/\.xlsx$/i, "")
  try {
    const meta = await new Request(base + "&path=" + encodeURIComponent("/" + fileName)).loadJSON()
    return meta.href ? meta : null
  } catch (e) {
    // точного имени нет — ищем в папке файл за ту же дату (например "... (1).xlsx")
    const list = await new Request("https://cloud-api.yandex.net/v1/disk/public/resources?public_key=" +
      encodeURIComponent(PUBLIC_URL) + "&limit=200").loadJSON()
    const items = (list._embedded && list._embedded.items) || []
    const hit = items.find(it => it.name && it.name.startsWith(`studentam_${date}`) && it.name.endsWith(".xlsx"))
    if (!hit) return null
    return await new Request(base + "&path=" + encodeURIComponent(hit.path)).loadJSON()
  }
}

function parseGroup(rows, group) {
  // шапка блока: строка без номера пары, где в колонках 1/7/13/19 значения с цифрами (имена групп)
  const isHeader = r => r && (r[0] == null || r[0] === "") &&
    [1, 7, 13, 19].some(c => r[c] != null && /\d/.test(String(r[c])))
  const headers = []
  rows.forEach((r, i) => { if (isHeader(r)) headers.push(i) })

  let start = -1, base = -1
  for (const h of headers) {
    const r = rows[h]
    for (const c of [1, 7, 13, 19]) {
      if (String(r[c] || "").trim() === group) { start = h; base = c; break }
    }
    if (start !== -1) break
  }
  if (start === -1) return []

  const end = headers.find(h => h > start) || rows.length
  const out = []
  for (let i = start + 1; i < end; i++) {
    const r = rows[i] || []
    const n = parseInt(String(r[0]).trim(), 10)
    if (!(n >= 1 && n <= 6)) continue
    const tr = rows[i + 1] || []
    for (let c = base; c < Math.min(base + 6, r.length); c++) {
      const disc = r[c]
      if (disc == null || isRoom(disc)) continue
      // аудитория: ближайшее значение-«место» правее дисциплины
      let room = ""
      for (let k = c + 1; k < Math.min(base + 6, r.length); k++) {
        if (r[k] != null) { if (isRoom(r[k])) room = String(r[k]).trim().replace(/^c(?=ам\.изуч)/i, "с"); break }
      }
      // преподаватель: точный столбец, иначе ближайший правее
      let teacher = tr[c] != null ? String(tr[c]).trim() : ""
      if (!teacher) {
        for (let k = c + 1; k < Math.min(base + 6, tr.length); k++) {
          if (tr[k] != null) { teacher = String(tr[k]).trim(); break }
        }
      }
      out.push({ pair: n, disc: String(disc).trim(), room, teacher })
    }
  }
  return out
}

async function loadScheduleFor(dateStr, noFallback) {
  const key = dateStr + "|" + GROUP
  const cache = fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : {}
  const c = cache[key]
  if (c && Date.now() - c.ts < REFRESH_MIN * 60 * 1000) return c.lessons

  const meta = await downloadMeta(dateStr === TODAY ? `studentam_${TODAY}.xlsx` : `studentam_${dateStr}.xlsx`)
  if (!meta) return []

  // xlsx приходит из сетевого моста уже в base64 — отдаём в SheetJS как есть
  const wb = XLSX.read(httpBase64(meta.href), { type: "base64" })
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: false })
  const lessons = parseGroup(rows, GROUP)
  cache[key] = { ts: Date.now(), lessons }
  // чистим кэш старше 5 дней
  const cutoff = Date.now() - 5 * 24 * 60 * 60 * 1000
  for (const k of Object.keys(cache)) if (cache[k].ts < cutoff) delete cache[k]
  fm.writeString(cachePath, JSON.stringify(cache))
  return lessons
}

// ===== виджет =====
const w = new ListWidget()
// поля под размеры Android-виджета (2×2 ≈ 155×155dp, 4×2 ≈ 250–330×120–155dp)
w.setPadding(12, 16, 10, 16)
let target = null, dayOffset = 0, upNext = [], label = "", labelDate = "", isToday = true
try {
  const todayLessons = (await loadScheduleFor(TODAY, false)).sort((a, b) => a.pair - b.pair)
  const idx = todayLessons.findIndex(l => {
    const t = PAIR_TIMES[l.pair]
    return t && toMin(t[1]) > mins
  })

  if (idx !== -1) {
    target = todayLessons[idx]
    upNext = todayLessons.slice(idx + 1)
  } else {
    for (let off = 1; off <= 7 && !target; off++) {
      const d = new Date(now)
      d.setDate(d.getDate() + off)
      const ds = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
      const ls = (await loadScheduleFor(ds, true)).sort((a, b) => a.pair - b.pair)
      if (ls.length) { target = ls[0]; dayOffset = off; upNext = ls.slice(1); labelDate = `${p2(d.getDate())}.${p2(d.getMonth() + 1)}` }
    }
  }

  if (!target) {
    const t = w.addText("Пар не найдено на ближайшие дни")
    t.font = Font.systemFont(12)
    t.textColor = C.sub
  } else {
    const t = PAIR_TIMES[target.pair] || ["?", "?"]
    const active = dayOffset === 0 && mins >= toMin(t[0]) && mins < toMin(t[1])
    isToday = dayOffset === 0
    label = dayOffset === 0 ? (active ? "Сейчас идёт" : "Сегодня") : (dayOffset === 1 ? "Завтра" : labelDate)

    if (config.widgetFamily === "small") {
      const cap = w.addText("СЛЕДУЮЩИЙ УРОК")
      cap.font = Font.boldSystemFont(9)
      cap.textColor = C.sub
      const name = w.addText(emojiFor(target.disc) + " " + short(target.disc, 24))
      name.font = Font.boldSystemFont(12)
      name.textColor = C.text
      name.lineLimit = 2
      w.addSpacer()
      const time = w.addText(`${t[0]} – ${t[1]}`)
      time.font = Font.boldSystemFont(16)
      time.textColor = C.text
      const when = w.addText(label)
      when.font = Font.boldSystemFont(9)
      when.textColor = C.accent
    } else {
      const main = w.addStack()
      main.layoutHorizontally()

      const left = main.addStack()
      left.layoutVertically()
      main.addSpacer(10)

      const right = main.addStack()
      right.layoutVertically()
      // рендерер Android делит ширину гибких стеков поровну, поэтому правой колонке
      // задаём фиксированную ширину — левая занимает всё оставшееся место
      right.size = new Size(92, 0)

      const cap = left.addText("СЛЕДУЮЩИЙ УРОК")
      cap.font = Font.boldSystemFont(8)
      cap.textColor = C.sub
      left.addSpacer(2)

      const subjRow = left.addStack()
      subjRow.layoutHorizontally()
      subjRow.spacing = 4
      const emo = subjRow.addText(emojiFor(target.disc))
      emo.font = Font.systemFont(17)
      const name = subjRow.addText(short(target.disc, 26))
      name.font = Font.boldSystemFont(13)
      name.textColor = C.text
      name.lineLimit = 2
      left.addSpacer(2)

      const pillText = target.room && target.room !== "сам.изуч" && target.room !== "max" ? "каб. " + target.room : target.room
      const pillT = left.addText(pillText || "каб. не указан")
      pillT.font = Font.systemFont(9)
      pillT.textColor = C.sub
      left.addSpacer()

      const time = left.addText(`${t[0]} – ${t[1]}`)
      time.font = Font.boldSystemFont(16)
      time.textColor = C.text
      const when = left.addText(label)
      when.font = Font.boldSystemFont(10)
      when.textColor = C.accent
      left.addSpacer(2)

      const dots = left.addStack()
      dots.layoutHorizontally()
      dots.spacing = 4
      for (let i = 1; i <= 6; i++) {
        const d = dots.addText("●")
        d.font = Font.systemFont(7)
        d.textColor = isToday && i <= target.pair ? C.dotOn : C.dotOff
      }

      const rp = right.addText("ДАЛЬШЕ")
      rp.font = Font.boldSystemFont(7)
      rp.textColor = C.sub
      right.addSpacer(2)
      if (!upNext.length) {
        const no = right.addText("Больше пар нет")
        no.font = Font.systemFont(8)
        no.textColor = C.sub
      }
      for (const l of upNext.slice(0, 3)) {
        const lt = PAIR_TIMES[l.pair] || ["?", "?"]
        const r1 = right.addStack()
        r1.layoutHorizontally()
        r1.spacing = 2
        const e1 = r1.addText(emojiFor(l.disc))
        e1.font = Font.systemFont(10)
        const n1 = r1.addText(short(l.disc, 14))
        n1.font = Font.boldSystemFont(9)
        n1.textColor = C.text
        n1.lineLimit = 1
        const s1 = right.addText(`${lt[0]} · ${l.room && l.room !== "сам.изуч" && l.room !== "max" ? "каб. " + l.room : l.room || "каб. не указан"}`)
        s1.font = Font.systemFont(8)
        s1.textColor = C.sub
        right.addSpacer(2)
      }
    }
  }

  // обновляемся к началу/концу ближайшей пары, но не реже 1 раза в минуту
  let refreshMs = REFRESH_MIN * 60 * 1000
  if (target && isToday) {
    const tt = PAIR_TIMES[target.pair]
    if (tt) {
      const s = toMin(tt[0]), e = toMin(tt[1])
      if (mins < s) refreshMs = Math.min(refreshMs, (s - mins) * 60000)
      else if (mins < e) refreshMs = Math.min(refreshMs, (e - mins) * 60000)
    }
  }
  w.refreshAfterDate = new Date(Date.now() + Math.max(refreshMs, 60000))
} catch (e) {
  const t = w.addText("Ошибка: " + e.message)
  t.font = Font.systemFont(11)
  t.textColor = Color.orange()
  w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000)
}
Script.setWidget(w)
if (config.runsInApp) w.presentMedium()
Script.complete()
