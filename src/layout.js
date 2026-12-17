export const AVATAR_W = 360
export const AVATAR_H = 460
export const BODY_HALF_WIDTH = 85

const EDGE = 24
const GAP = 24
const PANEL_MAX_W = 860

export const ui = { open: null }

export const isMobile = () => window.innerWidth <= 760

export function avatarScale() {
    if (isMobile()) return Math.min(0.8, (window.innerWidth * 0.75) / AVATAR_W)
    const stage = document.getElementById("stage")
    const h = stage ? stage.getBoundingClientRect().height : window.innerHeight
    return Math.max(0.6, Math.min(1, (h - 20) / AVATAR_H))
}

export function openLayout() {
    const s = avatarScale()
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (isMobile()) {
        return {
            panel: { left: 12, top: 12, width: vw - 24, height: vh - 24 },
            avatar: { x: -AVATAR_W * s - 40, y: vh - AVATAR_H * s - 12 },
        }
    }
    const bodyW = BODY_HALF_WIDTH * 2 * s
    const width = Math.min(PANEL_MAX_W, vw - EDGE * 2 - bodyW - GAP)
    const groupLeft = Math.max(EDGE, (vw - (bodyW + GAP + width)) / 2)
    return {
        panel: { left: groupLeft + bodyW + GAP, top: EDGE, width, height: vh - EDGE * 2 },
        avatar: {
            x: groupLeft + BODY_HALF_WIDTH * s - (AVATAR_W * s) / 2,
            y: Math.min(vh - AVATAR_H * s, (vh - AVATAR_H * s) / 2 + 40),
        },
    }
}
