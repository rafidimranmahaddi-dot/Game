# Subway Sprint

A fast, colourful 3D endless runner that runs entirely in the browser.
Three lanes, trains, barriers, coins, power-ups, and an animated low-poly runner.

Supports **online real-time race mode for up to 3 players** (peer-to-peer, same track).

Built with **Three.js** loaded from a CDN. There is **no build step and not a
single image, model or audio file** — every mesh, texture and sound effect is
generated in code at runtime.

## Play

- **Move:** `←` `→` or `A` `D`
- **Jump:** `↑`, `W` or `Space`
- **Roll:** `↓` or `S`
- **Pause / resume:** `Esc` or `P` (or the ❙❙ button)
- **Mute:** `M` (or the ♪ button)
- **Touch:** swipe left / right / up / down

Collect gold coins, use the **Coin Magnet** and **Super Jump** pickups, ride
ramps onto train roofs, and beat your local high score.

## Online multiplayer (race)

1. On the start screen, enter your name.
2. Click **CREATE** to make a room code (or type a code and click **JOIN**).
3. Share the room code with up to 2 friends (max 3 players total).
4. Everyone presses **Play** — you race on the same track and see each other live.

Notes:
- Multiplayer is peer-to-peer (WebRTC via Trystero) with no game server.
- It needs an internet connection and may not connect on some strict/restricted networks.
- Solo play works exactly as before.

## Run it locally

Browsers block ES modules opened with `file://`, so use a tiny local server:

- **Windows:** double-click `serve.bat`, then open <http://localhost:8000>
- **Python:** `python -m http.server 8000`
- **Node.js:** `npx serve -l 8000`
- **VS Code:** right-click `index.html` → *Open with Live Server*

An internet connection is required for the Three.js CDN module.

## Publish with GitHub Pages

### 1. Put the files on GitHub

Create a new **public** repository on <https://github.com/new>.

**Easy way (no git required)**

1. On the new repository page click **Add file → Upload files**.
2. Drag in `index.html`, `style.css`, `game.js` and `README.md`.
3. Click **Commit changes**.

**Command line way**

```bash
git init
git add .
git commit -m "Add Subway Sprint"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

`index.html` must stay in the repository root.

### 2. Turn on GitHub Pages

1. Open the repository's **Settings** tab.
2. Choose **Pages** in the left sidebar.
3. Under **Build and deployment → Source**, pick **Deploy from a branch**.
4. Set **Branch** to `main` and the folder to `/ (root)`.
5. Click **Save**.

Wait a minute or two, then visit:

```text
https://YOUR-USERNAME.github.io/YOUR-REPO/
```

Every future push to `main` redeploys the site automatically.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell, HUD, menus, import map |
| `style.css` | Responsive arcade UI |
| `game.js` | Engine, gameplay, procedural visuals and audio |
| `serve.bat` | Optional one-click local server for Windows |

## Notes

- High score and mute preference are stored in `localStorage`.
- This is an original fan-style project, not affiliated with *Subway Surfers*.
