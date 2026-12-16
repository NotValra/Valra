import { defineConfig, loadEnv } from "vite"
import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import sharp from "sharp"

const CACHE_DIR = path.resolve("avatar-cache")
const MANIFEST = path.join(CACHE_DIR, "manifest.json")
const ALLOWED_HOSTS = [/(^|\.)roblox\.com$/, /(^|\.)rbxcdn\.com$/]

function dracoDecoder() {
    return {
        name: "draco-decoder",
        configResolved() {
            const src = path.resolve("node_modules/roavatar-renderer/dist/thirdparty/draco/javascript/draco_decoder.js")
            fs.mkdirSync("public", { recursive: true })
            const code = fs.readFileSync(src, "utf8").replace(/console\.(log|warn)\.bind\(console\)/g, "(()=>{})")
            fs.writeFileSync(path.resolve("public/draco_decoder.js"), code)
        },
    }
}

function robloxProxy(cookie) {
    return {
        name: "roblox-proxy",
        apply: "serve",
        configureServer(server) {
            fs.mkdirSync(CACHE_DIR, { recursive: true })

            server.middlewares.use("/__rbx-save", (req, res) => {
                const chunks = []
                req.on("data", (c) => chunks.push(c))
                req.on("end", () => {
                    try {
                        const keys = JSON.parse(Buffer.concat(chunks).toString()).filter((k) => /^[a-z0-9]+$/.test(k))
                        const used = new Set(keys.filter((k) => fs.existsSync(path.join(CACHE_DIR, k + ".bin"))))
                        if (used.size < 20) throw new Error(`only ${used.size} saved files in use, not pruning`)

                        let removed = 0
                        for (const file of fs.readdirSync(CACHE_DIR)) {
                            if (file.endsWith(".bin") && !used.has(file.slice(0, -4))) {
                                fs.unlinkSync(path.join(CACHE_DIR, file))
                                removed++
                            }
                        }
                        fs.writeFileSync(MANIFEST, JSON.stringify([...used].sort(), null, 1))
                        res.end("ok")
                    } catch (err) {
                        res.statusCode = 400
                        res.end(String(err.message))
                    }
                })
            })

            server.middlewares.use("/__rbx/", async (req, res) => {
                try {
                    const reqUrl = new URL(req.url, "http://localhost")
                    const key = reqUrl.pathname.replace(/^\//, "")
                    const target = new URL(reqUrl.searchParams.get("u") || "")

                    if (!/^[a-z0-9]+$/.test(key) || !ALLOWED_HOSTS.some((re) => re.test(target.hostname))) {
                        res.statusCode = 400
                        return res.end("bad request")
                    }

                    const cached = path.join(CACHE_DIR, key + ".bin")
                    if (target.hostname !== "avatar.roblox.com" && fs.existsSync(cached)) {
                        return res.end(fs.readFileSync(cached))
                    }

                    const body = await new Promise((resolve) => {
                        const chunks = []
                        req.on("data", (c) => chunks.push(c))
                        req.on("end", () => resolve(chunks.length ? Buffer.concat(chunks) : undefined))
                    })

                    const headers = {}
                    for (const [h, v] of Object.entries(req.headers)) {
                        if (["content-type", "x-csrf-token", "accept"].includes(h) || h.startsWith("roblox-")) {
                            headers[h] = v
                        }
                    }
                    if (cookie && target.hostname.endsWith("roblox.com")) {
                        headers.cookie = `.ROBLOSECURITY=${cookie}`
                    }

                    const upstream = await fetch(target, {
                        method: req.method,
                        headers,
                        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
                    })
                    const data = Buffer.from(await upstream.arrayBuffer())

                    if (upstream.ok) {
                        fs.writeFileSync(path.join(CACHE_DIR, key + ".bin"), data)
                    }

                    res.statusCode = upstream.status
                    for (const h of ["content-type", "x-csrf-token"]) {
                        const v = upstream.headers.get(h)
                        if (v) res.setHeader(h, v)
                    }
                    res.end(data)
                } catch (err) {
                    res.statusCode = 502
                    res.end(String(err))
                }
            })
        },
    }
}

async function shrinkImage(data) {
    const isPng = data[0] === 0x89 && data[1] === 0x50
    const isJpeg = data[0] === 0xff && data[1] === 0xd8
    if (!isPng && !isJpeg) return data
    const webp = await sharp(data)
        .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 90, alphaQuality: 100 })
        .toBuffer()
    return webp.length < data.length ? webp : data
}

function avatarPack() {
    let base = "/"
    return {
        name: "avatar-pack",
        apply: "build",
        configResolved(config) {
            base = config.base
        },
        async generateBundle() {
            if (!fs.existsSync(MANIFEST)) {
                this.error("avatar-cache/manifest.json is missing: load the site once with `npm run dev` first")
            }
            const index = {}
            const parts = []
            let offset = 0
            for (const key of JSON.parse(fs.readFileSync(MANIFEST, "utf8"))) {
                const file = path.join(CACHE_DIR, key + ".bin")
                if (!fs.existsSync(file)) {
                    this.error(`avatar-cache: ${key}.bin is listed but missing`)
                }
                const data = await shrinkImage(fs.readFileSync(file))
                index[key] = [offset, data.length]
                parts.push(data)
                offset += data.length
            }
            this.emitFile({ type: "asset", fileName: "avatar-pack.bin", source: zlib.gzipSync(Buffer.concat(parts), { level: 9 }) })
            this.emitFile({ type: "asset", fileName: "avatar-pack.json", source: JSON.stringify(index) })
        },
        transformIndexHtml() {
            return ["avatar-pack.json", "avatar-pack.bin"].map((file) => ({
                tag: "link",
                attrs: { rel: "preload", href: base + file, as: "fetch", crossorigin: "anonymous" },
                injectTo: "head-prepend",
            }))
        },
    }
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "")
    return {
        plugins: [dracoDecoder(), robloxProxy(env.ROBLOSECURITY), avatarPack()],
        build: {
            rolldownOptions: {
                output: {
                    minify: { compress: { dropConsole: true } },
                },
            },
        },
    }
})
