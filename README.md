# Solar Microgrid

A 3D town in your browser that you turn solar. Place panels and batteries, let real sun angles and shadows decide what they earn, keep the clinic lit through a storm, and try to reach a net-zero year.

It is made for two audiences at once: kids who want to see how sunshine powers a town, and solar professionals who want to see the numbers.

**[Play it at solarmicrogrid.vercel.app](https://solarmicrogrid.vercel.app/)**. Nothing to install. It works with a mouse or by touch, on phones, tablets and desktops.

![A sunny morning in Adjuntas: rooftop, fixed and tracking solar powering the town and charging its batteries](gameplay.png)

## How to play

1. Pick a town, then **Explorer** or **Pro**, and press **Start**.
2. Open **Build** and pick a glowing spot. Brighter yellow means more sunlight over the year, shade included.
3. Let the day run and watch where the power goes. Solar is amber, battery is teal and the big grid is purple.
4. Follow the missions. Each one pays for the next step.

One game day stands for one month, so a full year is twelve days. Progress saves in your browser.

![The build view in Cape Town, with field plots coloured by yearly yield](docs/build.png)

### The seven missions

| Explorer | Pro | Goal |
|---|---|---|
| Catch some sun | First array | Build 5 kW of solar |
| A big sunny day | Scale the fleet | Make 100 kWh in one day |
| Dinner by battery | Shift the evening peak | Cover half of the evening peak without the big grid |
| Keep the lights on | Ride through an outage | Keep the clinic powered through a blackout (in Cape Town, every connected building) |
| Everybody join in | Grow the membership | Connect 9 buildings, including the school |
| Mostly sunshine | Two-thirds local | Run the town on 65% local solar for a month |
| A whole year of sun | Net-zero year | Over 12 months, make as much solar as the town uses, with 10 or more buildings |

Each mission ends with a short explanation and a bonus quiz question. There are also seven badges and a field guide that fills in as you play.

### What you can do

- **Build** solar on pitched roofs, flat roofs, a car park canopy and field plots. Field arrays can be fixed or follow the sun. Better panels and shade optimizers are optional.
- **Store** energy in 50 kWh cabinets or 200 kWh containers.
- **Control** the battery plan, the backup reserve, when cars charge and water heats, and who gets power first in a blackout.
- **Look after it** by washing dust, clearing snow, fixing inverters and trimming trees.
- **Study the sun** by sliding the time and month to see shadows move.

![The same town in a hurricane blackout, with the battery keeping the clinic lit](microgrid.png)

### Four real places

| Town | What makes it different |
|---|---|
| Adjuntas, Puerto Rico | Steady tropical sun, hurricanes |
| Phoenix, Arizona | Strong sun, heat losses, dust storms |
| Burlington, Vermont | Snow and short winter days |
| Cape Town, South Africa | Panels face north; rolling blackouts |

## Explorer and Pro

Both views show the same simulation, and you can switch at any time.

- **Explorer** uses plain words, such as "powers about 2 homes" and "sunny score".
- **Pro** adds kWh/kW yield, solar access, tilt and azimuth, a loss diagram, performance ratio, self-consumption, LCOE, payback, tariff windows, and an average hourly profile for each month to copy as CSV.

## Showing it to people

Choose **Sandbox** on the first screen. Every building is connected and there is plenty of money, so you can build straight away.

- **For kids:** in Explorer, build on a few roofs, then open **Sun** and slide the time to watch the shadows.
- **For professionals:** in Pro, compare a fixed and a tracking field array, then open **Report** for losses, yield and cost.
- **For everyone:** build solar and a battery, set the plan to **Storm ready**, and press **Storm** (**Blackout** in Cape Town). It arrives the next game day.

## Controls

| | Mouse and keyboard | Touch |
|---|---|---|
| Move | Drag, or arrow keys | Drag |
| Rotate | Right-drag, or Q and E | Twist two fingers |
| Zoom | Wheel | Pinch |
| Select | Click | Tap |

Space pauses. 1, 2 and 3 set the speed. B, C and R open Build, Control and Report. H resets the view. Esc closes a panel.

## How real is it?

**Modelled**

- Sun position, and direct and diffuse sunlight matched to each town's monthly climate
- Ray-traced shade from buildings, trees and neighbouring rows, with string or optimizer behaviour
- Losses from angle, heat, dirt, snow, wiring and the inverter, including clipping
- Single-axis trackers with backtracking
- Lithium batteries with 90% round-trip efficiency and wear
- Blackouts: solar shuts down unless a battery can form an island, and the least important buildings are switched off first
- Time-of-use prices, demand charges and export credit

**Simplified**

- Prices, tariffs and mission grants are illustrative, not quotes.
- One sampled day stands for each month, so single months swing more than real ones.
- Weather is generated to match monthly averages. It is not a recording.
- There is no voltage or power-flow model of the wires.

Use it to learn and explain, not to design or finance a real system.

## For developers

Plain JavaScript, hand-written WebGL2, HTML and CSS. No framework, build step or dependencies. You need a browser with WebGL2.

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

The tests need Node. This one checks sun position, yearly sunlight against the climate data, energy balance, blackouts, saving, and that the campaign can be won:

```bash
node tests/run.js
```

This one plays the whole campaign in every town and prints how long each took:

```bash
node tests/bot.js
```

[AGENTS.md](AGENTS.md) describes the code: what each file does, and the quirks to know before changing it.

## Credits

- Climate data: [NASA POWER](https://power.larc.nasa.gov/) monthly averages
- Fonts: Barlow and Barlow Condensed, under the [SIL Open Font License](fonts/OFL-LICENSE.txt)
