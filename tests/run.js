// Checks the physics, the energy balance, outages, saving and content. No dependencies.
// Usage: node tests/run.js
const assert = require('assert');
require('./load.js');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const near = (a, b, tolerance, what) => assert(Math.abs(a - b) <= tolerance, `${what}: got ${a}, wanted ${b} ± ${tolerance}`);
const calm = sim => { for (let d = sim.day; d < sim.day + 40; d++) sim.plans[d] = { kind: 'normal', outage: null, vpp: null, days: 0 }; return sim; };
const field = (sim, ids, extra) => ids.forEach(id => assert(sim.buildArray(id, Object.assign(sim.town.defaultDesign(sim.town.byId[id]), extra)).ok));
const estimate = (sim, id, extra) => sim.yields.estimate(sim.town, sim.shade, sim.town.byId[id], Object.assign(sim.town.defaultDesign(sim.town.byId[id]), extra), (s, x) => sim.groundRows(s, x), 1);

test('the sun is where an almanac says it is', () => {
    // Noon altitude is 90 − |latitude − declination|.
    [[172, 23.44], [355, -23.44], [80, 0]].forEach(([doy, dec]) => Object.values(SITES).forEach(site => {
        let top = -90;
        for (let h = 9; h < 15; h += 0.02) top = Math.max(top, Solar.sunPosition(site, doy, h).alt);
        near(top, 90 - Math.abs(site.lat - dec), 0.8, `${site.name} day ${doy} noon altitude`);
    }));
    const morning = Solar.sunPosition(SITES.vt, 80, 8), evening = Solar.sunPosition(SITES.vt, 80, 17);
    assert(morning.az < 180 && evening.az > 180, 'sun rises in the east and sets in the west');
});

test('a simulated year matches measured sunlight within 6%', () => {
    Object.values(SITES).forEach(site => {
        const s = calm(new Sim({ siteId: site.id, seed: 5 }));
        let kwh = 0;
        for (let i = 0; i < 12 * STEPS_PER_DAY; i++) { s.tick(); kwh += s.now.ghi * DT / 1000; }
        const measured = site.ghi.reduce((a, b) => a + b, 0);
        near(kwh / measured, 1, 0.06, `${site.name} yearly GHI ratio`);
    });
});

test('panels prefer the equator side, a sensible tilt, and trackers', () => {
    Object.values(SITES).forEach(site => {
        const s = new Sim({ siteId: site.id, sandbox: true, seed: 1 }), eq = s.town.equatorAz;
        const best = estimate(s, 'g32'), away = estimate(s, 'g32', { az: (eq + 180) % 360 }), track = estimate(s, 'g32', { mount: 'tracker' });
        assert(best.specific >= away.specific, `${site.name}: equator-facing wins`);
        assert(track.specific > best.specific, `${site.name}: tracker beats fixed`);
        assert(estimate(s, 'g32', { tilt: 60 }).specific < best.specific, `${site.name}: 60° is too steep`);
        assert(best.specific > 1000 && best.specific < 2100, `${site.name}: ${best.specific} kWh/kW is plausible`);
    });
});

test('trees and optimizers change the yield the right way', () => {
    const s = new Sim({ siteId: 'vt', sandbox: true, seed: 1 });
    const shaded = s.town.spots.filter(x => x.kind === 'roof').map(x => [x.id, estimate(s, x.id)]).sort((a, b) => a[1].access - b[1].access)[0];
    assert(shaded[1].access < 0.9, 'some roof is shaded');
    assert(estimate(s, shaded[0], { optimizers: true }).kwh > shaded[1].kwh, 'optimizers help under shade');
    s.trees.forEach((t, i) => s.trimTree(i));
    assert(estimate(s, shaded[0]).kwh > shaded[1].kwh, 'trimming helps');
});

test('energy is conserved in every step, with and without the grid', () => {
    const s = new Sim({ siteId: 'pr', sandbox: true, seed: 8 });
    field(s, ['g00', 'g10', 'g20', 'g30', 'g01', 'g11', 'school.flat', 'market.flat']);
    s.buildBattery('p1', 'container');
    s.stormDays.push(2); delete s.plans[2];
    let dark = 0;
    for (let i = 0; i < 5 * STEPS_PER_DAY; i++) {
        s.strategy = ['self', 'peak', 'backup'][Math.floor(i / 200) % 3];
        const before = s.stored, day = s.day, health = s.batteries[0].health;
        s.tick();
        const f = s.now;
        near(f.solarToLoad + f.batteryToLoad + f.gridToLoad, f.load, 1e-6, 'load is met by its sources');
        near(f.solarToLoad + f.solarToBattery + f.solarToGrid, f.solar, 1e-6, 'solar goes somewhere');
        near(s.now.soc * s.batteryCapacity, s.stored, day === s.day ? 1e-6 : 5, 'state of charge');
        if (day === s.day && s.batteries[0].health === health) {
            const into = f.solarToBattery + f.gridToBattery, out = f.batteryToLoad + f.batteryToGrid, k = Math.sqrt(0.9);
            near(s.stored - before, (into * k - out / k) * DT, 1e-6, 'battery books balance');
        }
        assert(s.stored >= 0 && s.stored <= s.batteryCapacity + 1e-9, 'battery within limits');
        if (!f.gridUp) { dark++; near(f.gridToLoad + f.gridToBattery + f.solarToGrid + f.batteryToGrid, 0, 1e-9, 'no grid flow in an outage'); }
    }
    assert(dark > 50, 'the outage happened');
});

test('solar without a battery shuts down in a blackout; with one it carries on', () => {
    const run = battery => {
        const s = new Sim({ siteId: 'phx', sandbox: true, seed: 3 });
        field(s, ['g00', 'g10', 'g20', 'g30', 'g40', 'g50', 'market.flat']);
        if (battery) { s.buildBattery('p1', 'container'); s.addCharge(200); }
        s.plans[0] = { kind: 'normal', outage: { start: 11, end: 13, name: 'Test' }, vpp: null, days: 1 };
        s.advance(12);
        return s.now;
    };
    assert.strictEqual(run(false).load, 0, 'no island without a battery');
    assert(run(true).load > 0, 'the island serves load');
});

test('important buildings are the last to lose power', () => {
    const s = new Sim({ siteId: 'pr', sandbox: true, seed: 3 });
    s.buildBattery('p1', 'container'); s.addCharge(200);
    s.plans[0] = { kind: 'storm', outage: { start: 0.5, end: 23, name: 'Test' }, vpp: null, days: 1 };
    s.advance(23.5);
    const hours = p => { const b = s.buildings.filter(x => x.prio === p); return b.reduce((t, x) => t + x.darkHours, 0) / b.length; };
    assert(hours(2) < hours(1) && hours(1) <= hours(0), `dark hours by priority: ${hours(2)}, ${hours(1)}, ${hours(0)}`);
});

test('washing, faults, refunds and money', () => {
    const s = calm(new Sim({ siteId: 'phx', seed: 2 }));
    s.missions.index = MISSIONS.length; // no rewards mixed into the sums
    const start = s.money;
    field(s, ['g00']);
    assert(s.money < start);
    s.remove(s.arrays[0].id);
    assert.strictEqual(s.money, start, 'same-day removal is free');
    s.money = 100;
    assert(!s.buildArray('g00', s.town.defaultDesign(s.town.byId.g00)).ok && s.arrays.length === 0 && s.money === 100, 'cannot overspend');
    s.money = 1e6;
    field(s, ['g00']);
    assert(!s.buildArray('g00', s.town.defaultDesign(s.town.byId.g00)).ok, 'cannot build twice on one plot');
    s.arrays[0].fault = true;
    s.advance(12);
    assert.strictEqual(s.now.solar, 0, 'a faulted array makes nothing');
    assert(s.repair(s.arrays[0].id).ok);
    s.advance(0.5);
    assert(s.now.solar > 0, 'a repaired one does');
    s.arrays[0].soiling = 0.2; s.wash();
    assert(s.arrays[0].soiling < 0.01, 'washing cleans');
});

test('a saved game continues exactly where it stopped', () => {
    const s = new Sim({ siteId: 'cpt', seed: 6 });
    s.money = 1e6;
    field(s, ['g00', 'g10', 'g20'], { mount: 'tracker' });
    s.buildBattery('p1', 'cabinet');
    s.advance(24 * 3 + 13);
    s.partial = 0;
    const copy = Sim.restore(JSON.parse(JSON.stringify(s)));
    [s, copy].forEach(x => { for (let i = 0; i < 3 * STEPS_PER_DAY; i++) x.tick(); });
    near(copy.money, s.money, 0.01, 'money after three more days');
    near(copy.stored, s.stored, 1e-6, 'battery after three more days');
    assert.strictEqual(copy.day, s.day);
    assert.strictEqual(Sim.restore(null), null);
    assert.strictEqual(Sim.restore({ version: 1, siteId: 'nowhere' }), null);
});

test('missions, quizzes and field guide are complete', () => {
    MISSIONS.forEach(m => {
        assert(CONCEPTS[m.concept], m.id);
        assert(m.quiz.a[m.quiz.right] && m.quiz.why && m.title.kid && m.title.pro && m.kid && m.pro, m.id);
    });
    Object.entries(CONCEPTS).forEach(([id, c]) => assert(c.title && c.kid && c.pro && c.icon, id));
    Object.values(SITES).forEach(s => ['ghi', 'dhi', 'hi', 'lo', 'rain', 'wind'].forEach(k => assert.strictEqual(s[k].length, 12, `${s.id}.${k}`)));
});

test('the campaign can be finished', () => {
    const r = require('./bot.js').play('phx', 1);
    assert(r.won, 'the autoplayer should win in Phoenix');
});

let failed = 0;
tests.forEach(([name, fn]) => {
    const t = Date.now();
    try { fn(); console.log(`ok    ${name} (${Date.now() - t} ms)`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`); }
});
console.log(failed ? `${failed} failed` : `${tests.length} passed`);
process.exit(failed ? 1 : 0);
