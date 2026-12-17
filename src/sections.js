const art = import.meta.glob("./art/*.{webp,png,jpg,jpeg,gif}", { eager: true, query: "?url", import: "default" })
const artList = document.getElementById("art-list")
for (const [path, url] of Object.entries(art)) {
    const img = document.createElement("img")
    img.src = url
    img.alt = path.split("/").pop().replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")
    img.loading = "lazy"
    artList.append(img)
}

const artPeek = document.getElementById("art-peek")
for (const url of Object.values(art).slice(0, 3)) {
    const img = document.createElement("img")
    img.src = url
    img.alt = ""
    artPeek?.append(img)
}

async function loadSponsors() {
    const list = document.getElementById("sponsor-list")
    try {
        const res = await fetch("https://apis.rovalra.com/v1/github/sponsors")
        if (!res.ok) throw new Error(`status ${res.status}`)
        const { sponsors = [] } = await res.json()
        for (const { avatar_url, login, name, profile_url } of sponsors) {
            const link = document.createElement("a")
            link.href = profile_url
            link.target = "_blank"
            link.rel = "noreferrer"
            link.title = name || login

            const img = document.createElement("img")
            img.src = avatar_url
            img.alt = `${name || login}'s profile picture`
            img.loading = "lazy"

            link.append(img)
            list.append(link)
        }

        const peek = document.getElementById("sponsor-peek")
        if (peek && sponsors.length) {
            peek.replaceChildren()
            peek.classList.add("peek-row", "round")
            for (const { avatar_url } of sponsors.slice(0, 5)) {
                const img = document.createElement("img")
                img.src = avatar_url
                img.alt = ""
                peek.append(img)
            }
        }
    } catch {}
}
loadSponsors()
