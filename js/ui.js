// Everything drawn in HTML: the heads-up display, the panel shell, toasts, dialogs, labels
// and the title screen. Panel contents live in panels.js.

const $ = id => document.getElementById(id);
const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
const DOCK = [['build', 'Build'], ['control', 'Control'], ['report', 'Report'], ['sun', 'Sun'], ['guide', 'Guide']];

class UI {
    constructor(game) {
        this.game = game;
        this.panel = null;          // name of the open panel
        this.build = { tool: 'solar', sel: [], design: null, battery: 'cabinet' };
        this.lesson = null;
        this.fresh = new Set();     // field guide cards not opened yet
        this.dialogs = [];
        this.labelPool = [];
        this.hoverX = new Map();
        this.wire();
    }

    get pro() { return this.game.settings.view === 'pro'; }
    get narrow() { return window.innerWidth <= 900 && !this.sideways; }
    get sideways() { return window.innerHeight <= 500 && window.innerWidth <= 950; }
    temp(c) { return this.game.settings.units === 'f' ? Math.round(c * 9 / 5 + 32) + '°F' : Math.round(c) + '°C'; }

    wire() {
        const g = this.game;
        document.querySelector('[data-speed="0"]').innerHTML = icon('pause');
        $('menuButton').innerHTML = icon('menu');
        $('panelClose').innerHTML = icon('close');
        $('camHome').innerHTML = icon('camera');
        $('dock').innerHTML = DOCK.map(([id, label]) => `<button data-panel="${id}" aria-pressed="false">${icon(id)}<span>${label}</span></button>`).join('');
        $('dock').addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b) return;
            g.sound.play('tap');
            this.toggle(b.dataset.panel);
        });
        $('menuButton').addEventListener('click', () => this.toggle('menu'));
        $('panelClose').addEventListener('click', () => this.close());
        $('speeds').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.pickSpeed(Number(b.dataset.speed)); });
        $('viewMode').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { g.set('view', b.dataset.view); this.refresh(); } });
        const turn = (id, d) => $(id).addEventListener('click', () => { g.world.camera.goal.yaw += d; });
        turn('camLeft', -Math.PI / 4); turn('camRight', Math.PI / 4);
        $('camHome').addEventListener('click', () => g.homeView());
        this.chartHover($('dayChart'), $('dayTip'));
        const d = $('dialog');
        d.addEventListener('close', () => this.dialogClosed());
        $('live').innerHTML = UI.diagram();
        $('live').querySelector('.strip').addEventListener('click', () => this.toggle('live'));
        window.addEventListener('resize', () => { this.layout(); if (this.panel === 'report' || this.panel === 'sun') this.refresh(); });
    }

    // ---- live diagram ---------------------------------------------------------------

    static diagram() {
        const node = (id, x, y, color, label, ly) => `<g class="node" id="n-${id}"><circle cx="${x}" cy="${y}" r="28" stroke="${color}"/>
            <text x="${x}" y="${y + 1}" id="v-${id}">0</text><text class="sub" x="${x}" y="${y + 15}">kW</text><text class="sub" x="${x}" y="${ly}" id="l-${id}">${label}</text></g>`;
        const wires = {
            'solar-town': ['M162 48 Q176 98 206 98', 'var(--solar)'], 'solar-grid': ['M110 48 Q96 98 66 98', 'var(--solar)'], 'solar-battery': ['M136 62 V134', 'var(--solar)'],
            'battery-town': ['M162 152 Q176 102 206 102', 'var(--battery)'], 'battery-grid': ['M110 152 Q96 102 66 102', 'var(--battery)'],
            'grid-town': ['M66 100 H206', 'var(--grid)'], 'grid-battery': ['M66 102 Q96 102 110 152', 'var(--grid)']
        };
        return `<svg class="diagram" viewBox="0 0 272 211" aria-hidden="true">
            ${Object.entries(wires).map(([, [d]]) => `<path class="wire" d="${d}"/>`).join('')}
            ${Object.entries(wires).map(([id, [d, c]]) => `<path class="flow" id="f-${id}" d="${d}" stroke="${c}" hidden/>`).join('')}
            ${node('solar', 136, 34, 'var(--solar)', 'Solar', 0)}${node('grid', 38, 100, 'var(--grid)', 'Grid', 143)}
            ${node('town', 234, 100, 'var(--ink)', 'Town', 143)}${node('battery', 136, 164, 'var(--battery)', 'Battery', 205)}</svg>
            <p class="say" id="say"></p>
            <button class="strip" aria-label="Show today’s energy">${[['solar', 'Solar'], ['battery', 'Battery'], ['grid', 'Grid'], ['town', 'Town']].map(([k, l]) => `<span style="--c:var(--${k === 'town' ? 'ink' : k})"><b id="s-${k}">0</b><em id="sl-${k}">${l}</em></span>`).join('')}</button>`;
    }

    updateLive() {
        const f = this.game.sim.now, sim = this.game.sim;
        const num = v => fmt.n(v, v < 9.95 ? 1 : 0);
        const has = sim.batteries.length > 0, down = !f.gridUp;
        const v = { solar: num(f.solar), grid: down ? 'Off' : num(Math.abs(f.grid)), town: num(f.load), battery: num(Math.abs(f.battery)) };
        Object.keys(v).forEach(k => { setText($('v-' + k), v[k]); setText($('s-' + k), v[k] === 'Off' ? 'Off' : v[k] + ' kW'); });
        setText($('l-grid'), down ? 'Blackout' : f.grid < -0.05 ? 'Selling' : 'Grid');
        setText($('l-battery'), has ? `Battery ${fmt.pct(f.soc)}` : 'No battery');
        setText($('sl-battery'), has ? `Battery ${fmt.pct(f.soc)}` : 'Battery');
        setText($('sl-grid'), down ? 'Blackout' : f.grid < -0.05 ? 'Selling' : 'Grid');
        const flows = { 'solar-town': f.solarToLoad, 'solar-grid': f.solarToGrid, 'solar-battery': f.solarToBattery, 'battery-town': f.batteryToLoad, 'battery-grid': f.batteryToGrid, 'grid-town': f.gridToLoad, 'grid-battery': f.gridToBattery };
        Object.entries(flows).forEach(([k, kw]) => {
            const el = $('f-' + k), on = kw > 0.05;
            if (el.hasAttribute('hidden') === on) el.toggleAttribute('hidden', !on);
            if (on) el.style.strokeWidth = (3 + Math.min(4, Math.sqrt(kw) * 0.45)).toFixed(1);
        });
        setText($('say'), this.sentence());
    }

    // The moment in words.
    sentence() {
        const sim = this.game.sim, f = sim.now;
        const dark = sim.buildings.filter(b => b.connected && !b.powered).length;
        if (!f.gridUp) {
            if (!sim.batteries.length) return sim.arrays.length ? 'Blackout. Without a battery, the solar has to switch off too.' : 'Blackout. The town has no power of its own.';
            return dark ? `Blackout. Running alone, with ${dark} building${dark === 1 ? '' : 's'} switched off to save power.` : 'Blackout, but every connected building still has power.';
        }
        if (f.vpp) return 'The battery is helping the big grid right now, and getting paid.';
        if (f.load < 0.01) return '';
        if (sim.arrays.length && sim.arrays.every(a => !a.live)) return 'Your new panels are about to switch on.';
        const sun = f.solarToLoad / f.load, bat = f.batteryToLoad / f.load;
        if (sun > 0.98) return f.solarToBattery > 0.5 ? 'Sunshine runs the whole town and fills the battery.' : f.solarToGrid > 0.5 ? 'Sunshine runs the whole town. The extra is being sold.' : 'Sunshine runs the whole town.';
        if (f.gridToBattery > 0.5) return 'Charging the battery from the grid, to be ready.';
        if (sun + bat > 0.98) return bat > sun ? 'The battery is running the town on stored sunshine.' : 'Sun and battery are sharing the work.';
        if (sun + bat < 0.02) return sim.arrays.length ? (f.ghi > 5 ? 'The panels cannot help right now. The grid is doing the work.' : 'It is dark, so the big grid is doing the work.') : 'All of this power is bought from the big grid.';
        return `${fmt.pct(sun + bat)} of the town’s power is local. The grid covers the rest.`;
    }

    // ---- frame and slow updates -------------------------------------------------------

    // A few times a second.
    tick() {
        const g = this.game, sim = g.sim, f = sim.now;
        const alt = g.world.sun ? g.world.sun.alt : 0;
        const storm = sim.plan.kind === 'storm' && f.rain > 0.5;
        const sky = storm ? 'storm' : f.rain > 0.15 ? (sim.weather.snowy ? 'snow' : 'rain') : alt < -1 ? 'moon' : f.kc < 0.6 ? 'cloud' : 'sun';
        if (this.sky !== sky) { this.sky = sky; $('sky').innerHTML = icon(sky); }
        setText($('month'), `${this.narrow && innerWidth < 480 ? MONTHS[sim.month].slice(0, 3) : MONTHS[sim.month]}, year ${sim.year}`);
        setText($('time'), fmt.clock(sim.hour));
        setText($('temp'), this.temp(f.temp));
        setText($('money'), innerWidth <= 520 && sim.money >= 1e6 ? `$${(sim.money / 1e6).toFixed(2)}M` : fmt.money(sim.money));
        this.updateLive();
        this.updateMission();
        if ($('chartCard').offsetParent) this.drawDay($('dayChart'), $('dayTip'));
        const p = this.current;
        if (p && p.tick) p.tick($('panelBody'));
        if (this.panel === 'build' && $('buildGo')) Panels.buildButton(this);
        const build = document.querySelector('[data-panel=build]');
        build.classList.toggle('call', !sim.arrays.length && this.panel !== 'build');
        document.querySelector('[data-panel=guide]').classList.toggle('dot', this.fresh.size > 0);
    }

    updateMission() {
        const g = this.game, sim = g.sim, m = Missions.current(sim), box = $('mission');
        const key = `${sim.sandbox}:${sim.missions.index}:${this.pro}:${sim.siteId}`;
        if (this.missionKey !== key) {
            this.missionKey = key;
            if (!m) {
                box.innerHTML = `<button class="missionhead"><h2>${sim.sandbox ? 'Sandbox' : 'Campaign complete'}</h2>${icon('up')}</button>
                    <p class="goal">${sim.sandbox ? 'Everyone is connected and money is easy.' : 'The town is yours. Try the scenarios below.'}</p>
                    <div class="row hint"><button class="btn" data-try="storm">${icon('storm')}${sim.site.outage.name === 'Load-shedding' ? 'Blackout' : 'Storm'}</button><button class="btn" data-try="dust">${icon('wave')}Dust</button><button class="btn" data-try="heat">${icon('thermo')}Heat</button></div>`;
                box.querySelectorAll('[data-try]').forEach(b => b.addEventListener('click', () => g.scenario(b.dataset.try)));
            } else {
                box.innerHTML = `<button class="missionhead" aria-expanded="false"><h2>${m.title[this.pro ? 'pro' : 'kid']}</h2>${icon('up')}</button>
                    <p class="goal">${Missions.goalText(sim, m)}</p><div class="meter"><div class="bar"><i></i></div><span></span></div>
                    <p class="hint">${m[this.pro ? 'pro' : 'kid']}</p>`;
            }
            box.querySelector('.missionhead').addEventListener('click', e => { e.currentTarget.setAttribute('aria-expanded', box.classList.toggle('open')); });
        }
        if (!m) return;
        const [v, target, unit] = m.progress(sim);
        const u = unit === '%' ? '%' : unit ? ' ' + unit : '';
        box.querySelector('.bar i').style.width = Math.max(0, Math.min(100, v / target * 100)).toFixed(1) + '%';
        let text = `${fmt.n(Math.min(v, target), unit === 'kW' && v < 10 ? 1 : 0)}${unit === '%' ? '%' : ''} of ${target}${u}`;
        if (m.id === 'storm') {
            const day = sim.stormDays.find(d => d >= sim.day), wait = day - sim.day;
            text = sim.now.gridUp ? (day === undefined ? 'Any day now' : wait <= 0 ? 'Today!' : wait === 1 ? 'Next month' : `In ${wait} months`) : 'Happening now';
        }
        if (m.id === 'grow') text = `${sim.connectedCount} of 9`;
        setText(box.querySelector('.meter span'), text);
    }

    // ---- charts -----------------------------------------------------------------------

    chartHover(canvas, tip) {
        const set = x => { this.hoverX.set(canvas.id, x); this.drawDay(canvas, tip); };
        canvas.addEventListener('pointermove', e => set(e.offsetX));
        canvas.addEventListener('pointerdown', e => set(e.offsetX));
        canvas.addEventListener('pointerleave', () => set(null));
    }

    drawDay(canvas, tip) {
        const sim = this.game.sim, x = this.hoverX.get(canvas.id);
        const t = Charts.day(canvas, sim, x === undefined ? null : x, this.game.forecast());
        tip.hidden = !t.rows;
        if (!t.rows) return;
        tip.innerHTML = `<b>${t.time}</b>${t.rows.map(([l, v, c]) => `<span><i style="background:${c}"></i>${l}<em>${fmt.kw(v)}</em></span>`).join('')}${sim.batteries.length ? `<span>Battery level<em>${fmt.pct(t.soc)}</em></span>` : ''}`;
        this.placeTip(tip, t.x, canvas.clientWidth);
    }

    placeTip(tip, x, width) {
        const w = tip.offsetWidth, left = x > width / 2 ? x - w - 12 : x + 12;
        tip.style.left = Math.max(-6, Math.min(width - w + 6, left)) + 'px';
    }

    // ---- panel ------------------------------------------------------------------------

    toggle(name) { if (this.panel === name) this.close(); else this.open(name); }

    open(name) {
        const g = this.game;
        if (this.panel === 'sun' && name !== 'sun') g.world.sunOverride = null;
        if (name === 'sun') g.studio = { month: g.sim.month, hour: g.world.sun && g.world.sun.alt > 3 ? g.sim.hour : 10 };
        if (name !== 'inspect') g.selected = null;
        if (name !== 'build') this.build.sel = [];
        if (name === 'guide') this.lesson = null;
        this.armed = null;
        this.panel = name;
        this.refresh(true);
        if (name === 'report') g.sim.learn('money');
        // Move the keyboard into the panel only if it is already in use.
        if (document.activeElement && document.activeElement.matches('#dock button:focus-visible')) $('panelClose').focus();
    }

    close() {
        const g = this.game;
        if (this.panel === 'sun') g.world.sunOverride = null;
        this.panel = null;
        this.current = null;
        this.build.sel = [];
        g.selected = null;
        $('panel').hidden = true;
        this.layout();
        g.updateOverlay();
    }

    refresh(fresh) {
        const g = this.game;
        if (!this.panel) { g.updateOverlay(); return; }
        const p = Panels[this.panel](this);
        if (!p) { this.close(); return; }
        const body = $('panelBody'), foot = $('panelFoot'), top = fresh ? 0 : body.scrollTop;
        const had = document.activeElement, inside = had && $('panel').contains(had);
        const key = inside && (had.id ? '#' + had.id : had.dataset.v && had.parentElement.id ? `#${had.parentElement.id} [data-v="${had.dataset.v}"]` : null);
        this.current = p;
        $('panelTitle').textContent = p.title;
        body.innerHTML = p.html;
        foot.innerHTML = p.foot || '';
        foot.hidden = !p.foot;
        $('panel').hidden = false;
        if (p.bind) p.bind(body);
        if (p.tick) p.tick(body);
        body.scrollTop = top;
        const again = key && $('panel').querySelector(key);
        if (again) again.focus({ preventScroll: true });
        this.layout();
        g.updateOverlay();
    }

    // Keep the town centred in whatever space the cards leave free.
    layout() {
        const g = this.game, open = !!this.panel, W = innerWidth, H = innerHeight;
        $('hud').classList.toggle('sheet-open', open);
        document.querySelectorAll('#dock button').forEach(b => b.setAttribute('aria-pressed', b.dataset.panel === this.panel));
        if (!g.world) return;
        let l = 0, r = W, t = 60, b = H - 80;
        if (g.mode === 'title') {
            const box = document.querySelector('.intro');
            const q = box ? box.getBoundingClientRect() : { right: 0, top: H };
            if (W > 900) { l = q.right; t = 0; b = H; } else { t = 0; b = Math.max(H * 0.3, q.top); }
        } else if (this.narrow) {
            t = 110; b = open ? $('panel').getBoundingClientRect().top : H - 62;
        } else {
            l = this.sideways ? 0 : $('side').getBoundingClientRect().right;
            if (open) r = $('panel').getBoundingClientRect().left;
        }
        g.world.camera.shiftGoal = [((l + r) / 2 / W) * 2 - 1, 1 - ((t + b) / 2 / H) * 2];
    }

    // ---- toasts -----------------------------------------------------------------------

    // { icon, text, bad, action: [label, fn], hold: seconds or true, key }
    toast(t) {
        const box = $('toasts');
        if (t.key) box.querySelectorAll(`[data-key="${t.key}"]`).forEach(x => x.remove());
        const el = document.createElement('div');
        el.className = 'toast' + (t.bad ? ' bad' : '');
        if (t.key) el.dataset.key = t.key;
        el.innerHTML = `${icon(t.icon || 'bolt')}<span class="grow">${t.text}</span>`;
        (t.actions || []).forEach(([label, fn, go]) => {
            const b = document.createElement('button');
            b.className = 'btn' + (go ? ' go' : '');
            b.textContent = label;
            b.addEventListener('click', () => { el.remove(); if (fn) fn(); });
            el.appendChild(b);
        });
        box.appendChild(el);
        while (box.children.length > (this.narrow || this.sideways ? 2 : 3)) (box.querySelector('.toast:not([data-hold])') || box.firstChild).remove();
        if (t.hold === true) el.dataset.hold = '1';
        else setTimeout(() => el.remove(), (t.hold || 5) * 1000);
        return el;
    }

    dropToast(key) { $('toasts').querySelectorAll(`[data-key="${key}"]`).forEach(x => x.remove()); }

    popMoney(v) {
        const el = $('moneyPop');
        el.textContent = (v >= 0 ? '+' : '') + fmt.money(v);
        el.className = v >= 0 ? 'up' : 'down';
        void el.offsetWidth; // restart the animation
        el.classList.add('show');
    }

    // ---- dialogs ----------------------------------------------------------------------

    // One at a time; the game waits while any is open. onClose runs however it was closed.
    dialog(html, bind, onClose) {
        this.dialogs.push({ html, bind, onClose });
        if (this.dialogs.length === 1) this.nextDialog();
    }

    clearDialogs() {
        this.dialogs.length = 0;
        if ($('dialog').open) $('dialog').close();
    }

    get busy() { return this.dialogs.length > 0; }

    nextDialog() {
        const d = this.dialogs[0], el = $('dialog');
        if (!d) return;
        el.innerHTML = `<div class="sheet">${d.html}</div>`;
        if (d.bind) d.bind(el);
        el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => el.close()));
        if (el.showModal) el.showModal(); else el.setAttribute('open', '');
        el.scrollTop = 0;
    }

    dialogClosed() {
        const d = this.dialogs.shift();
        if (d && d.onClose) d.onClose();
        this.nextDialog();
    }

    welcome() {
        const g = this.game, sim = g.sim, touch = matchMedia('(pointer: coarse)').matches;
        const row = (i, a, b) => `<li class="item">${icon(i)}<span class="grow"><b>${a}</b><small>${b}</small></span></li>`;
        this.dialog(`<h2>Welcome to ${sim.site.name}</h2>
            <p>${this.pro ? sim.site.pro : sim.site.kid}</p>
            <ul class="list">${row('build', this.pro ? `${fmt.money(sim.money)} to start` : 'Build solar panels', this.pro ? 'Site arrays with the yield map, then earn from member bills' : 'Bright yellow spots catch the most sun')}
            ${row('clock', 'One day here is a whole month', 'Twelve days make a year, so watch the seasons turn')}
            ${row('camera', touch ? 'Drag to move, two fingers to turn and zoom' : 'Drag to move, right-drag to turn, wheel to zoom', touch ? 'Tap anything to look inside' : 'Click anything to look inside')}</ul>
            <button class="btn go wide" data-close autofocus>Start building</button>`, null, () => this.open('build'));
    }

    missionDone(m, next, reward) {
        const g = this.game, sim = g.sim, q = m.quiz;
        let answered = false;
        this.dialog(`<div class="hero">${icon('star')}<div><h2>${m.title[this.pro ? 'pro' : 'kid']}: done!</h2><span class="reward">+${fmt.money(reward)}</span></div></div>
            <p>${this.pro ? CONCEPTS[m.concept].pro : CONCEPTS[m.concept].kid}</p>
            <div><h3>Bonus question for $5,000</h3><p style="margin:6px 0 10px">${q.q}</p>
            <div class="answers">${q.a.map((a, i) => `<button class="btn" data-a="${i}">${a}</button>`).join('')}</div><p class="tipbox" id="why" role="status" hidden></p></div>
            <button class="btn wide" data-close id="onward">${next ? 'Skip to the next goal' : 'Finish'}</button>`, el => {
            el.querySelector('.answers').addEventListener('click', e => {
                const b = e.target.closest('button');
                if (!b || answered) return;
                answered = true;
                const ok = Number(b.dataset.a) === q.right;
                el.querySelectorAll('.answers button').forEach((x, i) => { x.disabled = true; if (i === q.right) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); });
                const why = el.querySelector('#why');
                why.hidden = false;
                why.innerHTML = `<b>${ok ? 'Correct, $5,000 added.' : 'Not quite.'}</b> ${q.why}`;
                if (ok) { sim.money += 5000; g.sound.play('coin'); } else g.sound.play('no');
                const on = el.querySelector('#onward');
                on.classList.add('go');
                on.textContent = next ? `Next: ${next.title[this.pro ? 'pro' : 'kid']}` : 'Finish';
                on.focus({ preventScroll: true });
                on.scrollIntoView({ block: 'nearest' });
            });
        }, next ? null : () => this.finale());
    }

    finale() {
        const sim = this.game.sim, r = sim.recent(12);
        const saved = sim.history.reduce((s, x) => s + x.savings, 0), co2 = sim.missions.data.co2 || 0;
        this.dialog(`<div class="hero">${icon('sun')}<h2>${sim.site.name} runs on sunshine</h2></div>
            <p>In ${sim.history.length} months you turned a town that bought every kilowatt-hour into one that makes as much solar as it uses.</p>
            ${facts([['Solar built', fmt.kw(sim.solarCapacity)], ['Storage', fmt.kwh(sim.batteryCapacity)], ['Bills saved', fmt.money(saved)], ['CO₂ avoided', `${fmt.n(co2 / 1000, 0)} <small>tonnes</small>`], ['Powered locally', fmt.pct(r.cleanShare)], ['Badges', `${sim.badges.length} of ${Object.keys(BADGES).length}`]])}
            <p class="note">Next, try a site with a different sky. ${sim.siteId === 'cpt' ? 'In Vermont, winter is the hard part.' : 'In Cape Town the sun is in the north.'}</p>
            <div class="row"><button class="btn go" data-close>Keep playing</button><button class="btn" id="elsewhere">Choose another town</button></div>`,
        el => el.querySelector('#elsewhere').addEventListener('click', () => { el.close(); this.game.toTitle(); }));
    }

    stormBriefing(plan) {
        const g = this.game, sim = g.sim, need = sim.outageNeed(plan);
        const max = Math.max(need.all, need.usable, 1), crit = need.critical > 0;
        const bar = (label, v, color) => `<div><span class="lab"><span>${label}</span><b>${fmt.kwh(v)}</b></span><div class="bar"><i style="width:${(v / max * 100).toFixed(0)}%;background:${color}"></i></div></div>`;
        const ok = need.usable >= need.critical;
        const goalAll = sim.siteId === 'cpt';
        const short = (goalAll ? need.all : need.critical) - need.usable;
        this.dialog(`<div class="hero">${icon('storm')}<h2>${plan.outage.name} next month</h2></div>
            <p>The grid will be out for about ${fmt.hours(need.hours)}, starting around ${fmt.clock(Math.round(plan.outage.start))}. ${goalAll ? 'It repeats on several days.' : 'Heavy cloud will cut your solar.'}</p>
            <div class="need">${crit ? bar(this.pro ? 'Critical load' : 'Clinic and other “First” buildings need', need.critical, 'var(--bad)') : ''}${bar(this.pro ? 'Whole connected load' : 'Everyone together needs', need.all, '#6f8378')}${bar(this.pro ? 'Usable storage when full' : 'Your full batteries hold', need.usable, 'var(--battery)')}</div>
            <p class="tipbox">${!sim.batteries.length ? 'You have no battery yet. Solar alone switches off in a blackout, so build one today.' : short > 0 ? `You are about ${fmt.kwh(short)} short before counting any sun. Add storage, or ask people to save power during the outage.` : ok && !goalAll ? 'Enough for the critical buildings, if you start full.' : 'Your storage covers it, if you start full.'}</p>
            <div class="row">${sim.batteries.length ? '<button class="btn go" id="ready">Get storm ready</button>' : '<button class="btn go" id="buyBattery">Build a battery</button>'}<button class="btn" data-close>Keep my plan</button></div>`,
        el => {
            const a = el.querySelector('#ready'), b = el.querySelector('#buyBattery');
            if (a) a.addEventListener('click', () => { g.stormReady(); el.close(); });
            if (b) b.addEventListener('click', () => { this.build.tool = 'battery'; el.close(); this.open('build'); });
        });
        g.sound.play('alarm');
    }

    stormFailed(hours) {
        const g = this.game, sim = g.sim, all = sim.siteId === 'cpt';
        this.dialog(`<div class="hero">${icon('wrench')}<h2>So close</h2></div>
            <p>${all ? 'Some buildings were' : 'The clinic was'} dark for ${fmt.hours(Math.max(0.5, hours))}. Another outage is due in 2 months, so there is time to get ready.</p>
            <ul class="list">${[['battery', 'Add storage', 'More kWh means more hours'], ['control', 'Switch to Storm ready', 'It fills the batteries before the outage'], ['heart', 'Choose who comes first', 'Put less important buildings Last in Control'], ['leaf', 'Ask people to save power', 'The button appears in Control during an outage']].map(([i, a, b]) => `<li class="item">${icon(i)}<span class="grow"><b>${a}</b><small>${b}</small></span></li>`).join('')}</ul>
            <button class="btn go wide" data-close>Get ready</button>`, null);
    }

    // ---- labels pinned to the 3D world ---------------------------------------------------

    drawLabels(items) {
        const root = $('labels'), w = this.game.world;
        while (this.labelPool.length < items.length) { const d = document.createElement('div'); root.appendChild(d); this.labelPool.push(d); }
        this.labelPool.forEach((el, i) => {
            const it = items[i], at = it && w.toScreen(it.at);
            if (!at) { if (!el.hidden) el.hidden = true; return; }
            if (el.hidden) el.hidden = false;
            const cls = it.cls || '';
            if (el.className !== cls) el.className = cls;
            if (el.dataset.text !== it.text) { el.dataset.text = it.text; el.innerHTML = it.text; el.dataset.w = ''; }
            el.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`;
        });
    }

    // ---- title screen ----------------------------------------------------------------------

    title() {
        const g = this.game, s = g.settings, saved = g.peek();
        const el = $('title');
        const max = Math.max(...Object.values(SITES).flatMap(x => x.ghi));
        el.innerHTML = `<div class="intro">
            <div><h1>Solar Microgrid</h1><p class="lead">Power a town with sunshine, one real sun angle at a time.</p></div>
            <div class="sites" role="group" aria-label="Choose a town">${Object.values(SITES).map(x => `<button class="site" data-site="${x.id}" aria-pressed="${x.id === g.sim.siteId}"><b>${x.name}</b><span>${x.region}. ${x.tag}</span><div class="spark" aria-hidden="true">${x.ghi.map(v => `<i style="height:${(v / max * 100).toFixed(0)}%"></i>`).join('')}</div></button>`).join('')}</div>
            <div class="who">${seg('who', [['kid', 'Explorer, for curious kids'], ['pro', 'Pro, with real units']], s.view)}<p class="note">Same simulation, two ways to read it. Switch any time.</p></div>
            <div class="start">${saved ? `<button class="btn go" id="continue">Continue in ${SITES[saved.siteId].name}</button><button class="btn" id="new">New town</button>` : '<button class="btn go" id="new">Start</button>'}<button class="btn" id="sandbox">Sandbox</button></div>
            <p class="note credit">Climate data: NASA POWER. Bars show sunlight from January to December.</p></div>`;
        el.querySelector('.sites').addEventListener('click', e => {
            const b = e.target.closest('button');
            if (!b || b.dataset.site === g.sim.siteId) return;
            g.sound.start(); g.sound.play('tap');
            el.querySelectorAll('.site').forEach(x => x.setAttribute('aria-pressed', x === b));
            g.demo(b.dataset.site);
        });
        onSeg(el, 'who', v => { g.set('view', v); el.querySelectorAll('#who button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); });
        const begin = sandbox => {
            const go = () => { el.querySelectorAll('.start button').forEach(b => { b.disabled = true; }); g.start(g.sim.siteId, sandbox); };
            if (!saved) return go();
            this.dialog(`<h2>Start a new town?</h2><p>Your saved town in ${SITES[saved.siteId].name} will be replaced.</p><div class="row"><button class="btn go" id="yes">Start new</button><button class="btn" data-close>Go back</button></div>`,
                d => d.querySelector('#yes').addEventListener('click', () => { d.close(); go(); }));
        };
        el.querySelector('#new').addEventListener('click', () => begin(false));
        el.querySelector('#sandbox').addEventListener('click', () => begin(true));
        if (saved) el.querySelector('#continue').addEventListener('click', () => g.resume());
        el.hidden = false;
        $('hud').hidden = true;
        this.layout();
    }

    showHud() {
        $('title').hidden = true;
        $('title').innerHTML = '';
        $('hud').hidden = false;
        $('toasts').innerHTML = '';
        this.missionKey = null;
        this.fresh.clear();
        this.panel = null;
        $('panel').hidden = true;
        this.build = { tool: 'solar', sel: [], design: this.game.sim.town.defaultDesign(this.game.sim.town.byId.g00), battery: 'cabinet' };
        this.showSpeed();
        this.layout();
    }

    pickSpeed(v) {
        const g = this.game, order = [1, 3, 8];
        if (v === 0) g.setSpeed(g.speed ? 0 : g.lastSpeed);
        else g.setSpeed(innerWidth <= 520 && g.speed === v ? order[(order.indexOf(v) + 1) % 3] : v);
    }

    showSpeed() {
        document.querySelectorAll('#speeds button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.speed) === this.game.speed));
        document.querySelectorAll('#speeds button').forEach(b => b.classList.toggle('now', Number(b.dataset.speed) === (this.game.speed || this.game.lastSpeed)));
        document.body.classList.toggle('paused', this.game.speed === 0);
    }

    showView() {
        document.querySelectorAll('#viewMode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === this.game.settings.view));
        this.missionKey = null;
    }

    copy(text, button) {
        const label = button.textContent;
        const done = ok => {
            button.textContent = ok ? 'Copied. Paste it into a spreadsheet' : 'Copying is blocked in this browser';
            setTimeout(() => { button.textContent = label; }, 2600);
        };
        const old = () => {
            const t = document.createElement('textarea');
            t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
            document.body.appendChild(t); t.select();
            let ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { /* reported below */ }
            t.remove();
            done(ok);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), old); else old();
    }

    fail(message) {
        document.body.innerHTML = `<main id="title"><div class="intro"><h1>Solar Microgrid</h1><p class="lead">${message}</p></div></main>`;
    }
}

Object.assign(window, { UI, $, setText });
