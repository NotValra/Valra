const art = import.meta.glob("./art/*.{webp,png,jpg,jpeg,gif}", { eager: true, query: "?url", import: "default" })
const artList = document.getElementById("art-list")
for (const [path, url] of Object.entries(art)) {
    const img = document.createElement("img")
    img.src = url
    img.alt = path.split("/").pop().replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")
    img.loading = "lazy"
    artList.append(img)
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
    } catch {}
}
loadSponsors()
