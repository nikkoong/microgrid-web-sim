// The game: loop, input, camera, building, saving. Everything else hangs off window.Game.

const SAVE_KEY = 'solar_microgrid_v2';
const SETTINGS_KEY = 'solar_microgrid_settings';
const HOURS_PER_SECOND = 0.5;   // at 1×; nights run at double speed

const Store = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } }
};

const Game = {
    settings: Object.assign({ view: 'kid', units: 'c', quality: 'auto', sound: true }, Store.get(SETTINGS_KEY) || {}),
    mode: 'title',
    speed: 1,
    lastSpeed: 1,
    selected: null,
    hover: null,
    studio: { month: 0, hour: 12 },
    estimates: new Map(),       // spot id → yearly yield of its default design
    yieldRange: [800, 1800],
    session: 0,

    init() {
        this.sound = new Sound();
        this.sound.on = this.settings.sound;
        this.sim = this.demoSim('pr');
        try { this.world = new World($('view'), this.sim, this.startLevel()); } catch (e) {
            console.error(e);
            new UI(this).fail('This needs WebGL 2, which your browser or graphics driver has switched off. A current version of Chrome, Edge, Firefox or Safari should run it.');
            return;
        }
        this.ui = new UI(this);
        this.world.onLightning = () => { if (this.mode === 'play') this.sound.thunder(); };
        this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
        this.input();
        this.ui.showView();
        this.toTitle(true);
        this.last = performance.now();
        this.slow = 0;
        requestAnimationFrame(t => this.frame(t));
    },

    startLevel() {
        const q = this.settings.quality;
        return q === 'auto' ? 2 : Number(q);
    },

    set(key, value) {
        this.settings[key] = value;
        Store.set(SETTINGS_KEY, this.settings);
        if (key === 'view') this.ui.showView();
        if (key === 'sound') { this.sound.start(); this.sound.setOn(value); }
        if (key === 'quality') { this.world.level = this.startLevel(); this.world.applyQuality(); this.timing = null; }
    },

    // ---- starting and saving -------------------------------------------------------------

    demoSim(siteId) {
        const sim = new Sim({ siteId, sandbox: true, seed: 11 });
        sim.plans[0] = { kind: 'normal', outage: null, vpp: null, days: 0 };
        sim.beginDay();
        const t = sim.town, add = (id, extra) => sim.buildArray(id, Object.assign(t.defaultDesign(t.byId[id]), extra));
        ['g00', 'g10', 'g20', 'g30', 'g40', 'g01', 'g11', 'g21', 'g31', 'g41'].forEach(id => add(id));
        ['g02', 'g12', 'g22', 'g32', 'g42', 'g52'].forEach(id => add(id, { mount: 'tracker' }));
        const eq = t.equatorAz;
        [`h1.${eq}`, `h3.${eq}`, `h4.${eq}`, `cafe.${eq}`, 'school.flat', 'market.flat', 'clinic.flat', 'ev.flat', 'h2.270'].forEach(id => add(id));
        sim.buildBattery('p1', 'container'); sim.buildBattery('p2', 'container'); sim.buildBattery('p3', 'cabinet');
        sim.advance(8);
        return sim;
    },

    demo(siteId) { this.useSim(this.demoSim(siteId)); this.ui.layout(); },

    useSim(sim) {
        this.sim = sim;
        this.session++;
        this.estimates.clear();
        this.totals = null;
        this.forecastKey = null;
        this.forecastLine = null;
        this.selected = null;
        this.hover = null;
        this.world.sunOverride = null;
        this.world.setSim(sim);
        this.world.camera.goal = Object.assign({}, this.world.camera.home);
        this.world.overlays = [];
    },

    toTitle(first) {
        if (this.mode === 'play') this.save();
        this.mode = 'title';
        this.ui.panel = null;
        this.speed = 1;
        if (!first) this.demo(this.sim.siteId);
        this.ui.clearDialogs();
        this.ui.drawLabels([]);
        this.ui.title();
    },

    start(siteId, sandbox) {
        const sim = new Sim({ siteId, sandbox });
        sim.advance(6.75);
        this.play(sim);
        this.save();
        if (sandbox) this.ui.toast({ icon: 'build', text: 'Sandbox: spend freely. Try a storm when you are ready.', hold: 7 }); else this.ui.welcome();
    },

    resume() {
        const sim = this.load();
        if (!sim) { this.ui.toast({ icon: 'wrench', text: 'That save could not be opened.' }); return; }
        this.play(sim);
    },

    play(sim) {
        this.sound.start();
        this.useSim(sim);
        this.mode = 'play';
        this.speed = 1;
        sim.on((type, data) => this.onEvent(type, data));
        this.world.camera.spin = 0;
        this.ui.showHud();
        this.ui.tick();
        this.world.camera.goal = Object.assign({}, this.world.camera.home);
    },

    // The raw save, or null if it is missing or damaged.
    peek() {
        const d = Store.get(SAVE_KEY);
        return d && d.version === SAVE_VERSION && SITES[d.siteId] && Array.isArray(d.arrays) ? d : null;
    },

    load() {
        try {
            const sim = Sim.restore(this.peek());
            if (sim && Number.isFinite(sim.money) && sim.buildings.length === BUILDINGS.length) return sim;
        } catch (e) { console.warn('Save could not be read', e); }
        return null;
    },

    save() { if (this.mode === 'play') Store.set(SAVE_KEY, this.sim); },

    // ---- the loop --------------------------------------------------------------------------

    get running() { return this.speed > 0 && !(this.ui && (this.ui.busy || this.ui.panel === 'sun')); },

    frame(now) {
        requestAnimationFrame(t => this.frame(t));
        const gap = (now - this.last) / 1000, dt = Math.min(0.1, Math.max(0, gap));
        this.last = now;
        try { this.update(dt, now); } catch (e) {
            // One bad frame should not freeze the town.
            if (!this.lastError || this.lastError !== e.message) { this.lastError = e.message; console.error(e); }
        }
        this.tune(gap);
    },

    update(dt, now) {
        const sim = this.sim, w = this.world, title = this.mode === 'title';
        if (this.running) {
            const night = sim.hour > 22 || sim.hour < 5;
            sim.advance(dt * HOURS_PER_SECOND * this.speed * (night ? (title ? 4 : 2) : 1));
        }
        w.camera.spin = title && !this.reduced.matches ? 0.035 : 0;
        this.keys(dt);
        w.render(dt, this.running);
        this.estimateSome();
        if (title) return;
        this.ui.drawLabels(this.labels());
        if (now - this.slow > 180) {
            this.slow = now;
            this.ui.tick();
            this.sound.ambience({ wind: sim.now.wind, rain: w.rain, sunAlt: w.sun.alt, kw: sim.now.solar + sim.now.load, storm: sim.plan.kind === 'storm' && w.rain > 0.5, running: this.running });
        }
    },

    // Drop picture quality on machines that cannot keep up.
    tune(gap) {
        if (this.settings.quality !== 'auto' || document.hidden || gap > 0.5) return;
        const t = this.timing || (this.timing = { n: -20, sum: 0 }); // skip the first frames
        t.n++;
        if (t.n <= 0) return;
        t.sum += gap;
        if (t.n < 50) return;
        if (t.sum / t.n > 1 / 34 && this.world.level > 0) { this.world.level--; this.world.applyQuality(); t.n = -20; } else t.n = 0;
        t.sum = 0;
    },

    // ---- yield estimates ---------------------------------------------------------------------

    // Everything that changes the shade on a spot. When it has not changed, neither has the yield.
    shadeKey(spot) {
        const s = this.sim;
        let k = s.trees.map(t => t.trim ? 1 : 0).join('');
        if (spot.kind === 'ground') s.arrays.forEach(a => {
            const p = s.town.byId[a.spot];
            if (p !== spot && p.kind === 'ground' && Math.abs(p.x - spot.x) < 25 && Math.abs(p.z - spot.z) < 25) k += `${a.spot}${a.design.mount}${a.design.tilt}${a.design.az}`;
        });
        return k;
    },

    // Work through a few milliseconds of estimates per frame.
    estimateSome() {
        if (this.mode === 'title') return;
        const until = performance.now() + 5, sim = this.sim, rows = (sun, id) => sim.groundRows(sun, id);
        const rev = sim.sceneRev;
        if (this.estimated === `${this.session}:${rev}`) return;
        let left = false;
        for (const spot of sim.town.spots) {
            if (spot.kind === 'pad' || sim.occupant(spot.id)) continue;
            const old = this.estimates.get(spot.id), key = this.shadeKey(spot);
            if (old && old.key === key) continue;
            if (performance.now() > until) { left = true; break; }
            const e = sim.yields.estimate(sim.town, sim.shade, spot, sim.town.defaultDesign(spot), rows, 4);
            e.key = key;
            this.estimates.set(spot.id, e);
            this.overlayStale = true;
        }
        for (const a of sim.arrays) {
            const spot = sim.town.byId[a.spot], key = this.shadeKey(spot);
            if (a.key === key && a.expected) continue;
            if (performance.now() > until) { left = true; break; }
            const e = sim.yields.estimate(sim.town, sim.shade, spot, a.design, rows, 2);
            Object.assign(a, { key, access: e.access, expected: e.kwh, profile: e.profile });
            this.forecastKey = null;
        }
        if (this.overlayStale) {
            const v = [...this.estimates.values()].map(e => e.specific);
            if (v.length) this.yieldRange = [Math.floor(Math.min(...v) / 50) * 50, Math.ceil(Math.max(...v) / 50) * 50];
        }
        if (!left) {
            this.estimated = `${this.session}:${rev}`;
            if (this.overlayStale && this.ui.panel === 'build') this.ui.refresh();
            this.overlayStale = false;
        }
    },

    // A spread of good open spots, so the list is not five neighbouring plots.
    bestSpots(n) {
        const group = { ground: 0, flat: 0, carport: 0, roof: 0 }, out = [];
        [...this.estimates].map(([id, e]) => ({ spot: this.sim.town.byId[id], e }))
            .filter(x => !this.sim.occupant(x.spot.id))
            .sort((a, b) => (b.e.cost <= this.sim.money) - (a.e.cost <= this.sim.money) || b.e.specific - a.e.specific)
            .forEach(x => { if (group[x.spot.kind]++ < 2 && out.length < n) out.push(x); });
        return out;
    },

    // The forecast line on the day chart: this month's average output, hour by hour.
    forecast() {
        const s = this.sim, key = `${this.session}:${s.sceneRev}:${s.month}`;
        if (this.forecastKey === key) return this.forecastLine;
        // While new arrays are still being worked out, keep showing the last full forecast.
        if (s.arrays.some(a => !a.profile)) return this.forecastLine;
        this.forecastLine = s.arrays.length ? Array.from({ length: 24 }, (_, h) => s.arrays.reduce((t, a) => t + a.profile[s.month][h], 0)) : null;
        this.forecastKey = key;
        return this.forecastLine;
    },

    designFor(spot) {
        const d = this.ui.build.design;
        return spot.kind === 'ground' ? Object.assign({}, d) : Object.assign(this.sim.town.defaultDesign(spot), { module: d.module, optimizers: d.optimizers, ratio: d.ratio });
    },

    // Totals for the selected spots with the chosen design.
    designTotal() {
        const sim = this.sim, ids = this.ui.build.sel, key = `${this.session}:${sim.sceneRev}:${ids}:${JSON.stringify(this.ui.build.design)}`;
        if (this.totals && this.totals.key === key) return this.totals;
        const spots = ids.map(id => sim.town.byId[id]);
        const rows = (sun, id) => {
            const track = Solar.trackerAngle(sun, GCR), list = sim.groundRows(sun, id);
            spots.forEach(s => { if (s.kind === 'ground' && s.id !== id) list.push(...sim.town.tables(s, this.designFor(s), track)); });
            return list;
        };
        const t = { key, kw: 0, kwh: 0, cost: 0, access: 0 };
        spots.forEach(s => {
            const e = sim.yields.estimate(sim.town, sim.shade, s, this.designFor(s), rows, spots.length > 3 ? 6 : 4);
            t.kw += e.kw; t.kwh += e.kwh; t.cost += e.cost; t.access += e.access * e.kw;
        });
        t.access /= t.kw || 1;
        t.specific = t.kwh / (t.kw || 1);
        this.totals = t;
        return t;
    },

    // ---- player actions --------------------------------------------------------------------------

    setSpeed(v) {
        if (v) this.lastSpeed = v;
        this.speed = v;
        this.sound.start();
        this.ui.showSpeed();
    },

    selectSpot(id, focus) {
        const spot = this.sim.town.byId[id], b = this.ui.build, taken = this.sim.occupant(id);
        if (taken) { this.select({ type: taken.kwh ? 'battery' : 'array', id: taken.id }); return; }
        this.sound.play('tap');
        const ground = spot.kind === 'ground';
        const joined = ground && !focus && b.sel.length && this.sim.town.byId[b.sel[0]].kind === 'ground';
        if (b.sel.includes(id)) b.sel = b.sel.filter(x => x !== id);
        else b.sel = joined ? b.sel.concat(id) : [id];
        if (focus) this.world.camera.focus(spot.x, spot.z, Math.min(85, this.world.camera.goal.dist));
        this.ui.refresh();
    },

    buildSelection() {
        const b = this.ui.build, ids = b.sel.slice();
        let kw = 0, n = 0;
        for (const id of ids) {
            const r = this.sim.buildArray(id, this.designFor(this.sim.town.byId[id]));
            if (!r.ok) { this.ui.toast({ icon: 'coin', text: r.why, bad: true }); break; }
            kw += r.array.kw; n++;
        }
        if (n) {
            this.sound.play('build');
            this.ui.toast({ icon: 'panel', text: `${fmt.n(kw, 1)} kW of solar built${this.sim.arrays.length === n ? '. Your first panels!' : '.'}` });
        }
        b.sel = [];
        this.ui.refresh();
        this.save();
    },

    placeBattery(id) {
        const type = this.ui.build.battery, r = this.sim.buildBattery(id, type);
        if (r.ok) { this.sound.play('build'); this.ui.toast({ icon: 'battery', text: `${BATTERIES[type].name} is online.` }); this.save(); } else { this.sound.play('no'); this.ui.toast({ icon: 'coin', text: r.why, bad: true }); }
        this.ui.refresh();
    },

    connect(id) {
        const r = this.sim.connect(id), name = BUILDINGS.find(b => b.id === id).name;
        if (r.ok) { this.sound.play('coin'); this.ui.toast({ icon: 'plug', text: `${name} has joined.` }); this.save(); } else { this.sound.play('no'); this.ui.toast({ icon: 'coin', text: r.why, bad: true }); }
        this.ui.refresh();
    },

    repair(id) {
        const r = this.sim.repair(id);
        if (r.ok) { this.sound.play('card'); this.ui.dropToast('fault'); this.ui.toast({ icon: 'wrench', text: 'Inverter fixed.' }); } else { this.sound.play('no'); this.ui.toast({ icon: 'coin', text: r.why, bad: true }); }
        this.ui.refresh();
    },

    removeItem(id) {
        const x = this.sim.arrays.concat(this.sim.batteries).find(y => y.id === id);
        if (!x) return;
        // Same-day changes are free. After that, ask twice, since most of the cost is lost.
        if (x.built !== this.sim.day && this.ui.armed !== id) {
            this.ui.armed = id;
            const b = $('sell');
            if (b) { b.classList.add('bad'); b.textContent = `Lose ${fmt.money(x.cost - this.sim.salvageValue(x))}? Tap again`; }
            return;
        }
        this.ui.armed = null;
        const back = this.sim.remove(id);
        this.sound.play('tap');
        this.ui.toast({ icon: 'trash', text: `Removed. ${fmt.money(back)} returned.` });
        this.ui.close();
        this.save();
    },

    select(s) {
        this.sound.play('tap');
        if (this.selected && s && this.selected.type === s.type && this.selected.id === s.id && this.ui.panel === 'inspect') { this.ui.close(); return; }
        this.selected = s;
        this.ui.open('inspect');
    },

    stormReady() {
        const sim = this.sim;
        if (sim.strategy !== 'backup') sim.autoRestore = sim.strategy;
        sim.strategy = 'backup';
        this.ui.toast({ icon: 'battery', text: 'Batteries are filling up and will hold.' });
        this.ui.refresh();
    },

    // Sandbox events, on demand.
    scenario(kind) {
        const sim = this.sim, day = sim.day + 1;
        if (kind === 'storm') { if (!sim.stormDays.includes(day)) sim.stormDays.push(day); delete sim.plans[day]; sim.planFor(day); this.ui.stormBriefing(sim.planFor(day)); return; }
        sim.plans[day] = { kind, outage: null, vpp: null, days: kind === 'dust' ? 3 : 8 };
        this.ui.toast({ icon: kind === 'dust' ? 'wave' : 'thermo', text: `${kind === 'dust' ? 'A dust storm' : 'A heat wave'} arrives tomorrow.` });
    },

    cheat() {
        this.sim.money += 50000;
        this.sim.addCharge(this.sim.batteryCapacity);
        this.sound.play('coin');
        this.ui.toast({ icon: 'coin', text: '$50,000 and full batteries. Nobody saw that.' });
    },

    // ---- things that happen ---------------------------------------------------------------------

    onEvent(type, d) {
        const ui = this.ui, sim = this.sim;
        const handlers = {
            day: () => {
                const { plan, next } = d;
                ui.dropToast('vpp');
                if (plan.vpp && sim.batteries.length) ui.toast({
                    key: 'vpp', icon: 'hands', hold: true, text: ui.pro ? `Demand response, ${plan.vpp.start}:00 to ${plan.vpp.end}:00, at $${plan.vpp.price}/kWh.` : 'The big grid needs help this evening! Share your battery for a reward?',
                    actions: [['Help', () => sim.answerVpp(true), true], ['No', () => sim.answerVpp(false)]]
                });
                if (plan.kind === 'heat') ui.toast({ icon: 'thermo', text: ui.pro ? 'Heat wave: cooling load up, module output down.' : 'Heat wave! Fans are on and the panels get sleepy.', hold: 8 });
                if (plan.kind === 'dust') ui.toast({ icon: 'wave', text: 'A dust storm is due this afternoon.', hold: 8 });
                if (next.outage) ui.stormBriefing(next);
                this.save();
            },
            monthEnd: () => {
                ui.popMoney(d.month.net);
                if (d.month.net > 0) this.sound.play('coin');
                if (sim.history.length === 1) ui.toast({ icon: 'report', text: 'Your first month is in. See how it went.', actions: [['Report', () => ui.open('report'), true]], hold: 12 });
                if (ui.panel && ui.panel !== 'sun' && ui.panel !== 'menu' && ui.panel !== 'guide') setTimeout(() => ui.refresh(), 0);
            },
            fault: () => {
                const spot = sim.town.byId[d.array.spot];
                this.sound.play('no');
                ui.toast({ key: 'fault', icon: 'wrench', bad: true, hold: 25, text: `Inverter fault: ${spot.name}.`, actions: [[`Fix ${fmt.money(COSTS.repair)}`, () => this.repair(d.array.id), true]] });
            },
            dusty: () => ui.toast({ icon: 'wave', hold: 15, text: 'Dust has settled on every panel.', actions: [[`Wash ${fmt.money(sim.washCost())}`, () => { const r = sim.wash(); ui.toast({ icon: 'drop', text: r.ok ? 'Panels are sparkling clean.' : r.why, bad: !r.ok }); ui.refresh(); }, true]] }),
            outageStart: () => {
                this.sound.play('down');
                ui.dropToast('vpp');
                if (this.speed > 3) this.setSpeed(3);
                ui.toast({ key: 'outage', icon: 'bolt', bad: true, hold: 14, text: sim.batteries.length ? 'The grid is down. You are running alone.' : 'The grid is down, and there is no battery to take over.', actions: sim.batteries.length ? [['Save power', () => { sim.saver = true; ui.toast({ icon: 'leaf', text: 'Everyone is cutting back.' }); ui.refresh(); }, true]] : [] });
                ui.refresh();
            },
            outageEnd: () => {
                this.sound.play('up');
                ui.dropToast('outage');
                const n = d.dark.length;
                ui.toast({ icon: 'plug', hold: 9, text: n ? `The grid is back. ${n} building${n === 1 ? '' : 's'} lost power for a while.` : 'The grid is back. Nobody lost power!' });
                if (sim.autoRestore) { sim.strategy = sim.autoRestore; sim.autoRestore = null; }
                ui.refresh();
            },
            stormRetry: () => ui.stormFailed(d.hours),
            mission: () => {
                this.sound.play('win');
                ui.missionDone(d.done, d.next, d.reward);
                this.save();
            },
            badge: () => ui.toast({ icon: BADGES[d.id].icon, text: `<b>Badge: ${BADGES[d.id].title}</b><br>${BADGES[d.id].text}`, hold: 7 }),
            card: () => {
                ui.fresh.add(d.id);
                this.sound.play('card');
            },
            scene: () => { this.world.sceneChanged(); this.totals = null; }
        };
        if (handlers[type]) handlers[type]();
    },

    // ---- what the 3D view highlights --------------------------------------------------------------

    ramp(t) {
        const stops = [[75, 42, 122], [180, 58, 119], [240, 129, 60], [255, 226, 90]];
        const x = clamp01(t) * 3, i = Math.min(2, Math.floor(x)), f = x - i;
        return stops[i].map((v, k) => (v + (stops[i + 1][k] - v) * f) / 255);
    },

    updateOverlay() {
        const w = this.world, sim = this.sim, ui = this.ui, out = [];
        if (!w || !ui) return;
        const tool = ui.panel === 'build' ? ui.build.tool : null;
        const hover = this.hover && this.hover.type === 'spot' ? this.hover.id : null;
        const near = (r, up) => Object.assign({}, r, { c: Vec.add(r.c, r.n, up) });
        if (tool === 'solar') {
            const [lo, hi] = this.yieldRange, sel = ui.build.sel;
            const sun = Solar.sunPosition(sim.site, sim.doy, sim.hour), track = Solar.trackerAngle(sun, GCR);
            sim.town.spots.forEach(s => {
                if (s.kind === 'pad' || sim.occupant(s.id)) return;
                const e = this.estimates.get(s.id);
                if (sel.includes(s.id)) {
                    if (s.kind === 'ground') out.push({ rect: w.spotRect(s), color: [1, 0.76, 0.2], alpha: 0.35 });
                    sim.town.tables(s, this.designFor(s), track).forEach(t => out.push({ rect: near(t, 0.06), color: [0.25, 0.62, 1], alpha: 0.85, pulse: true }));
                } else if (e) out.push({ rect: w.spotRect(s), color: this.ramp((e.specific - lo) / (hi - lo || 1)), alpha: s.id === hover ? 0.95 : sel.length ? 0.38 : 0.7 });
            });
        }
        if (tool === 'battery') sim.town.spots.forEach(s => {
            if (s.kind === 'pad' && !sim.occupant(s.id)) out.push({ rect: w.spotRect(s), color: [0.15, 0.85, 0.75], alpha: s.id === hover ? 0.95 : 0.6, pulse: true });
        });
        const ring = (b, color, alpha, pulse) => out.push({ rect: { c: [b.x, 0.16, b.z], u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0], hu: b.w / 2 + 2, hv: b.d / 2 + 2 }, color, alpha, pulse });
        if (tool === 'connect') BUILDINGS.forEach((b, i) => { if (!sim.buildings[i].connected) ring(b, [1, 0.76, 0.2], 0.55, true); });
        const mark = (s, alpha) => {
            if (s.type === 'building') ring(BUILDINGS.find(b => b.id === s.id), [1, 0.76, 0.2], alpha);
            else if (s.type === 'array' || s.type === 'battery') {
                const x = sim.arrays.concat(sim.batteries).find(y => y.id === s.id);
                if (x) out.push({ rect: near(w.spotRect(sim.town.byId[x.spot]), s.type === 'battery' ? 0.02 : 0.05), color: [1, 0.76, 0.2], alpha: alpha * 0.6 });
            }
        };
        if (this.selected) mark(this.selected, 0.8);
        if (this.hover && this.hover.type !== 'spot') mark(this.hover, 0.4);
        w.overlays = out;
    },

    labels() {
        const sim = this.sim, ui = this.ui, out = [];
        const tool = ui.panel === 'build' ? ui.build.tool : null;
        const above = b => [b.x, b.h + (b.roof === 'ew' || b.roof === 'ns' ? 4 : 2.6), b.z];
        const outage = !sim.now.gridUp;
        BUILDINGS.forEach((b, i) => {
            const s = sim.buildings[i];
            if (outage && s.connected && !s.powered) out.push({ at: above(b), text: 'No power', cls: 'alert' });
            else if (tool === 'connect' && !s.connected) out.push({ at: above(b), text: ui.narrow ? fmt.money(b.connect) : `${b.name}, ${fmt.money(b.connect)}`, cls: 'sum' });
        });
        sim.arrays.forEach(a => { if (a.fault) { const p = sim.town.byId[a.spot]; out.push({ at: [p.x, (p.y || 0) + 4, p.z], text: 'Inverter fault', cls: 'alert' }); } });
        const h = this.hover;
        if (h && !tool) {
            if (h.type === 'building') { const i = BUILDINGS.findIndex(b => b.id === h.id), s = sim.buildings[i]; if (!(outage && s.connected && !s.powered)) out.push({ at: above(BUILDINGS[i]), text: `${BUILDINGS[i].name}${s.connected ? ', ' + fmt.kw(s.kw) : ''}` }); }
            if (h.type === 'array') { const a = sim.arrays.find(x => x.id === h.id); if (a && !a.fault) { const p = sim.town.byId[a.spot]; out.push({ at: [p.x, (p.y || 0) + 3.4, p.z], text: `Solar, ${fmt.kw(a.live ? a.live.ac : 0)}` }); } }
            if (h.type === 'battery') { const x = sim.batteries.find(y => y.id === h.id); if (x) { const p = sim.town.byId[x.spot]; out.push({ at: [p.x, 4, p.z], text: `Battery, ${fmt.pct(sim.now.soc)}` }); } }
        }
        if (h && h.type === 'spot' && tool === 'solar') {
            const e = this.estimates.get(h.id), p = sim.town.byId[h.id];
            if (e && !ui.build.sel.includes(h.id)) out.push({ at: [p.x, (p.y || 0) + 3, p.z], text: ui.pro ? `${fmt.n(e.specific)} kWh/kW, ${fmt.n(e.kw, 1)} kW` : `${p.name}, sunny score ${fmt.n(Math.min(1, e.specific / this.yieldRange[1]) * 10, 1)}` });
        }
        return out;
    },

    // ---- input ---------------------------------------------------------------------------------------

    // What is under the pointer, given the open tool.
    target(x, y) {
        const sim = this.sim, tool = this.ui.panel === 'build' ? this.ui.build.tool : null;
        const free = s => !sim.occupant(s.id);
        const spots = sim.town.spots.filter(s => tool === 'solar' ? s.kind !== 'pad' : tool === 'battery' ? s.kind === 'pad' : !free(s));
        const hit = this.world.pick(x, y, spots, !tool);
        if (!hit) return null;
        if (hit.type === 'spot') {
            const o = sim.occupant(hit.id);
            return o ? { type: o.kwh ? 'battery' : 'array', id: o.id } : hit;
        }
        if (hit.type === 'building' && tool === 'solar') {
            // A wall was tapped: take that building's sunniest open roof.
            const roofs = sim.town.spots.filter(s => s.building === hit.id && free(s) && this.estimates.has(s.id));
            roofs.sort((a, b) => this.estimates.get(b.id).specific - this.estimates.get(a.id).specific);
            if (roofs.length) return { type: 'spot', id: roofs[0].id };
        }
        return hit;
    },

    click(x, y) {
        const t = this.target(x, y), tool = this.ui.panel === 'build' ? this.ui.build.tool : null;
        if (!t) { if (this.ui.panel === 'inspect') this.ui.close(); return; }
        if (t.type === 'spot') { if (tool === 'battery') this.placeBattery(t.id); else this.selectSpot(t.id); return; }
        this.select(t);
    },

    homeView() { this.world.camera.goal = Object.assign({}, this.world.camera.home); },

    input() {
        const el = $('view'), fingers = new Map();
        let moved = 0, button = 0, pinch = null;
        const measure = () => {
            const [a, b] = [...fingers.values()];
            return { d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        };
        el.addEventListener('pointerdown', e => {
            this.sound.start();
            if (this.mode !== 'play') return;
            el.focus({ preventScroll: true });
            try { el.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
            if (!fingers.size) { moved = 0; button = e.button; }
            fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (fingers.size === 2) { pinch = measure(); moved = 99; }
        });
        el.addEventListener('pointermove', e => {
            if (this.mode !== 'play') return;
            const cam = this.world.camera, p = fingers.get(e.pointerId);
            if (!p) { if (e.pointerType === 'mouse') this.hoverAt(e.clientX, e.clientY); return; }
            const dx = e.clientX - p.x, dy = e.clientY - p.y;
            if (fingers.size === 1) {
                moved += Math.hypot(dx, dy);
                if (moved < 7) return;
                p.x = e.clientX; p.y = e.clientY;
                el.classList.add('grabbing');
                if (button === 2 || button === 1 || e.shiftKey || e.ctrlKey) { cam.goal.yaw -= dx * 0.006; cam.goal.pitch += dy * 0.005; } else cam.pan(dx, dy, innerHeight);
                cam.clamp();
            } else if (fingers.size === 2 && pinch) {
                p.x = e.clientX; p.y = e.clientY;
                const m = measure();
                let turn = m.a - pinch.a;
                if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
                cam.goal.dist *= Math.max(0.8, Math.min(1.25, pinch.d / Math.max(20, m.d)));
                cam.goal.yaw += turn;
                cam.goal.yaw -= (m.x - pinch.x) * 0.002;
                cam.goal.pitch += (m.y - pinch.y) * 0.004;
                cam.clamp();
                pinch = m;
            }
        });
        const up = e => {
            const had = fingers.delete(e.pointerId);
            el.classList.remove('grabbing');
            if (fingers.size < 2) pinch = null;
            if (!had || fingers.size || this.mode !== 'play') return;
            if (e.type === 'pointerup' && moved < 7 && button === 0) this.click(e.clientX, e.clientY);
        };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.updateOverlay(); } });
        el.addEventListener('contextmenu', e => e.preventDefault());
        el.addEventListener('wheel', e => {
            e.preventDefault();
            if (this.mode !== 'play') return;
            const k = e.deltaMode === 1 ? 24 : 1;
            this.world.camera.goal.dist *= Math.exp(Math.max(-120, Math.min(120, e.deltaY * k)) * 0.0014);
            this.world.camera.clamp();
        }, { passive: false });
        el.addEventListener('webglcontextlost', e => { e.preventDefault(); });
        el.addEventListener('webglcontextrestored', () => {
            const cam = this.world.camera, thunder = this.world.onLightning;
            this.world = new World(el, this.sim, this.world.level);
            this.world.camera = cam; this.world.onLightning = thunder;
            this.updateOverlay();
        });

        this.down = new Set();
        let typed = '';
        window.addEventListener('keydown', e => {
            if (this.mode !== 'play' || this.ui.busy || e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key.toLowerCase(), tag = e.target.tagName;
            if (tag === 'INPUT' && e.target.type === 'range' && k.startsWith('arrow')) return;
            if (k === ' ' && (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SUMMARY')) return;
            typed = (typed + k).slice(-3);
            if (typed === 'mmm') { typed = ''; this.cheat(); return; }
            const go = {
                ' ': () => this.setSpeed(this.speed ? 0 : this.lastSpeed), 1: () => this.setSpeed(1), 2: () => this.setSpeed(3), 3: () => this.setSpeed(8),
                b: () => this.ui.toggle('build'), c: () => this.ui.toggle('control'), r: () => this.ui.toggle('report'), h: () => this.homeView(),
                escape: () => { if (this.ui.build.sel.length) { this.ui.build.sel = []; this.ui.refresh(); } else this.ui.close(); }
            }[k];
            if (go) { if (!e.repeat) go(); e.preventDefault(); } else if (/^arrow|^[qe]$/.test(k)) { this.down.add(k); e.preventDefault(); }
        });
        window.addEventListener('keyup', e => this.down.delete(e.key.toLowerCase()));
        window.addEventListener('blur', () => this.down.clear());
        document.addEventListener('visibilitychange', () => { if (document.hidden) { this.save(); if (this.sound.ctx) this.sound.ctx.suspend().catch(() => {}); } else if (this.sound.ctx) this.sound.ctx.resume().catch(() => {}); });
        window.addEventListener('pagehide', () => this.save());
    },

    keys(dt) {
        if (!this.down || !this.down.size) return;
        const c = this.world.camera, d = k => (this.down.has(k) ? 1 : 0), px = 520 * dt;
        c.goal.yaw += (d('e') - d('q')) * dt * 1.6;
        const x = d('arrowleft') - d('arrowright'), y = d('arrowup') - d('arrowdown');
        if (x || y) c.pan(x * px, y * px, innerHeight);
    },

    hoverAt(x, y) {
        const now = performance.now();
        if (now - (this.hoverTime || 0) < 40) return;
        this.hoverTime = now;
        const t = this.target(x, y), same = JSON.stringify(t) === JSON.stringify(this.hover);
        if (same) return;
        this.hover = t;
        $('view').classList.toggle('pointing', !!t);
        this.updateOverlay();
    },

    updateGhost() { this.updateOverlay(); }
};

window.Game = Game;
Game.init();
