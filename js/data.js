// Game content: sites, town, prices, field guide. No logic.

// Climate rows are NASA POWER monthly climatologies (CERES SYN1deg irradiance, MERRA-2
// meteorology) for the grid cell holding each place, read from the public nasa-power bucket.
//   ghi / dhi  kWh/m²/day    hi / lo  mean warmest / coolest hour, °C
//   rain       mm/day        wind     m/s at 2 m
// Tariffs are illustrative round numbers, not any utility's actual rate card.
const SITES = {
    pr: {
        id: 'pr', name: 'Adjuntas', region: 'Puerto Rico', lat: 18.16, lon: -66.72, tz: -4,
        tag: 'Tropical sun, hurricane season',
        kid: 'Sunny all year, but big storms can knock out the power. Can you keep the lights on?',
        pro: 'Flat seasonal yield, high diffuse fraction, long storm outages. Resilience drives the design.',
        ghi: [4.31, 5.01, 5.48, 5.93, 5.70, 5.87, 5.87, 5.77, 5.43, 4.89, 4.27, 4.08],
        dhi: [1.78, 2.05, 2.33, 2.53, 2.73, 2.88, 2.78, 2.62, 2.44, 2.14, 1.80, 1.66],
        hi: [27.7, 28.1, 28.8, 29.4, 29.4, 29.8, 30.1, 30.3, 30.0, 29.5, 28.6, 27.9],
        lo: [22.6, 22.4, 22.8, 23.7, 24.6, 25.3, 25.5, 25.8, 25.9, 25.5, 24.5, 23.4],
        rain: [1.3, 1.0, 1.3, 2.4, 2.9, 2.2, 2.6, 3.1, 3.6, 3.6, 3.7, 1.7],
        wind: [3.9, 4.0, 3.7, 3.6, 3.8, 4.0, 4.3, 3.9, 3.2, 3.2, 3.4, 4.0],
        soilPerDay: 0.0005, co2: 0.72,
        tariff: { member: 0.27, off: 0.20, peak: 0.38, exp: 0.10, demand: 10, peakFrom: 17, peakTo: 22 },
        outage: { name: 'Hurricane', months: [5, 6, 7, 8, 9, 10], hours: [16, 22], chance: 0.35 },
        biome: 'tropical'
    },
    phx: {
        id: 'phx', name: 'Phoenix', region: 'Arizona', lat: 33.45, lon: -112.07, tz: -7,
        tag: 'Fierce heat, dust storms',
        kid: 'Tons of sun! But panels get tired when they are too hot, and dust makes them dirty.',
        pro: 'Top-tier irradiance offset by cell-temperature derate, soiling and a steep summer cooling peak.',
        ghi: [3.43, 4.43, 5.89, 7.28, 8.17, 8.50, 7.49, 6.91, 6.16, 5.01, 3.78, 3.08],
        dhi: [0.98, 1.27, 1.49, 1.59, 1.59, 1.39, 1.89, 1.63, 1.24, 1.02, 0.91, 0.92],
        hi: [19.3, 20.5, 24.9, 28.9, 34.2, 40.4, 40.7, 39.6, 37.4, 31.3, 24.7, 18.5],
        lo: [5.8, 6.5, 9.4, 12.5, 17.3, 23.2, 27.1, 26.4, 23.2, 16.6, 10.9, 5.7],
        rain: [1.1, 1.1, 0.7, 0.3, 0.2, 0.1, 1.1, 1.1, 0.7, 0.5, 0.6, 1.0],
        wind: [1.9, 1.9, 1.9, 2.2, 2.2, 2.2, 2.0, 1.8, 1.9, 1.9, 1.9, 1.8],
        soilPerDay: 0.0011, co2: 0.35,
        tariff: { member: 0.21, off: 0.13, peak: 0.36, exp: 0.07, demand: 14, peakFrom: 16, peakTo: 21 },
        outage: { name: 'Monsoon storm', months: [6, 7, 8], hours: [8, 13], chance: 0.35 },
        biome: 'desert'
    },
    vt: {
        id: 'vt', name: 'Burlington', region: 'Vermont', lat: 44.48, lon: -73.21, tz: -5,
        tag: 'Snow, short winter days',
        kid: 'Long summer days and short snowy ones. Save up sunshine and watch for snow on the panels!',
        pro: 'A 5:1 summer-to-winter resource swing, snow losses, high albedo, and heat-pump winter peaks.',
        ghi: [1.46, 2.26, 3.41, 4.46, 5.22, 5.62, 5.71, 5.07, 4.05, 2.42, 1.55, 1.10],
        dhi: [0.84, 1.23, 1.60, 1.96, 2.38, 2.52, 2.55, 2.18, 1.56, 1.13, 0.79, 0.65],
        hi: [-5.7, -4.1, 1.7, 9.9, 17.5, 22.2, 25.2, 24.6, 21.0, 12.8, 4.9, -2.2],
        lo: [-11.4, -10.9, -5.5, 1.5, 8.2, 13.7, 16.7, 15.9, 11.9, 5.7, -0.4, -7.0],
        rain: [1.8, 2.0, 2.2, 2.9, 3.3, 4.3, 3.5, 3.2, 2.9, 3.6, 2.5, 2.7],
        wind: [1.1, 1.4, 1.4, 1.0, 0.8, 0.7, 0.7, 0.7, 0.7, 0.8, 0.7, 0.8],
        soilPerDay: 0.0004, co2: 0.24,
        tariff: { member: 0.24, off: 0.16, peak: 0.32, exp: 0.13, demand: 12, peakFrom: 16, peakTo: 21 },
        grant: 1.4, // a harder climate gets bigger mission rewards
        outage: { name: 'Ice storm', months: [0, 1, 2, 10, 11], hours: [10, 18], chance: 0.35 },
        biome: 'temperate'
    },
    cpt: {
        id: 'cpt', name: 'Cape Town', region: 'South Africa', lat: -33.92, lon: 18.42, tz: 2,
        tag: 'Upside-down sun, rolling blackouts',
        kid: 'Below the equator the sun is in the NORTH! And the power company sometimes switches you off.',
        pro: 'Southern Hemisphere: arrays face north, winter is July. Scheduled load-shedding rewards daily cycling.',
        ghi: [8.40, 7.54, 6.12, 4.48, 3.11, 2.63, 2.92, 3.68, 5.04, 6.60, 7.86, 8.46],
        dhi: [1.66, 1.43, 1.33, 1.10, 1.00, 0.83, 0.87, 1.17, 1.52, 1.70, 1.86, 1.81],
        hi: [21.7, 22.0, 21.0, 19.4, 18.0, 16.3, 15.7, 15.5, 16.4, 17.8, 19.0, 20.6],
        lo: [18.7, 18.9, 18.0, 16.5, 15.5, 14.2, 13.5, 13.4, 13.9, 15.0, 16.1, 17.7],
        rain: [0.4, 0.3, 0.6, 1.2, 1.6, 3.0, 2.6, 2.5, 1.3, 1.0, 1.0, 0.4],
        wind: [5.9, 5.5, 5.0, 4.6, 4.5, 4.8, 4.8, 5.0, 5.0, 5.3, 5.6, 5.6],
        soilPerDay: 0.0008, co2: 0.90,
        tariff: { member: 0.22, off: 0.14, peak: 0.35, exp: 0.07, demand: 12, peakFrom: 17, peakTo: 21 },
        outage: { name: 'Load-shedding', months: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], hours: [4, 5], chance: 0.45 },
        biome: 'fynbos'
    }
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

// Hourly load shapes, normalised to sum to 1 when the simulation loads.
const PROFILES = {
    home: [2, 1.6, 1.5, 1.5, 1.6, 2.2, 3.8, 5, 4.2, 3, 2.7, 2.8, 3, 2.8, 2.8, 3.4, 4.8, 6.8, 8.2, 8.4, 7.6, 6.2, 4.4, 3],
    clinic: [3, 3, 3, 3, 3, 3.2, 3.8, 4.6, 5.2, 5.4, 5.5, 5.5, 5.4, 5.4, 5.4, 5.2, 5, 4.6, 4.2, 3.8, 3.6, 3.4, 3.2, 3],
    school: [1.2, 1.2, 1.2, 1.2, 1.2, 1.6, 4, 7, 9, 9.2, 9.2, 9.4, 9.2, 9, 8, 6, 4, 2.6, 2, 1.6, 1.4, 1.2, 1.2, 1.2],
    market: [3.2, 3.2, 3.2, 3.2, 3.2, 3.4, 3.8, 4.4, 4.8, 4.8, 4.8, 4.8, 4.9, 4.9, 4.9, 5, 5.2, 5.4, 5.3, 5, 4.6, 4, 3.4, 3.2],
    cafe: [1, 1, 1, 1, 1.4, 4, 7, 8, 7.4, 6.6, 6, 6.6, 7, 6.4, 5.6, 5.2, 5, 5.2, 5, 4, 2.4, 1.4, 1, 1],
    office: [1.4, 1.4, 1.4, 1.4, 1.4, 1.6, 2.4, 4.4, 7, 8, 8, 8, 7.8, 8, 8, 7.8, 7, 5.6, 4.4, 3, 2, 1.6, 1.4, 1.4],
    water: [4, 4, 4, 4, 4, 4.2, 4.6, 4.8, 4.6, 4.2, 4, 4, 4, 4, 4, 4, 4.2, 4.6, 4.8, 4.6, 4.2, 4, 4, 4],
    // Flexible demand (EV charging, water heating, pumping) before and after shifting.
    flexEvening: [2, 1, 1, 1, 1, 1, 2, 3, 2, 1, 1, 1, 1, 1, 1, 2, 5, 11, 14, 14, 12, 10, 7, 4],
    flexSolar: [0, 0, 0, 0, 0, 0, 0, 1, 4, 9, 13, 16, 16, 15, 12, 8, 4, 1, 0, 0, 0, 0, 0, 0]
};

// The town. x/z are the centre in metres, w is east-west, d is north-south, h is eave height.
//   roof 'ew' ridge runs east-west, so the slopes face north and south
//   roof 'ns' ridge runs north-south, so the slopes face east and west
//   kwh   daily use before heating and cooling     flex  share of it that can move in time
//   cool / heat  extra kW per °C outside the comfort band (16 to 22 °C)
//   prio  2 always on in an outage, 1 if there is enough, 0 first to switch off
const BUILDINGS = [
    { id: 'h1', name: 'Rivera home', type: 'home', x: -17, z: -15, w: 11, d: 9, h: 3.4, roof: 'ew', kwh: 21, flex: 0.25, cool: 0.10, heat: 0.05, prio: 1, start: true, connect: 4000 },
    { id: 'h2', name: 'Okafor home', type: 'home', x: -35, z: -15, w: 9, d: 11, h: 3.4, roof: 'ns', kwh: 24, flex: 0.30, cool: 0.10, heat: 0.05, prio: 1, start: true, connect: 4000 },
    { id: 'h3', name: 'Lindqvist home', type: 'home', x: -53, z: -15, w: 11, d: 9, h: 3.4, roof: 'ew', kwh: 19, flex: 0.20, cool: 0.10, heat: 0.05, prio: 1, start: true, connect: 4000 },
    { id: 'h4', name: 'Tanaka home', type: 'home', x: -19, z: -43, w: 11, d: 9, h: 3.4, roof: 'ew', kwh: 26, flex: 0.35, cool: 0.10, heat: 0.05, prio: 1, connect: 4000 },
    { id: 'h5', name: 'Haddad home', type: 'home', x: -38, z: -43, w: 9, d: 11, h: 3.4, roof: 'ns', kwh: 22, flex: 0.25, cool: 0.10, heat: 0.05, prio: 1, connect: 4000 },
    { id: 'h6', name: 'Novak home', type: 'home', x: -57, z: -43, w: 11, d: 9, h: 3.4, roof: 'ew', kwh: 25, flex: 0.30, cool: 0.10, heat: 0.05, prio: 1, connect: 4000 },
    { id: 'clinic', name: 'Health clinic', type: 'clinic', x: 21, z: -15, w: 16, d: 12, h: 4.4, roof: 'flat', kwh: 120, flex: 0.05, cool: 0.45, heat: 0.22, prio: 2, start: true, connect: 9000 },
    { id: 'cafe', name: 'Corner café', type: 'cafe', x: 41, z: -15, w: 11, d: 9, h: 3.6, roof: 'ew', kwh: 62, flex: 0.10, cool: 0.2, heat: 0.1, prio: 0, connect: 6000 },
    { id: 'library', name: 'Library', type: 'office', x: 59, z: -16, w: 14, d: 12, h: 5, roof: 'flat', kwh: 52, flex: 0.05, cool: 0.3, heat: 0.18, prio: 1, connect: 8000 },
    { id: 'school', name: 'School', type: 'school', x: 32, z: -44, w: 32, d: 18, h: 5, roof: 'flat', kwh: 190, flex: 0.08, cool: 0.8, heat: 0.45, prio: 1, connect: 22000 },
    { id: 'market', name: 'Grocery market', type: 'market', x: 27, z: 18, w: 24, d: 16, h: 5.2, roof: 'flat', kwh: 360, flex: 0.06, cool: 0.7, heat: 0.25, prio: 1, connect: 30000 },
    { id: 'water', name: 'Water works', type: 'water', x: 54, z: 16, w: 13, d: 10, h: 4, roof: 'flat', kwh: 120, flex: 0.6, cool: 0.05, heat: 0.05, prio: 2, connect: 15000 },
    { id: 'ev', name: 'EV charging lot', type: 'ev', x: 50, z: 42, w: 26, d: 11, h: 3.2, roof: 'carport', kwh: 130, flex: 0.95, cool: 0, heat: 0, prio: 0, connect: 28000 }
];

// Trees close enough to matter for shade. Heights in metres.
const TREES = [
    { x: -21, z: -34.5, h: 10 }, { x: -13, z: -34, h: 8 }, { x: -45, z: -9, h: 9 }, { x: -26, z: -9, h: 7.5 },
    { x: -62.5, z: -12, h: 11 }, { x: -29, z: -37, h: 9 }, { x: -48, z: -36, h: 8 }, { x: -66, z: -36, h: 10 },
    { x: -9, z: -22, h: 7 }, { x: -28, z: -52, h: 11 }, { x: -48, z: -54, h: 12 }, { x: -10, z: -52, h: 10 },
    { x: 33, z: -9, h: 6.5 }, { x: 49.5, z: -10, h: 8 }, { x: 10, z: -33, h: 10 }, { x: 12, z: -44, h: 9 },
    { x: 52, z: -36, h: 11 }, { x: 54, z: -48, h: 12 }, { x: 32, z: -30.5, h: 7 }, { x: 68, z: -28, h: 10 },
    { x: 43, z: 22, h: 6 }, { x: 66, z: 26, h: 9 }, { x: 69, z: 12, h: 10 }, { x: 9.5, z: 24, h: 7 },
    { x: -74, z: 20, h: 12 }, { x: -75, z: 34, h: 11 }, { x: -73, z: 48, h: 13 }, { x: -60, z: 70, h: 11 },
    { x: -44, z: 71, h: 12 }, { x: -22, z: 70, h: 10 }, { x: -8, z: 62, h: 9 }, { x: 69, z: 46, h: 10 },
    { x: 40, z: 56, h: 9 }, { x: 58, z: 58, h: 11 }
];

// Open field for ground-mount solar, 10 m cells; and the battery yard.
const FIELD = { cell: 10, xs: [-65, -55, -45, -35, -25, -15], zs: [16, 26, 36, 46, 56] };
const HUB = { x: 14, z: 44 };
const PADS = [
    { id: 'p1', x: 22, z: 41 }, { id: 'p2', x: 22, z: 48 }, { id: 'p3', x: 29, z: 41 },
    { id: 'p4', x: 29, z: 48 }, { id: 'p5', x: 14, z: 53 }, { id: 'p6', x: 22, z: 55 }
];

// Installed costs before incentives, in round numbers near recent US benchmarks.
const COSTS = {
    perWatt: { roof: 2.6, flat: 1.9, carport: 3.2, fixed: 1.8, tracker: 2.15 },
    premium: 0.22, optimizers: 0.12, inverterPerWac: 0.25,
    washPerKw: 9, repair: 900, trim: 1200, salvage: 0.35,
    pvOM: 17, batteryOM: 7 // $/kW-yr and $/kWh-yr
};

const BATTERIES = {
    cabinet: { name: 'Battery cabinet', kwh: 50, kw: 25, cost: 34000 },
    container: { name: 'Battery container', kwh: 200, kw: 100, cost: 112000 }
};

// Field guide. kid = the idea, pro = the numbers behind it in this simulation.
const CONCEPTS = {
    power: { title: 'Power and energy', icon: 'bolt',
        kid: 'Power (kW) is how fast electricity flows, like water from a tap. Energy (kWh) is how much you collected, like water in a bucket.',
        pro: 'kW is instantaneous, kWh is its integral. An array is rated in kW DC at 1,000 W/m² and a 25 °C cell, conditions it rarely sees in the field.' },
    facing: { title: 'Which way to face', icon: 'compass',
        kid: 'Panels like to look straight at the sun. North of the equator, that means facing south. South of the equator, face north!',
        pro: 'Equator-facing maximises annual energy. East and west lose roughly 10 to 20%, but west moves output toward the evening peak, which can be worth more under time-of-use rates.' },
    tilt: { title: 'Tilt', icon: 'tilt',
        kid: 'Leaning the panels back at the right angle catches more sun. Near the equator lie flatter. Far from it, stand up steeper.',
        pro: 'Annual optimum sits a little below latitude, because diffuse light favours flatter planes. The curve is shallow: 10° off costs only a percent or two. Steeper tilts help winter output and shed snow.' },
    shade: { title: 'Shade', icon: 'tree',
        kid: 'Even a small shadow hurts a lot. Panels are wired in a line, so one shaded panel slows down its friends.',
        pro: 'Shade is ray-traced from trees, buildings and neighbouring rows. String-wired arrays here lose about twice the shaded share of direct light; optimizers bring that back to one-to-one. Diffuse light still gets through.' },
    heat: { title: 'Heat', icon: 'thermo',
        kid: 'Surprise! Panels love light but not heat. On a boiling day they make less than on a cool, bright one.',
        pro: 'Cell temperature follows the Faiman model from irradiance, air temperature and wind. Power falls 0.34% per °C above 25 for PERC and 0.29% for TOPCon. Flush roof mounts run hotter than open racks.' },
    dirt: { title: 'Dust and rain', icon: 'drop',
        kid: 'Dusty panels are like dirty windows. Rain washes them for free. If it stays dry, you can send a cleaning crew.',
        pro: 'Soiling builds at a site-specific daily rate until rain resets it. Washing pays only when recovered energy beats the truck roll, so timing it after a dust storm matters.' },
    snow: { title: 'Snow', icon: 'snow',
        kid: 'Snow covers panels like a blanket. Steeper panels let it slide off sooner. Snowy ground also bounces extra light up!',
        pro: 'Coverage clears with tilt, sun and temperature, so 10° flat-roof racks lose the most. Fresh snow lifts ground albedo from 0.2 to about 0.6, a real gain on steep tilts.' },
    clipping: { title: 'Inverter clipping', icon: 'wave',
        kid: 'The inverter turns panel power into house power. If the panels make more than it can handle, the extra gets cut off the top.',
        pro: 'DC/AC ratios above 1 trade a little midday clipping for a cheaper inverter and fatter shoulders. Hot, low-tilt arrays tolerate 1.3 or more; cold bright climates clip sooner.' },
    tracker: { title: 'Sun trackers', icon: 'track',
        kid: 'These panels turn their faces to follow the sun from morning to evening, like sunflowers.',
        pro: 'Horizontal single-axis, ±60°, with backtracking at a ground coverage ratio of 0.48. Gain is largest where beam light dominates and smallest under cloudy skies.' },
    battery: { title: 'Batteries', icon: 'battery',
        kid: 'Batteries save sunshine for later. Fill them at lunchtime, use them at dinnertime.',
        pro: 'Lithium iron phosphate at 0.5C with 90% round-trip efficiency. Capacity fades with throughput (about 6,000 full cycles to 80%) plus roughly 1% a year from age alone.' },
    peak: { title: 'The evening peak', icon: 'clock',
        kid: 'Everyone comes home, cooks and turns on lights just as the sun goes down. Power costs the most right then.',
        pro: 'This is the duck curve: midday net load sinks while the evening ramp steepens. Time-of-use rates price that ramp, which is what makes shifting energy with storage pay.' },
    demand: { title: 'Demand charges', icon: 'gauge',
        kid: 'The power company also charges for your single busiest moment. Keep the peak small and the bill shrinks.',
        pro: 'Billed on the highest import of the month, in $/kW. Solar alone rarely cuts it, because one cloudy evening resets the peak. Storage does it far more reliably.' },
    island: { title: 'Islanding', icon: 'island',
        kid: 'When the big grid goes down, a microgrid can unplug and run by itself. But it needs a battery to lead the band. Solar alone has to switch off!',
        pro: 'Ordinary grid-following inverters must trip on loss of mains (IEEE 1547) to protect line crews. A grid-forming battery inverter sets voltage and frequency so solar can reconnect behind an open utility breaker.' },
    critical: { title: 'Important things first', icon: 'heart',
        kid: 'In a blackout there may not be enough for everyone. The clinic and the water pumps come first.',
        pro: 'Lower-priority loads are shed as charge falls: priority 0 at 50% and priority 1 at 20%. Sizing storage to the critical load, not the whole load, is what makes resilience affordable.' },
    flex: { title: 'Moving demand', icon: 'shift',
        kid: 'Some jobs can wait. Charge cars and heat water when the sun is out, and you need less battery.',
        pro: 'Load shifting is the cheapest storage there is. Moving EV charging, water heating and pumping into solar hours raises self-consumption with no cycling losses.' },
    export: { title: 'Selling extra sun', icon: 'swap',
        kid: 'Made too much? The big grid buys it, but pays less than it charges you. Using it yourself is better.',
        pro: 'Exports earn an avoided-cost credit well below retail. The gap between import and export price sets the value of self-consumption, and so of storage.' },
    vpp: { title: 'Helping the big grid', icon: 'hands',
        kid: 'On very busy evenings the power company pays towns with batteries to share. Teamwork!',
        pro: 'A virtual power plant event: aggregated storage discharges on call and earns well above the energy price. It competes with your own backup reserve.' },
    seasons: { title: 'Seasons', icon: 'sun',
        kid: 'The sun climbs high and stays long in summer. In winter it stays low and leaves early.',
        pro: 'Each game day is the monthly average day at this latitude. Day length and air mass both swing with declination, so the seasonal ratio of solar supply to demand decides how much annual balance is really worth.' },
    money: { title: 'Does it pay?', icon: 'coin',
        kid: 'Solar costs a lot on day one, then the sunshine is free for about 25 years.',
        pro: 'The report shows simple payback, and levelised cost at a 6% real discount rate over 25 years with 0.5% a year degradation. Costs are before incentives.' }
};

Object.assign(window, { SITES, MONTHS, PROFILES, BUILDINGS, TREES, FIELD, HUB, PADS, COSTS, BATTERIES, CONCEPTS });
