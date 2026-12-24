# AGENTS.md

Browser-based solar microgrid simulation. Vanilla JS, hand-written WebGL2 and HTML/CSS. No frameworks, no build tools, no npm. [Play live](https://solarmicrogrid.vercel.app/).

## Run

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## Test

```bash
node tests/run.js          # physics, energy balance, outages, saving, content
node tests/bot.js vt 1 -v  # autoplay one site and seed, with monthly figures
```

Run both after touching `solar`, `weather`, `town`, `sim`, `missions` or `data`. For anything visual, open the page and check the console, a phone size (390×844), landscape phone (844×390) and desktop.

Browser console:

```javascript
Game.sim                       // the whole simulation state
Game.sim.money = 1e6
Game.scenario('storm')         // see scenario() in js/main.js for the names
Game.world.camera.goal         // where the camera is heading
```

Typing "mmm" gives money and full batteries.

## Architecture

Scripts load in the order in `index.html`, and it matters. Each file exports through `window.X`.

| File | Contents | DOM? |
|---|---|---|
| `js/solar.js` | `Solar`: sun position, irradiance, module and inverter output | no |
| `js/data.js` | `SITES`, tariffs, equipment, `CONCEPTS` (field guide text) | no |
| `js/weather.js` | Daily weather generated from monthly climate | no |
| `js/town.js` | Town layout, build spots, default designs, shade ray-tracing | no |
| `js/sim.js` | `Sim`: 5-minute step, dispatch, money, faults, outages, save/restore | no |
| `js/missions.js` | `MISSIONS`, `Missions`, `BADGES` | no |
| `js/gl.js`, `shaders.js`, `models.js` | WebGL2 helpers, GLSL, procedural meshes | canvas |
| `js/world.js` | `World`: scene, camera, shadows, picking | canvas |
| `js/icons.js`, `audio.js`, `charts.js` | SVG icons, synthesised sound, SVG charts | yes |
| `js/panels.js` | `Panels` and `fmt`: content of each side panel | yes |
| `js/ui.js` | `UI`: HUD, panel shell, dialogs, toasts, labels, title | yes |
| `js/main.js` | `Game`: loop, input, saving, player actions, sim events | yes |

Files marked "no" must stay free of DOM code: `tests/load.js` runs them in Node.

## Critical quirks

- **Time.** One game day is one month. A day has 288 five-minute steps, and money and energy are scaled by 30.4 at settlement. `Sim.advance(hours)` runs at most one day per call, so loop over days to skip further.
- **Axes.** World +x is east, +y up, +z south. Azimuth is clockwise from north.
- **Hemisphere.** Use `town.equatorAz`, never a hard-coded south.
- **Yield estimates are cached** by `Game.shadeKey(spot)` and redone when `sim.sceneRev` changes. Anything new that casts shade must feed into both, or estimates go stale.
- **Two voices.** User-facing text has a kid and a pro version. Add both.
- **Dialogs queue.** `Game.running` is false while one is open. Use `ui.dialog()`, not `alert`.
- **Storage may throw.** Go through `Store` in `js/main.js`, never `localStorage` directly.
- **Phone dock.** Its background is very slightly transparent on purpose: a fully opaque one makes Chromium blank part of the canvas behind it.
- **Randomness** in the sim comes from its seed, so saves and tests repeat. Do not use `Math.random()` there.

## Style

- PascalCase classes, camelCase functions, `const` by default, never `var`.
- No external dependencies. Fonts are self-hosted.
- Energy colours mean one thing everywhere: solar amber, battery teal, grid purple.
- Text is plain and short. No emoji; icons come from `js/icons.js`.
