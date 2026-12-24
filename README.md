# Solar Microgrid

Turn a small town solar, in the browser. Place panels, trackers and batteries in a 3D town, watch real sun angles and shadows decide what they earn, keep the clinic lit through a storm, and try to reach a net-zero year.

[Play at https://solarmicrogrid.vercel.app/](https://solarmicrogrid.vercel.app/)

![A sunny morning in Adjuntas: rooftop, fixed and tracking solar feeding the town and its batteries](gameplay.png)
![The same town in a hurricane blackout, with the battery keeping the clinic lit](microgrid.png)

## One simulation, two ways to read it

- **Explorer** uses plain words: homes powered, a sunny score, "who gets power first?"
- **Pro** shows the engineering: kWh/kWp, performance ratio, loss diagram, tilt and azimuth, LCOE, payback, tariffs, self-consumption, and CSV export.

Switch at any time. Only the words, units and detail change.

## What you do

Seven missions take you from a first array to a full net-zero year: catch the sun, scale up, cover the evening peak, ride through an outage, add members, reach two-thirds local power, and balance a whole year. Each one ends with a short explanation and a quiz question. There are also badges, a field guide, a sun and shade study, and a sandbox.

| Site | What makes it different |
|---|---|
| Adjuntas, Puerto Rico | Steady tropical sun, hurricanes |
| Phoenix, Arizona | Strong sun, heat losses, dust |
| Burlington, Vermont | Snow and short winter days |
| Cape Town, South Africa | The sun is in the north; rolling blackouts |

One game day stands for one month.

## Controls

| | Mouse and keyboard | Touch |
|---|---|---|
| Move | Drag, or arrow keys | Drag |
| Rotate | Right-drag, or Q and E | Twist two fingers |
| Zoom | Wheel | Pinch |
| Select | Click | Tap |

Space pauses, 1 to 3 set the speed, B, C and R open Build, Control and Report, H resets the view, Esc closes.

## How real is it?

**Modelled:** solar position; clear-sky and diffuse irradiance scaled to each site's monthly climate; Hay–Davies transposition; incidence-angle, temperature, soiling, snow, wiring and inverter losses, with clipping; ray-traced shade from buildings, trees and neighbouring rows; string versus optimizer behaviour; single-axis trackers with backtracking; a lithium battery with 90% round-trip efficiency and wear; anti-islanding; load shedding by priority; time-of-use rates, demand charges and export credit.

**Simplified:** tariffs, equipment prices and mission grants are illustrative, not quotes. Weather is generated to match monthly averages, and one sampled day stands for each month, so single months swing more than real ones. Wires have no voltage or power-flow model. Use it to learn and explain, not to design or finance a real system.

Climate data: [NASA POWER](https://power.larc.nasa.gov/) monthly averages.

## Run it

There is no build step and nothing to install.

```bash
python -m http.server 8000
```

Then open http://localhost:8000. It needs a browser with WebGL2.

## Tests

With Node installed:

```bash
node tests/run.js
```

checks sun position, yearly sunlight against the climate data, energy balance, outages, saving, and that the campaign can be won.

```bash
node tests/bot.js
```

plays the whole campaign at every site and prints how long each took.

## Licence notes

The Barlow fonts in `fonts/` are under the SIL Open Font License, included there.
