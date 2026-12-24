// The microgrid simulation: energy flows, batteries, outages, money. No DOM.
//
// Time: one game day stands in for one month. Each day is that month's average day,
// so a year takes twelve days and seasons really change. Money and energy totals for
// the month are the day multiplied by its length.

const DT = 24 / STEPS_PER_DAY;            // hours per step
const ONE_WAY_EFF = Math.sqrt(0.90);      // battery, each direction
const SOC_FLOOR = 0.05;                   // never discharged: keeps the island able to restart
const SHED_AT = [0.5, 0.2, 0];            // battery level at which each priority is switched off
const SAVE_VERSION = 1;

(function normaliseProfiles() {
    Object.values(PROFILES).forEach(p => {
        const sum = p.reduce((a, b) => a + b, 0);
        p.forEach((v, i) => { p[i] = v / sum; });
        p.peak = Math.max(...p);
    });
})();

function profileAt(p, hour) {
    const x = hour - 0.5 + 24, i = Math.floor(x), f = x - i;
    return p[i % 24] * (1 - f) + p[(i + 1) % 24] * f;
}

const LOSS_KEYS = ['nominal', 'shade', 'angle', 'dirt', 'heat', 'fixed', 'inverter', 'clip', 'ac'];
const FLOW_KEYS = ['solar', 'curtailed', 'solarToLoad', 'solarToBattery', 'solarToGrid', 'batteryToLoad',
    'batteryToGrid', 'gridToLoad', 'gridToBattery', 'load', 'unserved', 'peakLoad', 'peakLocal',
    'revenue', 'importCost', 'exportIncome', 'vppIncome', 'baseline', 'co2',
    'outageHours', 'outageDemand', 'outageServed'];

function emptyTotals() {
    const t = { peakImport: 0, basePeak: 0, vppKwh: 0 };
    FLOW_KEYS.forEach(k => { t[k] = 0; });
    return t;
}
function emptyLosses() {
    const t = {};
    LOSS_KEYS.forEach(k => { t[k] = 0; });
    return t;
}

class Sim {
    constructor(options = {}) {
        this.siteId = options.siteId || 'pr';
        this.sandbox = !!options.sandbox;
        this.seed = options.seed === undefined ? (Math.random() * 1e9) >>> 0 : options.seed;
        this.site = SITES[this.siteId];
        this.town = new Town(this.site);
        this.shade = new ShadeModel(this.town);
        this.yields = new YieldModel(this.site);
        this.listeners = [];

        this.day = 0;
        this.startMonth = this.site.lat >= 0 ? 2 : 8; // begin in spring
        this.step = 0;
        this.partial = 0;
        this.money = this.sandbox ? 2500000 : 110000;
        this.trees = TREES.map(t => ({ x: t.x, z: t.z, h: t.h, trim: false }));
        this.arrays = [];
        this.batteries = [];
        this.nextId = 1;
        this.buildings = BUILDINGS.map(b => ({ id: b.id, connected: !!b.start || this.sandbox, prio: b.prio, powered: true, kw: 0, solarKw: 0, darkHours: 0 }));
        this.strategy = 'self';
        this.reserve = 0.2;
        this.flex = 'evening';
        this.saver = false;
        this.islanded = false;
        this.shedLevel = 0;
        this.capex = 0;
        this.history = [];
        this.missions = { index: 0, data: {}, done: [], quiz: null };
        this.badges = [];
        this.cards = ['power'];
        this.plans = {};
        this.stormDays = [];
        this.lastEventDay = 0;
        this.now = Sim.emptyFlows();
        this.shadeCache = {};
        this.sceneRev = 0;
        this.shade.setTrees(this.trees);
        this.beginDay();
    }

    static emptyFlows() {
        return {
            solar: 0, load: 0, demand: 0, battery: 0, grid: 0, curtailed: 0, soc: 0, stored: 0,
            solarToLoad: 0, solarToBattery: 0, solarToGrid: 0, batteryToLoad: 0, batteryToGrid: 0,
            gridToLoad: 0, gridToBattery: 0, gridUp: true, dark: false, ghi: 0, dni: 0, dhi: 0, temp: 20, kc: 1, rain: 0, wind: 2
        };
    }

    // ---- events for the interface -------------------------------------------------

    on(fn) { this.listeners.push(fn); }
    emit(type, data = {}) { this.listeners.forEach(fn => fn(type, data)); }

    learn(id) {
        if (CONCEPTS[id] && !this.cards.includes(id)) {
            this.cards.push(id);
            this.emit('card', { id });
        }
    }

    // ---- calendar -----------------------------------------------------------------

    get month() { return (this.startMonth + this.day) % 12; }
    get year() { return Math.floor((this.startMonth + this.day) / 12) + 1; }
    get hour() { return (this.step + this.partial) * DT; }
    get doy() { return Solar.MONTH_DOY[this.month]; }

    // What happens on a given day. Decided once, a day ahead, so it can be forecast.
    planFor(day) {
        if (this.plans[day]) return this.plans[day];
        const rng = new Random(Random.hash(this.seed, day * 7 + 3));
        const month = (this.startMonth + day) % 12;
        const site = this.site;
        const plan = { kind: 'normal', outage: null, vpp: null, days: 0 };
        const stage = this.sandbox ? 9 : this.missions.index;
        const forced = this.stormDays.includes(day);
        const quiet = !forced && day - this.lastEventDay < 2;
        const roll = rng.next();
        const outageSeason = site.outage.months.includes(month);
        if (forced || (!quiet && stage >= 4 && outageSeason && roll < site.outage.chance)) {
            const length = rng.range(site.outage.hours[0], site.outage.hours[1]);
            const scheduled = site.outage.name === 'Load-shedding';
            const start = scheduled ? rng.range(16.5, 18) : rng.range(1.2, Math.max(1.3, 23.4 - length));
            plan.outage = { start, end: Math.min(23.4, start + length), name: site.outage.name };
            plan.kind = scheduled ? 'normal' : 'storm';
            plan.days = scheduled ? 8 : 1;
        } else if (!quiet && stage >= 2 && roll > 0.55) {
            const hot = site.hi[month] >= 27, dusty = site.biome === 'desert' && month >= 5 && month <= 8;
            const pick = rng.next();
            if (dusty && pick < 0.5) { plan.kind = 'dust'; plan.days = 3; } else if (hot && pick < 0.45) { plan.kind = 'heat'; plan.days = 8; } else if (stage >= 3 && pick < 0.8) {
                const s = Math.round(site.tariff.peakFrom + rng.range(0, 1));
                plan.vpp = { start: s, end: s + 2, accepted: null, price: 2 };
                plan.days = 10;
            } else if (stage >= 3) plan.fault = true;
        }
        if (plan.days || plan.fault) this.lastEventDay = day;
        this.plans[day] = plan;
        return plan;
    }

    get plan() { return this.planFor(this.day); }

    beginDay() {
        this.step = 0;
        const plan = this.plan;
        this.weather = Weather.makeDay(this.site, this.month, Random.hash(this.seed, this.day), plan.kind, plan.outage ? [plan.outage.start, plan.outage.end] : null);
        this.today = emptyTotals();
        this.series = { solar: [], direct: [], battery: [], grid: [], load: [], soc: [] };
        this.shadeCache = {};
        this.buildings.forEach(b => { b.darkHours = 0; });
        this.arrays.forEach(a => { a.today = emptyLosses(); });
        this.outageStats = { criticalDark: 0, anyDark: 0, hours: 0 };
        if (plan.fault && this.arrays.length) {
            const rng = new Random(Random.hash(this.seed, this.day + 991));
            const a = this.arrays[Math.floor(rng.next() * this.arrays.length)];
            a.fault = true;
            this.emit('fault', { array: a });
        }
        const next = this.planFor(this.day + 1);
        this.emit('day', { plan, next });
        if (this.weather.snowy) this.learn('snow');
    }

    // ---- demand -------------------------------------------------------------------

    demandOf(state, hour, temp, saver) {
        const b = BUILDINGS[this.buildings.indexOf(state)];
        const flexProfile = this.flex === 'solar' ? PROFILES.flexSolar : PROFILES.flexEvening;
        const shape = b.type === 'ev' ? PROFILES.flexEvening : PROFILES[b.type];
        const p = profileAt(shape, hour);
        const k = hour * 2.1 + b.x;
        const wobble = 1 + 0.05 * Math.sin(k * 3.3) * Math.sin(k * 0.9 + b.z);
        const base = b.kwh * (1 - b.flex) * p * wobble;
        const flex = b.kwh * b.flex * profileAt(flexProfile, hour);
        const hvac = (b.cool * Math.max(0, temp - 22) + b.heat * Math.max(0, 16 - temp)) * (0.5 + 0.5 * p / shape.peak);
        return saver ? base * 0.75 + flex * 0.15 + hvac * 0.5 : base + flex + hvac;
    }

    get batteryCapacity() { return this.batteries.reduce((s, b) => s + b.kwh * b.health, 0); }
    get batteryPower() { return this.batteries.reduce((s, b) => s + b.kw, 0); }
    get stored() { return this.batteries.reduce((s, b) => s + b.charge, 0); }
    get solarCapacity() { return this.arrays.reduce((s, a) => s + a.kw, 0); }
    get connectedCount() { return this.buildings.filter(b => b.connected).length; }

    addCharge(kwh) {
        const cap = this.batteryCapacity;
        if (!cap) return;
        // Cabinets share evenly, so all sit at the same state of charge.
        const soc = Math.max(0, Math.min(1, (this.stored + kwh) / cap));
        this.batteries.forEach(b => {
            b.charge = soc * b.kwh * b.health;
            b.throughput += Math.abs(kwh) * (b.kwh * b.health) / cap;
        });
    }

    // ---- solar --------------------------------------------------------------------

    groundRows(sun, exceptId) {
        const track = Solar.trackerAngle(sun, GCR);
        const rows = [];
        this.arrays.forEach(a => {
            const spot = this.town.byId[a.spot];
            if (spot.kind === 'ground' && spot.id !== exceptId) rows.push(...this.town.tables(spot, a.design, track));
        });
        return rows;
    }

    // Blocked share for one array, cached per quarter hour.
    shadeOf(a, sun, slot) {
        const cache = this.shadeCache[a.id] || (this.shadeCache[a.id] = []);
        if (cache[slot] === undefined) {
            const spot = this.town.byId[a.spot];
            const track = Solar.trackerAngle(sun, GCR);
            const crown = ShadeModel.crownTransmission(this.site, this.month);
            cache[slot] = this.shade.blocked(spot, this.town.tables(spot, a.design, track), this.rowsNow(sun, slot), sun.vec, crown);
        }
        return cache[slot];
    }

    rowsNow(sun, slot) {
        const key = `${this.day}:${slot}:${this.sceneRev}`;
        if (this.rowKey !== key) {
            this.rowKey = key;
            this.rowList = this.groundRows(sun);
        }
        return this.rowList;
    }

    solarStep(i, sun, irr, weather, totals, arrays) {
        let sum = 0;
        const byBuilding = {};
        const slot = Math.floor(i / 3);
        arrays.forEach(a => {
            const spot = this.town.byId[a.spot];
            if (a.design.mount === 'tracker') {
                const r = Solar.trackerAngle(sun, GCR);
                a.pose.tilt = Math.abs(r); a.pose.az = r >= 0 ? 270 : 90;
            }
            const blocked = irr.dni > 0 ? this.shadeOf(a, sun, slot) : 0;
            const out = Solar.arrayOutput(a.pose, irr, sun, weather, { shade: blocked, soiling: a.soiling, snow: a.snow, health: a.health });
            if (a.fault) out.ac = 0;
            a.live = out;
            a.live.blocked = blocked;
            if (totals && a.today) LOSS_KEYS.forEach(k => { a.today[k] += out[k] * DT; });
            sum += out.ac;
            if (spot.building) byBuilding[spot.building] = (byBuilding[spot.building] || 0) + out.ac;
        });
        return { sum, byBuilding };
    }

    // ---- one five-minute step -----------------------------------------------------

    // Runs the energy balance for step i of `weatherDay` and adds it to `totals`.
    // Used for the visible day and, on event days, for the ordinary days around it.
    balance(i, day, plan, totals, visible) {
        const hour = (i + 0.5) * DT;
        const sun = Solar.sunPosition(this.site, this.doy, hour);
        const irr = Solar.splitIrradiance(Solar.clearSkyGHI(sun.cosz) * day.kc[i], sun.cosz, this.doy, day.diffuseScale);
        const weather = { temp: day.temp[i], wind: day.wind, albedo: this.snowGround ? 0.6 : 0.2 };
        if (visible) this.weatherWear(i, day, irr);
        const pv = this.solarStep(i, sun, irr, weather, visible ? totals : null, this.arrays);
        const t = this.site.tariff;
        const isPeak = hour >= t.peakFrom && hour < t.peakTo;
        const outage = plan.outage && hour >= plan.outage.start && hour < plan.outage.end;
        const vpp = plan.vpp && plan.vpp.accepted && hour >= plan.vpp.start && hour < plan.vpp.end;
        const saver = this.saver && (outage || vpp);

        const loads = [];
        let load = 0;
        this.buildings.forEach(b => {
            if (visible) b.solarKw = pv.byBuilding[b.id] || 0;
            const kw = this.demandOf(b, hour, weather.temp, saver && b.prio < 2);
            if (!b.connected) {
                if (visible) { b.kw = kw; b.powered = !outage; }
                return;
            }
            loads.push({ b, kw });
            load += kw;
        });

        const cap = this.batteryCapacity;
        const charge = this.stored;
        const soc = cap ? charge / cap : 0;
        const canGive = floor => Math.max(0, Math.min(this.batteryPower, (charge - floor * cap) * ONE_WAY_EFF / DT));
        const canTake = Math.max(0, Math.min(this.batteryPower, (cap - charge) / ONE_WAY_EFF / DT));

        const f = Sim.emptyFlows();
        f.demand = load;
        f.solar = pv.sum;

        if (outage) {
            this.runIsland(f, loads, pv.sum, cap, soc, canGive(SOC_FLOOR), canTake, visible);
            totals.outageHours += DT;
            totals.outageDemand += load * DT;
            totals.outageServed += f.load * DT;
        } else {
            if (visible) loads.forEach(l => { l.b.powered = true; l.b.kw = l.kw; });
            f.load = load;
            f.solarToLoad = Math.min(pv.sum, load);
            let extra = pv.sum - f.solarToLoad;
            let need = load - f.solarToLoad;
            f.solarToBattery = Math.min(extra, canTake);
            extra -= f.solarToBattery;
            f.solarToGrid = extra;
            const floor = Math.max(SOC_FLOOR, this.reserve);
            let give = 0;
            if (vpp) {
                const out = canGive(floor);
                give = Math.min(need, out);
                f.batteryToGrid = f.solarToBattery > 0 ? 0 : out - give;
                totals.vppKwh += (give + f.batteryToGrid) * DT;
            } else if (this.strategy === 'self') give = Math.min(need, canGive(floor));
            else if (this.strategy === 'peak' && isPeak) give = Math.min(need, canGive(floor));
            f.batteryToLoad = give;
            need -= give;
            f.gridToLoad = need;
            if (this.strategy === 'backup' && !vpp) f.gridToBattery = Math.max(0, Math.min(canTake - f.solarToBattery, cap / 10)); // gentle, to spare the demand charge
        }

        const into = f.solarToBattery + f.gridToBattery;
        const out = f.batteryToLoad + f.batteryToGrid;
        this.addCharge((into * ONE_WAY_EFF - out / ONE_WAY_EFF) * DT);

        const imported = f.gridToLoad + f.gridToBattery, exported = f.solarToGrid + f.batteryToGrid;
        ['solarToLoad', 'solarToBattery', 'solarToGrid', 'batteryToLoad', 'batteryToGrid', 'gridToLoad', 'gridToBattery', 'curtailed', 'load']
            .forEach(k => { totals[k] += f[k] * DT; });
        totals.solar += (f.solarToLoad + f.solarToBattery + f.solarToGrid) * DT;
        totals.unserved += (load - f.load) * DT;
        if (isPeak && !outage) {
            totals.peakLoad += f.load * DT;
            totals.peakLocal += (f.solarToLoad + f.batteryToLoad) * DT;
        }
        const price = isPeak ? t.peak : t.off;
        totals.revenue += f.load * t.member * DT;
        totals.importCost += imported * price * DT;
        totals.exportIncome += exported * t.exp * DT;
        totals.baseline += (outage ? 0 : load * price) * DT;
        totals.co2 += (f.solarToLoad + f.solarToBattery + f.solarToGrid) * this.site.co2 * DT;
        totals.peakImport = Math.max(totals.peakImport, imported);
        if (!outage) totals.basePeak = Math.max(totals.basePeak, load);

        if (visible) {
            f.battery = out - into;
            f.grid = imported - exported;
            f.gridUp = !outage;
            f.dark = outage && f.load <= 0.01;
            f.stored = this.stored;
            f.soc = cap ? this.stored / cap : 0;
            Object.assign(f, irr, { temp: weather.temp, kc: day.kc[i], rain: day.rain[i], wind: day.wind, isPeak, vpp });
            this.now = f;
        }
        return { outage, isPeak };
    }

    // The utility is down. Serve what we can, most important first.
    runIsland(f, loads, solar, cap, soc, battery, canTake, visible) {
        f.gridUp = false;
        const canForm = cap > 0;     // needs a battery to form the grid
        const supply = canForm ? solar + battery : 0;
        // Shed by battery level, and reconnect only after it recovers 8 points.
        while (this.shedLevel < 2 && soc < SHED_AT[this.shedLevel]) this.shedLevel++;
        while (this.shedLevel > 0 && soc > SHED_AT[this.shedLevel - 1] + 0.08) this.shedLevel--;
        const queue = loads.slice().sort((a, b) => b.b.prio - a.b.prio || a.kw - b.kw);
        let served = 0;
        queue.forEach(l => {
            const allowed = l.b.prio >= this.shedLevel || solar >= served + l.kw;
            const ok = canForm && allowed && served + l.kw <= supply + 1e-6;
            if (ok) served += l.kw;
            if (visible) { l.b.powered = ok; l.b.kw = ok ? l.kw : 0; }
        });
        f.load = served;
        f.solarToLoad = canForm ? Math.min(solar, served) : 0;
        f.batteryToLoad = served - f.solarToLoad;
        f.solarToBattery = canForm ? Math.min(solar - f.solarToLoad, canTake) : 0;
        f.curtailed = solar - f.solarToLoad - f.solarToBattery;
        f.solar = f.solarToLoad + f.solarToBattery;
    }

    // Dirt and snow on the panels.
    weatherWear(i, day, irr) {
        const rain = day.rain[i], temp = day.temp[i];
        this.arrays.forEach(a => {
            if (day.snowy && rain > 0.05) a.snow = Math.min(1, a.snow + rain * 0.09);
            else if (a.snow > 0) {
                const melt = (a.pose.tilt / 40) * (0.12 + irr.ghi / 500) + Math.max(0, temp) * 0.1;
                a.snow = Math.max(0, a.snow - melt * DT);
            }
            if (!day.snowy && rain > 0.25) a.soiling = Math.max(0.005, a.soiling * 0.97);
        });
        if (day.kind === 'dust' && Math.abs((i + 0.5) * DT - 16) < DT / 2) {
            this.arrays.forEach(a => { a.soiling = Math.min(0.3, a.soiling + 0.14); });
            this.emit('dusty');
            this.learn('dirt');
        }
    }

    get snowGround() {
        const m = this.month;
        return this.weather.snowy || (this.site.lo[m] + this.site.hi[m]) / 2 < -2;
    }

    advance(hours) {
        this.partial += hours / DT;
        let guard = 0;
        while (this.partial >= 1 && guard++ < STEPS_PER_DAY) {
            this.partial -= 1;
            this.tick();
        }
    }

    tick() {
        const i = this.step, plan = this.plan;
        const { outage } = this.balance(i, this.weather, plan, this.today, true);

        if (outage && !this.wasOutage) {
            this.emit('outageStart', { plan });
            this.learn('island');
        }
        if (!outage && this.wasOutage) this.endOutage();
        this.wasOutage = !!outage;
        if (outage) {
            const linked = this.buildings.filter(b => b.connected);
            this.outageStats.hours += DT;
            linked.forEach(b => { if (!b.powered) b.darkHours += DT; });
            if (linked.some(b => !b.powered && b.prio === 2)) this.outageStats.criticalDark += DT;
            if (linked.some(b => !b.powered)) this.outageStats.anyDark += DT;
            if (linked.some(b => !b.powered) && linked.some(b => b.powered)) this.learn('critical');
        }
        if (this.today.solarToGrid > 5) this.learn('export');
        if (this.arrays.some(a => a.live && a.live.clip > 0.02 * a.kw)) this.learn('clipping');
        if (this.arrays.some(a => a.live && a.live.blocked > 0.3)) this.learn('shade');
        if (this.arrays.some(a => a.live && a.live.cell > 55)) this.learn('heat');

        if (i % 3 === 2) {
            const f = this.now, s = this.series;
            s.solar.push(f.solar); s.direct.push(f.solarToLoad); s.battery.push(f.batteryToLoad);
            s.grid.push(f.gridToLoad); s.load.push(f.demand); s.soc.push(f.soc);
        }
        Missions.afterStep(this);
        this.step++;
        if (this.step >= STEPS_PER_DAY) this.endDay();
    }

    endOutage() {
        this.shedLevel = 0;
        this.saver = false;
        const linked = this.buildings.filter(b => b.connected);
        this.emit('outageEnd', { stats: this.outageStats, dark: linked.filter(b => b.darkHours > 0.1) });
        Missions.afterOutage(this);
    }

    endDay() {
        if (this.wasOutage) { this.wasOutage = false; this.endOutage(); }
        const plan = this.plan, n = Solar.DAYS_PER_MONTH;
        const special = plan.days ? Math.min(plan.days, n) : n;
        let typical = null;
        if (special < n) {
            // The rest of the month was ordinary. Run one such day off-screen.
            typical = emptyTotals();
            const saved = { charge: this.batteries.map(b => b.charge), now: this.now, live: this.arrays.map(a => a.live) };
            const w = Weather.makeDay(this.site, this.month, Random.hash(this.seed, this.day + 5000), 'normal');
            for (let i = 0; i < STEPS_PER_DAY; i++) this.balance(i, w, { outage: null, vpp: null }, typical, false);
            this.batteries.forEach((b, i) => { b.charge = saved.charge[i]; });
            this.arrays.forEach((a, i) => { a.live = saved.live[i]; });
            this.now = saved.now;
        }
        const m = emptyTotals();
        FLOW_KEYS.forEach(k => { m[k] = this.today[k] * special + (typical ? typical[k] * (n - special) : 0); });
        ['outageHours', 'outageDemand', 'outageServed'].forEach(k => { m[k] = this.today[k] * (plan.outage ? special : 0); });
        m.peakImport = Math.max(this.today.peakImport, typical ? typical.peakImport : 0);
        m.basePeak = Math.max(this.today.basePeak, typical ? typical.basePeak : 0);
        m.vppIncome = plan.vpp && plan.vpp.accepted ? this.today.vppKwh * plan.vpp.price * special : 0;
        m.demandCharge = m.peakImport * this.site.tariff.demand;
        m.baseDemandCharge = m.basePeak * this.site.tariff.demand;
        m.om = (this.solarCapacity * COSTS.pvOM + this.batteryCapacity * COSTS.batteryOM) / 12;
        m.net = m.revenue + m.exportIncome + m.vppIncome - m.importCost - m.demandCharge - m.om;
        m.savings = (m.baseline + m.baseDemandCharge) - (m.importCost + m.demandCharge - m.exportIncome - m.vppIncome) - m.om;
        m.month = this.month; m.year = this.year; m.day = this.day;
        m.kw = this.solarCapacity;
        m.kwh = this.batteryCapacity;
        m.hourly = this.hourlyRows();
        m.losses = emptyLosses();
        this.arrays.forEach(a => LOSS_KEYS.forEach(k => {
            m.losses[k] += a.today[k] * n;
            a.life[k] += a.today[k] * n;
        }));
        this.arrays.forEach(a => { a.lifeMonths++; });
        this.money += m.net;
        this.history.push(m);
        if (this.history.length > 60) this.history.shift();
        this.ageEquipment(n);
        this.lastMonth = m;
        this.emit('monthEnd', { month: m });
        Missions.afterDay(this, m);
        delete this.plans[this.day];
        this.day++;
        this.beginDay();
    }

    hourlyRows() {
        const s = this.series;
        const mean = (k, h) => { const v = s[k].slice(h * 4, h * 4 + 4); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
        return Array.from({ length: 24 }, (_, h) => ['solar', 'direct', 'battery', 'grid', 'load', 'soc'].map(k => Math.round(mean(k, h) * 100) / 100));
    }

    ageEquipment(days) {
        // Dirt settles between showers; the wetter the month, the less of it survives.
        const survives = Math.exp(-0.9 * this.site.rain[this.month]);
        this.arrays.forEach(a => {
            a.health *= 1 - 0.005 / 12;
            a.soiling = Math.min(0.3, a.soiling * survives + this.site.soilPerDay * days * 0.6);
        });
        this.batteries.forEach(b => {
            // Throughput counts both directions; the visible day repeats all month.
            b.cycles += b.throughput / 2 / b.kwh * days;
            b.throughput = 0;
            const age = (this.day - b.built + 1) / 12;
            const health = Math.max(0.5, 1 - 0.2 * b.cycles / 6000 - 0.01 * age);
            b.health = Math.min(b.health, health);
            b.charge = Math.min(b.charge, b.kwh * b.health);
        });
    }

    // ---- player actions -----------------------------------------------------------

    occupant(spotId) {
        return this.arrays.find(a => a.spot === spotId) || this.batteries.find(b => b.spot === spotId) || null;
    }

    sceneChanged() {
        this.sceneRev++;
        this.shadeCache = {};
        this.shade.setTrees(this.trees);
        this.emit('scene');
    }

    spend(cost) {
        if (this.money < cost) return false;
        this.money -= cost;
        return true;
    }

    buildArray(spotId, design) {
        const spot = this.town.byId[spotId];
        if (!spot || spot.kind === 'pad' || this.occupant(spotId)) return { ok: false, why: 'That spot is taken.' };
        const d = Object.assign({}, design);
        if (spot.kind !== 'ground') Object.assign(d, { mount: spot.kind, tilt: spot.tilt, az: spot.az });
        const kw = this.town.kilowatts(spot, d), cost = this.town.cost(spot, d);
        if (!this.spend(cost)) return { ok: false, why: 'Not enough money yet.' };
        this.capex += cost;
        const a = this.makeArray({ id: this.nextId++, spot: spotId, design: d, kw, cost, built: this.day });
        this.arrays.push(a);
        this.sceneChanged();
        this.learn(d.mount === 'tracker' ? 'tracker' : 'facing');
        if (spot.kind === 'ground' && d.mount === 'fixed') this.learn('tilt');
        this.emit('built', { array: a, spot });
        Missions.afterStep(this);
        return { ok: true, array: a };
    }

    makeArray(o) {
        return Object.assign({
            soiling: 0.01, snow: 0, health: 1, fault: false, live: null, lifeMonths: 0, today: emptyLosses(), life: emptyLosses(),
            pose: { kw: o.kw, tilt: o.design.tilt, az: o.design.az, module: o.design.module, optimizers: o.design.optimizers, ratio: o.design.ratio, flush: o.design.mount === 'roof' }
        }, o);
    }

    buildBattery(spotId, type) {
        const spot = this.town.byId[spotId], spec = BATTERIES[type];
        if (!spot || spot.kind !== 'pad' || this.occupant(spotId)) return { ok: false, why: 'That pad is taken.' };
        if (!this.spend(spec.cost)) return { ok: false, why: 'Not enough money yet.' };
        this.capex += spec.cost;
        const soc = this.batteryCapacity ? this.stored / this.batteryCapacity : 0.3;
        const b = { id: this.nextId++, spot: spotId, type, kwh: spec.kwh, kw: spec.kw, cost: spec.cost, charge: soc * spec.kwh, health: 1, cycles: 0, throughput: 0, built: this.day };
        this.batteries.push(b);
        this.sceneChanged();
        this.learn('battery');
        this.emit('built', { battery: b, spot });
        Missions.afterStep(this);
        return { ok: true, battery: b };
    }

    remove(id) {
        for (const list of [this.arrays, this.batteries]) {
            const i = list.findIndex(x => x.id === id);
            if (i >= 0) {
                const [x] = list.splice(i, 1);
                const back = this.salvageValue(x);
                this.money += back;
                this.capex -= x.cost;
                this.sceneChanged();
                return back;
            }
        }
        return 0;
    }

    // Full refund on the day it was built, so experiments are free.
    salvageValue(x) {
        return x.built === this.day ? x.cost : Math.round(x.cost * COSTS.salvage);
    }

    connect(id) {
        const b = this.buildings.find(x => x.id === id), spec = BUILDINGS.find(x => x.id === id);
        if (!b || b.connected) return { ok: false, why: 'Already connected.' };
        if (!this.spend(spec.connect)) return { ok: false, why: 'Not enough money yet.' };
        this.capex += spec.connect;
        b.connected = true;
        this.sceneChanged();
        if (spec.flex > 0.5) this.learn('flex');
        this.emit('connected', { id });
        Missions.afterStep(this);
        return { ok: true };
    }

    washCost() { return Math.round(this.solarCapacity * COSTS.washPerKw / 10) * 10; }
    wash() {
        if (!this.arrays.length) return { ok: false, why: 'No panels to wash.' };
        if (!this.spend(this.washCost())) return { ok: false, why: 'Not enough money yet.' };
        this.arrays.forEach(a => { a.soiling = 0.005; a.snow = 0; });
        this.learn('dirt');
        return { ok: true };
    }

    repair(id) {
        const a = this.arrays.find(x => x.id === id);
        if (!a || !a.fault) return { ok: false, why: 'Nothing to fix.' };
        if (!this.spend(COSTS.repair)) return { ok: false, why: 'Not enough money yet.' };
        a.fault = false;
        this.emit('repaired', { array: a });
        return { ok: true };
    }

    trimTree(i) {
        const t = this.trees[i];
        if (!t || t.trim) return { ok: false, why: 'Already trimmed.' };
        if (!this.spend(COSTS.trim)) return { ok: false, why: 'Not enough money yet.' };
        t.trim = true;
        this.sceneChanged();
        return { ok: true };
    }

    answerVpp(yes) {
        if (this.plan.vpp) this.plan.vpp.accepted = yes;
        if (yes) this.learn('vpp');
    }

    // ---- planning help ------------------------------------------------------------

    // Energy the critical buildings would need to ride through an outage, and what we have.
    outageNeed(plan) {
        const { start, end } = plan.outage;
        const temp = (this.site.lo[this.month] + this.site.hi[this.month]) / 2;
        let critical = 0, all = 0;
        for (let h = start; h < end; h += 0.25) {
            this.buildings.filter(b => b.connected).forEach(b => {
                const kw = this.demandOf(b, h, temp, false);
                all += kw * 0.25;
                if (b.prio === 2) critical += kw * 0.25;
            });
        }
        const usable = this.batteryCapacity * (1 - SOC_FLOOR) * ONE_WAY_EFF;
        return { critical, all, usable, hours: end - start };
    }

    // Totals over the last n months.
    recent(n = 12) {
        const rows = this.history.slice(-n);
        const t = emptyTotals();
        ['demandCharge', 'baseDemandCharge', 'om', 'net', 'savings'].forEach(k => { t[k] = 0; });
        t.losses = emptyLosses();
        t.kwMonths = 0;
        rows.forEach(r => {
            FLOW_KEYS.concat('demandCharge', 'baseDemandCharge', 'om', 'net', 'savings').forEach(k => { t[k] += r[k]; });
            LOSS_KEYS.forEach(k => { t.losses[k] += r.losses[k]; });
            t.kwMonths += r.kw;
        });
        t.months = rows.length;
        t.cleanShare = t.load ? (t.solarToLoad + t.batteryToLoad) / t.load : 0;
        t.selfUse = t.solar ? (t.solarToLoad + t.solarToBattery) / t.solar : 0;
        t.balance = t.load ? t.solar / t.load : 0;
        t.resilience = t.outageDemand ? t.outageServed / t.outageDemand : null;
        t.specific = t.kwMonths ? t.solar / (t.kwMonths / 12) * (12 / Math.max(1, rows.length)) * (rows.length / 12) : 0;
        t.performance = t.losses.nominal ? t.losses.ac / t.losses.nominal : 0;
        const annualSavings = rows.length ? t.savings * 12 / rows.length : 0;
        t.payback = annualSavings > 0 && this.capex ? this.capex / annualSavings : null;
        return t;
    }

    // Levelised cost of the solar fleet, $/kWh: 25 years, 6% real, 0.5%/yr fade.
    levelisedCost() {
        const cost = this.arrays.reduce((s, a) => s + a.cost, 0);
        let kwhYear = 0;
        this.arrays.forEach(a => { kwhYear += a.expected || 0; });
        if (!cost || !kwhYear) return null;
        let pvKwh = 0, pvOm = 0;
        for (let y = 1; y <= 25; y++) {
            const d = Math.pow(1.06, y);
            pvKwh += kwhYear * Math.pow(0.995, y - 1) / d;
            pvOm += this.solarCapacity * COSTS.pvOM / d;
        }
        return (cost + pvOm) / pvKwh;
    }

    // ---- save and load ------------------------------------------------------------

    toJSON() {
        const keep = ['siteId', 'sandbox', 'seed', 'day', 'step', 'money', 'trees', 'batteries', 'nextId', 'buildings', 'strategy', 'reserve',
            'flex', 'saver', 'shedLevel', 'capex', 'history', 'missions', 'badges', 'cards', 'plans', 'stormDays', 'lastEventDay', 'today', 'series',
            'outageStats', 'wasOutage', 'autoRestore'];
        const o = { version: SAVE_VERSION };
        keep.forEach(k => { o[k] = this[k]; });
        o.arrays = this.arrays.map(a => Object.assign({}, a, { live: null }));
        return o;
    }

    static restore(data) {
        if (!data || data.version !== SAVE_VERSION || !SITES[data.siteId]) return null;
        const s = new Sim({ siteId: data.siteId, sandbox: data.sandbox, seed: data.seed });
        Object.keys(data).forEach(k => { if (k !== 'version' && k !== 'arrays') s[k] = data[k]; });
        s.arrays = data.arrays.map(a => s.makeArray(a));
        const plan = s.plan;
        s.weather = Weather.makeDay(s.site, s.month, Random.hash(s.seed, s.day), plan.kind, plan.outage ? [plan.outage.start, plan.outage.end] : null);
        s.shadeCache = {};
        s.shade.setTrees(s.trees);
        s.partial = 0;
        return s;
    }
}

Object.assign(window, { Sim, DT, SAVE_VERSION, LOSS_KEYS });
