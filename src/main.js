import { API, AnimatorWrapper, Authentication, CFrame, FLAGS, OutfitModel, OutfitRenderer, RBXRenderer } from "roavatar-renderer"

const USER_ID = 447170745

function keyHeaders(headers) {
    const out = []
    new Headers(headers).forEach((value, name) => {
        if (name !== "content-type") out.push(`${name}:${value}`)
    })
    return out.sort().join(",")
}

function requestKey(url, init) {
    const body = typeof init?.body === "string" ? init.body : ""
    const str = `${init?.method || "GET"} ${url} ${body} ${keyHeaders(init?.headers)}`
    let h = 0x811c9dc5
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16)
}

const usedKeys = new Set()

if (import.meta.env.DEV) {
    FLAGS.FETCH_FUNC = (input, init) => {
        const url = input.toString()
        const key = requestKey(url, init)
        usedKeys.add(key)
        return fetch(`/__rbx/${key}?u=${encodeURIComponent(url)}`, {
            method: init?.method,
            headers: init?.headers,
            body: init?.body,
        })
    }
    FLAGS.IMAGE_FUNC = async (url) => {
        const key = requestKey(url)
        usedKeys.add(key)
        return `/__rbx/${key}?u=${encodeURIComponent(url)}`
    }
} else {
    const pack = (async () => {
        const base = import.meta.env.BASE_URL
        const [index, res] = await Promise.all([
            fetch(base + "avatar-pack.json").then((r) => r.json()),
            fetch(base + "avatar-pack.bin"),
        ])
        const data = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
        return { index, data }
    })()
    const fromPack = async (key) => {
        const { index, data } = await pack
        const entry = index[key]
        return entry ? data.slice(entry[0], entry[0] + entry[1]) : null
    }

    FLAGS.FETCH_FUNC = async (input, init) => {
        const data = await fromPack(requestKey(input.toString(), init))
        return data ? new Response(data) : new Response("not cached", { status: 404 })
    }
    FLAGS.IMAGE_FUNC = async (url) => {
        const data = await fromPack(requestKey(url))
        return data ? URL.createObjectURL(new Blob([data])) : url
    }
}
FLAGS.ONLINE_ASSETS = true
FLAGS.USE_WORKERS = true

const look = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, weight: 1 }
const body = { yaw: 0 }
const state = { mode: "idle", climbTime: 0, runSpeed: 1 }

const PX_PER_CLIMB_CYCLE = 260
const RUN_PX_PER_SEC = 1800
const RUN_ANIM_SPEED = 1.6
const BODY_HALF_WIDTH = 85
const GRAVITY = 2400
const TERMINAL_VELOCITY = 1000
const FALL_LAG = 0.9
const FALL_MAX_LAG = 380
const JUMP_VELOCITY = 950
const JUMP_GRAVITY = 2800

const renderAnimation = AnimatorWrapper.prototype.renderAnimation
AnimatorWrapper.prototype.renderAnimation = function (addTime = 1 / 60, ...rest) {
    const track = this.data.currentAnimationTrack
    const anim = this.data.currentAnimation
    if (track?.length) {
        let t = null
        if (state.mode === "climb" && anim === "climb") {
            t = state.climbTime * track.length - addTime
        } else if (state.mode === "run" && anim === "run") {
            t = track.timePosition + addTime * (state.runSpeed - 1)
        }
        if (t !== null) track.timePosition = ((t % track.length) + track.length) % track.length
    }

    const result = renderAnimation.call(this, addTime, ...rest)
    const rig = this.instance.parent?.parent
    if (rig) {
        const w = look.weight
        turnJoint(rig.FindFirstChild("Head")?.FindFirstChild("Neck"), look.yaw * 0.75 * w, look.pitch * 0.8 * w)
        turnJoint(rig.FindFirstChild("UpperTorso")?.FindFirstChild("Waist"), look.yaw * 0.25 * w, look.pitch * 0.2 * w)
        turnJoint(rig.FindFirstChild("LowerTorso")?.FindFirstChild("Root"), look.yaw * 0.12 * w + body.yaw, 0)
    }
    return result
}

function turnJoint(joint, yaw, pitch) {
    if (!joint || !joint.HasProperty("Transform")) return
    const transform = joint.Prop("Transform")
    joint.setProperty("Transform", transform.multiply(CFrame.fromEulerAngles(pitch, yaw, 0, "YXZ")), true)
}

const AVATAR_W = 360
const AVATAR_H = 460

async function main() {
    const container = document.getElementById("avatar")

    const ok = await RBXRenderer.fullSetup(true, true, true)
    if (!ok) return

    const renderScene = RBXRenderer.firstScene
    RBXRenderer.setBackgroundTransparent(true)
    RBXRenderer.setRendererSize(AVATAR_W, AVATAR_H)
    renderScene.wellLitDirectionalLightIntensity *= 2.5
    container.appendChild(RBXRenderer.getRendererElement())

    for (const mesh of [renderScene.plane, renderScene.shadowPlane]) {
        if (mesh) mesh.visible = false
    }
    if (renderScene.controls) renderScene.controls.enabled = false

    const outfitModel = await API.Avatar.GetUserAvatarModel(USER_ID)
    if (!(outfitModel instanceof OutfitModel)) throw new Error("Failed to get avatar")
    outfitModel.background = undefined

    const outfitRenderer = new OutfitRenderer(new Authentication(), outfitModel)
    outfitRenderer.doCameraUpdateOnLoad = false
    outfitRenderer.startAnimating()
    outfitRenderer.setMainAnimation("idle")
    if (import.meta.env.DEV) window.__av = { outfitModel, outfitRenderer, RBXRenderer, look, body, state }
    const markReady = () => outfitRenderer.hasFiredFullyRendered ? performance.mark("avatar-ready") : setTimeout(markReady, 50)
    markReady()

    if (import.meta.env.DEV) {
        const report = () => outfitRenderer.hasFiredFullyRendered
            ? setTimeout(() => fetch("/__rbx-save", { method: "POST", body: JSON.stringify([...usedKeys]) }), 2000)
            : setTimeout(report, 250)
        report()
    }

    frameCamera(outfitRenderer)
    followCursor(container)
    dockOnScroll(container, outfitRenderer)
}

function frameCamera(outfitRenderer) {
    const root = outfitRenderer.currentRig?.FindFirstChild("HumanoidRootPart")
    if (!root) return setTimeout(() => frameCamera(outfitRenderer), 100)

    const pos = root.Prop("Position")
    const { camera, controls } = RBXRenderer.firstScene
    camera.position.set(pos.X, pos.Y + 0.4, pos.Z - 5.4)
    camera.lookAt(pos.X, pos.Y + 0.1, pos.Z)
    controls?.target.set(pos.X, pos.Y + 0.1, pos.Z)
}

function followCursor(container) {
    window.addEventListener("mousemove", (e) => {
        const rect = container.getBoundingClientRect()
        const dx = e.clientX - (rect.left + rect.width / 2)
        const dy = e.clientY - (rect.top + rect.height * 0.25)
        look.targetYaw = -Math.atan2(dx, 500)
        look.targetPitch = Math.atan2(dy, 600) * 0.6
    })
}

function dockOnScroll(container, outfitRenderer) {
    const slot = document.getElementById("avatar-slot")
    const content = document.querySelector("main")
    const pos = { x: 0, y: 0, vy: 0, ready: false }

    let lastScrollY = window.scrollY
    let lastScrollTime = 0
    let scrollingDown = true
    let lift = 0
    const jump = { active: false, y: 0, vy: 0 }

    const isOnHer = (x, y) => {
        if (container.classList.contains("tucked-away")) return false
        const r = container.getBoundingClientRect()
        const cx = r.left + AVATAR_W / 2
        return Math.abs(x - cx) < BODY_HALF_WIDTH && y > r.top + 90 && y < r.top + AVATAR_H - 20
    }
    window.addEventListener("mousemove", (e) => {
        document.body.classList.toggle("over-avatar", isOnHer(e.clientX, e.clientY))
    })
    window.addEventListener("click", (e) => {
        if (!isOnHer(e.clientX, e.clientY) || jump.active || state.mode === "run") return
        jump.active = true
        jump.vy = -JUMP_VELOCITY
    })

    window.addEventListener("scroll", () => {
        const dy = window.scrollY - lastScrollY
        if (dy !== 0) scrollingDown = dy > 0
        if (dy > 0 && window.scrollY > 40) lift += dy * FALL_LAG
        lastScrollY = window.scrollY
        lastScrollTime = performance.now()
        state.climbTime -= dy / PX_PER_CLIMB_CYCLE
    }, { passive: true })

    const target = () => {
        const docked = window.scrollY > 40
        if (!docked) {
            const r = slot.getBoundingClientRect()
            return { x: r.left, y: r.top, docked }
        }
        const gutter = content.getBoundingClientRect().left
        return {
            x: Math.max(4 - (AVATAR_W / 2 - BODY_HALF_WIDTH), gutter - 16 - AVATAR_W / 2 - BODY_HALF_WIDTH),
            y: (window.innerHeight - AVATAR_H) / 2,
            docked,
        }
    }

    let lastFrame = performance.now()
    const tick = (now = performance.now()) => {
        const dt = Math.min((now - lastFrame) / 1000, 0.1)
        lastFrame = now
        const t = target()

        if (!pos.ready) {
            pos.x = t.x
            pos.y = t.y
            pos.ready = true
        }

        const dx = t.x - pos.x
        const running = Math.abs(dx) > 1
        if (running) {
            pos.x += Math.sign(dx) * Math.min(Math.abs(dx), RUN_PX_PER_SEC * dt)
        } else {
            pos.x = t.x
        }
        const slotTop = slot.getBoundingClientRect().top
        const overText = pos.x + AVATAR_W / 2 + BODY_HALF_WIDTH > content.getBoundingClientRect().left + 24
        if (t.docked && !running && lift > 0) {
            pos.y = Math.max(pos.y - lift, Math.min(pos.y, t.y - FALL_MAX_LAG))
        }
        lift = 0

        let dropping = false
        if (!t.docked && !running) pos.y = t.y
        else if (running && overText) pos.y = slotTop
        else if (t.docked && pos.y < t.y - 2) {
            dropping = true
            pos.y = Math.max(pos.y, -AVATAR_H)
            pos.vy = Math.min(pos.vy + GRAVITY * dt, TERMINAL_VELOCITY)
            pos.y = Math.min(t.y, pos.y + pos.vy * dt)
        } else pos.y += (t.y - pos.y) * Math.min(1, dt * 6)
        if (!dropping) pos.vy = 0

        if (jump.active) {
            jump.vy += JUMP_GRAVITY * dt
            jump.y += jump.vy * dt
            if (jump.y >= 0) {
                jump.active = false
                jump.y = 0
            }
        }

        container.style.transform = `translate(${pos.x}px, ${pos.y + jump.y}px)`
        container.classList.toggle("tucked-away", t.docked && window.innerWidth <= 640)

        const scrolling = now - lastScrollTime < 150
        const falling = t.docked && (dropping || (scrolling && scrollingDown))

        const mode = running ? "run"
            : jump.active ? (jump.vy < 0 ? "jump" : "fall")
            : falling ? "fall"
            : t.docked && scrolling ? "climb"
            : "idle"
        if (mode !== state.mode) {
            state.mode = mode
            outfitRenderer.setMainAnimation(mode)
        }
        state.runSpeed = RUN_ANIM_SPEED

        const yawTarget = mode === "run" ? (dx < 0 ? 1 : -1) * Math.PI / 2 : mode === "climb" ? Math.PI : 0
        const diff = ((yawTarget - body.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        body.yaw += diff * Math.min(1, dt * 10)

        look.weight += ((mode === "idle" ? 1 : 0) - look.weight) * Math.min(1, dt * 8)
        look.yaw += (look.targetYaw - look.yaw) * 0.12
        look.pitch += (look.targetPitch - look.pitch) * 0.12

        requestAnimationFrame(tick)
    }
    tick()
}

main().catch(() => {})
