// A simple player that works through the campaign, to prove every site can be finished
// and to report how long it takes. Usage: node tests/bot.js [site] [seed] [-v]
require('./load.js');

function play(siteId, seed, verbose) {
    const s = new Sim({ siteId, seed });
    const log = [];
    let retries = 0;
    s.on((type, d) => {
        if (type === 'mission') log.push(`${d.done.id}@${s.day}`);
        if (type === 'stormRetry') retries++;
        if (type === 'fault') s.repair(d.array.id);
        if (type === 'day' && d.plan.vpp) s.answerVpp(true);
    });
    const field = s.town.spots.filter(x => x.kind === 'ground' || x.kind === 'flat');
    const buildSolar = keep => {
        for (const spot of field) {
            if (s.occupant(spot.id)) continue;
            const d = s.town.defaultDesign(spot);
            if (s.money - s.town.cost(spot, d) < keep) return;
            s.buildArray(spot.id, d);
        }
    };
    const buildBattery = (type, keep = 0) => {
        const pad = s.town.spots.find(x => x.kind === 'pad' && !s.occupant(x.id));
        if (pad && s.money - BATTERIES[type].cost >= keep) s.buildBattery(pad.id, type);
    };
    while (s.day < 60 && !s.missions.done.includes('zero')) {
        const m = Missions.current(s).id;
        const next = s.planFor(s.day + 1);
        const nearStorm = s.plan.outage || next.outage;
        s.strategy = nearStorm ? 'backup' : 'self';
        s.reserve = 0.2;
        if (nearStorm) s.buildings.forEach(b => { if (s.siteId !== 'cpt' && b.prio === 1) b.prio = 0; });
        if (s.plan.outage && s.hour > s.plan.outage.start) s.saver = true;
        if (m === 'first' || m === 'day') buildSolar(5000);
        if (m === 'evening') { if (!s.batteries.length) buildBattery('cabinet'); buildSolar(40000); }
        if (m === 'storm') { if (s.batteryCapacity < 100) buildBattery('cabinet'); if (s.batteryCapacity >= 100) buildSolar(30000); }
        if (m === 'grow') {
            ['school', 'h4', 'h5', 'h6', 'cafe', 'library'].forEach(id => { if (s.money > 40000) s.connect(id); });
            buildSolar(40000);
        }
        if (m === 'clean' || m === 'zero') {
            s.flex = 'solar';
            if (s.batteryCapacity < 300) buildBattery('container', 5000);
            ['h4', 'h5', 'h6', 'cafe', 'library'].forEach(id => { if (s.money > 40000) s.connect(id); });
            buildSolar(5000);
            if (s.connectedCount < 10) s.connect('library');
        }
        s.advance(1);
        if (!Number.isFinite(s.money) || !Number.isFinite(s.now.load)) throw new Error('NaN in simulation');
    }
    const r = s.recent(12);
    if (verbose) {
        s.history.forEach(h => console.log(h.day, MONTHS[h.month].slice(0, 3), 'net', h.net.toFixed(0), 'solar', h.solar.toFixed(0), 'load', h.load.toFixed(0), 'imp', h.gridToLoad.toFixed(0), 'peakkW', h.peakImport.toFixed(0), 'kw', h.kw.toFixed(0)));
    }
    return { siteId, seed, won: s.missions.done.includes('zero'), days: s.day, log, retries, money: Math.round(s.money), kw: s.solarCapacity, kwh: s.batteryCapacity, clean: r.cleanShare, payback: r.payback, sim: s };
}

module.exports = { play };
if (require.main === module) {
    const args = process.argv.slice(2).filter(a => a !== '-v');
    const sites = args[0] ? [args[0]] : Object.keys(SITES);
    const seeds = args[1] ? [Number(args[1])] : [1, 2, 3];
    sites.forEach(id => seeds.forEach(seed => {
        const r = play(id, seed, process.argv.includes('-v'));
        console.log(id, seed, r.won ? 'WON' : 'no', `months ${r.days}`, r.log.join(' '), `retries ${r.retries}`, `$${r.money}`, `${r.kw.toFixed(0)} kW`, `${r.kwh.toFixed(0)} kWh`, `clean ${(r.clean * 100).toFixed(0)}%`, `payback ${r.payback && r.payback.toFixed(1)}`);
    }));
}
