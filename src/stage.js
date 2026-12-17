import { AVATAR_H, AVATAR_W, avatarScale, openLayout, ui } from "./layout.js"

const stage = document.getElementById("stage")
const slot = document.getElementById("avatar-slot")
const panel = document.getElementById("panel")
const panelBody = panel.querySelector(".panel-body")
const closeBtn = panel.querySelector(".panel-close")
const panelTitle = panel.querySelector(".panel-title")
const sectionStore = document.getElementById("sections")
const cards = [...document.querySelectorAll(".card3d")]

const OPEN_MS = 650
const CLOSE_MS = 480
const PANEL_DELAY_MS = 90
const EASE_OUT = "cubic-bezier(.22, 1, .36, 1)"
const EASE_IN_OUT = "cubic-bezier(.65, 0, .35, 1)"

let current = null
let busy = false

function sizeSlot() {
    const s = avatarScale()
    slot.style.width = `${AVATAR_W * s}px`
    slot.style.height = `${AVATAR_H * s}px`
}

function placePanel() {
    const { panel: r } = openLayout()
    Object.assign(panel.style, {
        left: `${r.left}px`,
        width: `${r.width}px`,
        height: "auto",
        maxHeight: `${r.height}px`,
    })
    const height = panel.offsetHeight
    const top = r.top + (r.height - height) / 2
    panel.style.top = `${top}px`
    return { left: r.left, top, width: r.width, height }
}

function cardFrame(card) {
    const r = card.getBoundingClientRect()
    const ry = parseFloat(getComputedStyle(card).getPropertyValue("--ry")) || 0
    return {
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        transform: `perspective(1600px) rotateY(${ry * 0.6}deg)`,
    }
}
const panelFrame = (to) => ({
    left: `${to.left}px`,
    top: `${to.top}px`,
    width: `${to.width}px`,
    height: `${to.height}px`,
    transform: "perspective(1600px) rotateY(0deg)",
})

function staggerCards() {
    stage.classList.add("staggered")
    clearTimeout(staggerCards.timer)
    staggerCards.timer = setTimeout(() => stage.classList.remove("staggered"), 900)
}

function open(card, { instant = false } = {}) {
    if (current || busy) return
    const id = card.dataset.section
    const section = document.getElementById(id)
    if (!section) return
    busy = true
    current = card

    section.hidden = false
    panelBody.replaceChildren(section)
    panelTitle.textContent = section.querySelector("h2")?.textContent || ""

    const from = cardFrame(card)
    panel.hidden = false
    const to = placePanel()
    panelBody.scrollTop = 0

    ui.open = id
    card.classList.add("lifted")
    staggerCards()
    stage.classList.add("has-open")
    document.body.classList.add("panel-open")
    history.replaceState(null, "", `#${id}`)

    const delay = instant ? 0 : PANEL_DELAY_MS
    panel.classList.add("shown")
    const anim = panel.animate([from, panelFrame(to)], {
        duration: instant ? 0 : OPEN_MS,
        delay,
        easing: EASE_OUT,
        fill: "backwards",
    })
    anim.finished.then(() => {
        busy = false
        recenter()
        closeBtn.focus({ preventScroll: true })
    })
}

function close() {
    if (!current || busy) return
    busy = true
    const card = current
    const r = panel.getBoundingClientRect()

    panel.classList.remove("shown")
    panel.querySelectorAll("video").forEach((v) => v.pause())
    staggerCards()
    stage.classList.remove("has-open")
    document.body.classList.remove("panel-open")
    setTimeout(() => { ui.open = null }, 100)
    history.replaceState(null, "", location.pathname + location.search)

    const anim = panel.animate([panelFrame(r), cardFrame(card)], {
        duration: CLOSE_MS,
        easing: EASE_IN_OUT,
        fill: "forwards",
    })
    anim.finished.then(() => {
        const section = panelBody.firstElementChild
        if (section) {
            section.hidden = true
            sectionStore.append(section)
        }
        panel.hidden = true
        anim.cancel()
        card.classList.remove("lifted")
        card.focus({ preventScroll: true })
        current = null
        busy = false
    })
}

for (const card of cards) {
    card.addEventListener("click", () => open(card))
}

closeBtn.addEventListener("click", close)
window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close()
})
stage.addEventListener("click", (e) => {
    if (current && !document.body.classList.contains("over-avatar") && !e.target.closest(".card3d")) close()
})

function recenter() {
    if (!current || busy || panel.hidden) return
    const { panel: r } = openLayout()
    panel.style.top = `${r.top + (r.height - panel.offsetHeight) / 2}px`
}
new ResizeObserver(recenter).observe(panel)

window.addEventListener("resize", () => {
    sizeSlot()
    if (current) placePanel()
})
sizeSlot()

const fromHash = cards.find((c) => `#${c.dataset.section}` === location.hash)
if (fromHash) setTimeout(() => open(fromHash, { instant: true }), 300)
