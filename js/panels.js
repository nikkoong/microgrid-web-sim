// Contents of the side panel. Each entry returns { title, html, foot, bind(root), tick(root) }.

const fmt = {
    money: v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US'),
    n: (v, d = 0) => (Number.isFinite(v) ? v : 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }),
    kw: v => fmt.n(v, Math.abs(v) < 9.95 ? 1 : 0) + ' kW',
    kwh: v => Math.abs(v) >= 100000 ? fmt.n(v / 1000, 0) + ' MWh' : Math.abs(v) >= 10000 ? fmt.n(v / 1000, 1) + ' MWh' : fmt.n(v, Math.abs(v) < 9.95 ? 1 : 0) + ' kWh',
    pct: v => fmt.n(v * 100, 0) + '%',
    clock(h) { const m = Math.floor(((h % 24) + 24) % 24 * 60 + 0.001); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; },
    hours: v => { const r = Math.round(v * 2) / 2; return `${fmt.n(r, r % 1 ? 1 : 0)} hour${r === 1 ? '' : 's'}`; }
};

const HOME_KWH_YEAR = 9000; // for "powers about N homes"

const seg = (id, options, value) => `<div class="seg" id="${id}" role="group">${options.map(([v, l]) => `<button data-v="${v}" aria-pressed="${String(v) === String(value)}">${l}</button>`).join('')}</div>`;
const facts = rows => `<dl class="facts">${rows.filter(Boolean).map(([t, d, id]) => `<div><dt>${t}</dt><dd${id ? ` id="${id}"` : ''}>${d}</dd></div>`).join('')}</dl>`;
const onSeg = (root, id, fn) => { const el = root.querySelector('#' + id); if (el) el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) fn(b.dataset.v); }); };

// Where an array's potential went, from ideal output down to usable AC.
function lossList(l, pro) {
    if (!(l.nominal > 0)) return '<p class="note">No sun has reached these panels yet.</p>';
    const names = pro
        ? [['shade', 'Shading'], ['angle', 'Incidence angle'], ['dirt', 'Soiling, snow'], ['heat', 'Temperature'], ['fixed', 'Wiring, mismatch'], ['inverter', 'Inverter'], ['clip', 'Clipping']]
        : [['shade', 'Shadows'], ['angle', 'Low-angle sun'], ['dirt', 'Dirt and snow'], ['heat', 'Heat'], ['fixed', 'Wires'], ['inverter', 'DC to AC'], ['clip', 'Inverter full']];
    let at = l.nominal;
    const pct = v => v / l.nominal * 100;
    // The y scale starts at 0; losses hang from the running total.
    const rows = [`<li class="total"><span>${pro ? 'Ideal output' : 'Perfect panels'}</span><span class="track"><i style="left:0;width:100%"></i></span><em>100%</em></li>`];
    names.forEach(([k, name]) => {
        const v = Math.max(0, l[k]);
        at -= l[k];
        rows.push(`<li><span>${name}</span><span class="track"><i style="left:${Math.max(0, pct(at)).toFixed(1)}%;width:${Math.max(0.6, pct(v)).toFixed(1)}%"></i></span><em>${Math.abs(pct(l[k])) < 0.05 ? '0' : (l[k] < 0 ? '+' : '−') + Math.abs(pct(l[k])).toFixed(1)}%</em></li>`);
    });
    rows.push(`<li class="total"><span>${pro ? 'Performance ratio' : 'What you get'}</span><span class="track"><i style="left:0;width:${pct(l.ac).toFixed(1)}%"></i></span><em>${pct(l.ac).toFixed(0)}%</em></li>`);
    return `<ul class="loss">${rows.join('')}</ul>`;
}

const Panels = {
    // ---- build ----------------------------------------------------------------------

    build(ui) {
        const { sim } = ui.game, b = ui.build, pro = ui.pro;
        const tabs = seg('buildTool', [['solar', 'Solar'], ['battery', 'Battery'], ['connect', 'Members']], b.tool);
        const body = { solar: Panels.buildSolar, battery: Panels.buildBattery, connect: Panels.buildConnect }[b.tool](ui, sim, b, pro);
        return {
            title: 'Build', html: tabs + body.html, foot: body.foot,
            bind(root) {
                onSeg(root, 'buildTool', v => { b.tool = v; b.sel = []; ui.game.sound.play('tap'); ui.refresh(); });
                body.bind(root);
            }
        };
    },

    buildSolar(ui, sim, b, pro) {
        const spots = b.sel.map(id => sim.town.byId[id]);
        if (!spots.length) {
            const best = ui.game.bestSpots(5);
            return {
                html: `<p>${pro ? 'Pick a surface. Colour is modelled annual yield per kW, shading included.' : 'Pick a glowing spot. Yellow ones catch the most sun in a year!'}</p>
                    <div><div class="ramp"></div><div class="rampends"><span>${pro ? `${fmt.n(ui.game.yieldRange[0])} kWh/kW` : 'Less sun'}</span><span>${pro ? `${fmt.n(ui.game.yieldRange[1])} kWh/kW a year` : 'Most sun'}</span></div></div>
                    <h3>${pro ? 'Best yield still open' : 'Great spots to try'}</h3>
                    <div class="list">${best.map(({ spot, e }) => `<button class="item" data-spot="${spot.id}">${icon(spot.kind === 'ground' ? 'sun' : 'home')}<span class="grow">${spot.name}<small>${fmt.n(e.kw, 1)} kW · ${pro ? fmt.pct(e.access) + ' solar access' : 'enough for ' + Panels.homes(e.kwh)}</small></span><span class="val">${fmt.money(e.cost)}</span></button>`).join('') || '<p class="note">Measuring the sun on every roof…</p>'}</div>`,
                bind(root) { root.querySelectorAll('[data-spot]').forEach(x => x.addEventListener('click', () => ui.game.selectSpot(x.dataset.spot, true))); }
            };
        }
        const ground = spots[0].kind === 'ground', d = b.design;
        const eq = sim.town.equatorAz;
        const facing = az => ({ 0: 'north', 45: 'northeast', 90: 'east', 135: 'southeast', 180: 'south', 225: 'southwest', 270: 'west', 315: 'northwest' })[((az % 360) + 360) % 360] || `${((az % 360) + 360) % 360}°`;
        const offset = ((d.az - eq + 540) % 360) - 180;
        return {
            html: `<div class="cardhead"><h3>${spots.length > 1 ? `${spots.length} field plots` : spots[0].name}</h3><button class="ghost btn" id="clearSel">Clear</button></div>
                <div id="designNumbers">${Panels.designNumbers(ui)}</div>
                ${ground ? `${seg('mount', [['fixed', 'Fixed'], ['tracker', pro ? 'Single-axis tracker' : 'Sun tracker']], d.mount)}
                    ${d.mount === 'fixed' ? `<div class="field"><label for="tilt">${pro ? 'Tilt' : 'Lean'} <output id="tiltOut">${d.tilt}°</output></label><input type="range" id="tilt" min="0" max="60" step="5" value="${d.tilt}"></div>
                    <div class="field"><label for="facing">Facing <output id="facingOut">${facing(d.az)}</output></label><input type="range" id="facing" min="-90" max="90" step="15" value="${offset}"></div>` : `<p class="tipbox">${pro ? 'Rotates ±60° about a north–south axis and backtracks at low sun.' : 'These turn all day to follow the sun, like sunflowers.'}</p>`}
                    <p class="note">Tap more field plots to build them together.</p>` : `<p class="tipbox">${pro ? `Tilt ${spots[0].tilt}°, azimuth ${spots[0].az}°, set by the ${spots[0].kind === 'roof' ? 'roof' : 'racking'}.` : `This one leans ${spots[0].tilt}° and faces ${facing(spots[0].az)}.`}</p>`}
                <label class="check"><input type="checkbox" id="premium" ${d.module === 'premium' ? 'checked' : ''}><span><b>${pro ? 'TOPCon modules' : 'Premium panels'}</b><small class="note"><br>${pro ? '22.8% efficient, −0.29%/°C, +$0.22/W' : 'Squeeze in more power and handle heat better'}</small></span></label>
                <label class="check"><input type="checkbox" id="optimizers" ${d.optimizers ? 'checked' : ''}><span><b>${pro ? 'Module-level optimizers' : 'Shade helpers'}</b><small class="note"><br>${pro ? 'Limits mismatch from partial shade, +$0.12/W' : 'One shaded panel no longer slows its friends'}</small></span></label>
                ${pro ? `<div class="field"><span class="lab">DC/AC ratio</span>${seg('ratio', [[1, '1.0'], [1.2, '1.2'], [1.4, '1.4'], [1.6, '1.6']], d.ratio)}</div>` : ''}`,
            foot: `<button class="btn go wide" id="buildGo"></button>`,
            bind(root) {
                const g = ui.game;
                const update = () => { root.querySelector('#designNumbers').innerHTML = Panels.designNumbers(ui); Panels.buildButton(ui); };
                root.querySelector('#clearSel').addEventListener('click', () => { b.sel = []; ui.refresh(); });
                onSeg(root, 'mount', v => { d.mount = v; ui.refresh(); });
                onSeg(root, 'ratio', v => { d.ratio = Number(v); ui.refresh(); });
                const on = (id, ev, fn) => { const e = root.querySelector('#' + id); if (e) e.addEventListener(ev, () => fn(e)); };
                on('tilt', 'input', e => { d.tilt = Number(e.value); root.querySelector('#tiltOut').textContent = d.tilt + '°'; update(); g.updateGhost(); });
                on('facing', 'input', e => { d.az = (eq + Number(e.value) + 360) % 360; root.querySelector('#facingOut').textContent = facing(d.az); update(); g.updateGhost(); });
                on('premium', 'change', e => { d.module = e.checked ? 'premium' : 'standard'; update(); });
                on('optimizers', 'change', e => { d.optimizers = e.checked; update(); });
                document.getElementById('buildGo').addEventListener('click', () => g.buildSelection());
                Panels.buildButton(ui);
            }
        };
    },

    homes(kwh) { const n = kwh / HOME_KWH_YEAR; return n < 1.5 ? (n < 0.75 ? 'part of a home' : 'about 1 home') : `about ${Math.round(n)} homes`; },

    designNumbers(ui) {
        const t = ui.game.designTotal(), pro = ui.pro, tariff = ui.game.sim.site.tariff;
        const value = 0.7 * tariff.off + 0.1 * tariff.peak + 0.2 * tariff.exp;
        const years = t.cost / (t.kwh * value);
        return facts(pro
            ? [['Size', `${fmt.n(t.kw, 1)} <small>kW DC</small>`], ['Annual yield', `${fmt.n(t.kwh)} <small>kWh</small>`], ['Specific yield', `${fmt.n(t.specific)} <small>kWh/kW</small>`],
                ['Solar access', fmt.pct(t.access)], ['Installed cost', `$${fmt.n(t.cost / t.kw / 1000, 2)} <small>/W</small>`], ['Simple payback', `${fmt.n(years, 1)} <small>years</small>`]]
            : [['Top power', fmt.kw(t.kw)], ['Powers', Panels.homes(t.kwh)], ['Sunny score', `${fmt.n(Math.min(1, t.specific / ui.game.yieldRange[1]) * 10, 1)} <small>/ 10</small>`], ['Shadows', t.access > 0.96 ? 'None' : t.access > 0.88 ? 'A little' : t.access > 0.75 ? 'Some' : 'Lots!']]);
    },

    buildButton(ui) {
        const go = document.getElementById('buildGo');
        if (!go) return;
        const cost = ui.game.designTotal().cost, short = cost - ui.game.sim.money;
        go.disabled = short > 0;
        go.textContent = short > 0 ? `Need ${fmt.money(short)} more` : `Build for ${fmt.money(cost)}`;
    },

    buildBattery(ui, sim, b, pro) {
        const free = sim.town.spots.filter(s => s.kind === 'pad' && !sim.occupant(s.id));
        const need = sim.now.demand > 0.1 ? sim.now.demand : 20;
        return {
            html: `<p>${pro ? 'Lithium iron phosphate, 90% AC round trip, with grid-forming inverters so the town can island.' : 'Batteries save sunshine for later. They also let the town run by itself in a blackout.'}</p>
                <div class="list" id="batteryType">${Object.entries(BATTERIES).map(([k, x]) => `<button class="item" data-v="${k}" aria-pressed="${b.battery === k}">${icon('battery')}<span class="grow">${x.name}<small>${x.kwh} kWh, ${x.kw} kW${pro ? ` · $${fmt.n(x.cost / x.kwh)}/kWh` : ` · runs the town about ${fmt.hours(x.kwh * 0.9 / need)}`}</small></span><span class="val">${fmt.money(x.cost)}</span></button>`).join('')}</div>
                <p class="note">${free.length ? `${free.length} of ${PADS.length} pads free, next to the control hub. Tap one, or use the button.` : 'Every pad is full. Remove a cabinet to fit a container.'}</p>`,
            foot: `<button class="btn go wide" id="batteryGo"></button>`,
            bind(root) {
                root.querySelector('#batteryType').addEventListener('click', e => { const x = e.target.closest('button'); if (x) { b.battery = x.dataset.v; ui.refresh(); } });
                const go = document.getElementById('batteryGo'), cost = BATTERIES[b.battery].cost, short = cost - sim.money;
                go.disabled = short > 0 || !free.length;
                go.textContent = !free.length ? 'No free pads' : short > 0 ? `Need ${fmt.money(short)} more` : `Build for ${fmt.money(cost)}`;
                go.addEventListener('click', () => ui.game.placeBattery(free[0].id));
            }
        };
    },

    buildConnect(ui, sim, b, pro) {
        const out = sim.buildings.filter(x => !x.connected);
        return {
            html: `<p>${pro ? 'Members pay the co-op rate for energy served. Each one adds load and revenue.' : 'Invite neighbours to join! What they pay for power buys more panels.'}</p>
                <div class="list">${out.map(x => {
                    const s = BUILDINGS.find(y => y.id === x.id);
                    return `<button class="item" data-id="${x.id}" ${sim.money < s.connect ? 'disabled' : ''}>${icon('plug')}<span class="grow">${s.name}<small>about ${fmt.n(s.kwh)} kWh a day${pro ? `, ${fmt.pct(s.flex)} flexible` : ''}</small></span><span class="val">${fmt.money(s.connect)}</span></button>`;
                }).join('') || '<p class="tipbox">Everyone in town is connected.</p>'}</div>`,
            bind(root) { root.querySelectorAll('[data-id]').forEach(x => x.addEventListener('click', () => ui.game.connect(x.dataset.id))); }
        };
    },

    // ---- control --------------------------------------------------------------------

    control(ui) {
        const sim = ui.game.sim, pro = ui.pro, t = sim.site.tariff;
        const next = sim.planFor(sim.day + 1), nextMonth = MONTHS[(sim.month + 1) % 12];
        const say = {
            self: pro ? 'Discharge whenever load exceeds solar, down to the reserve.' : 'Use sunshine first, then the battery, then the big grid.',
            peak: pro ? `Hold charge for the ${t.peakFrom}:00 to ${t.peakTo}:00 window.` : 'Save the battery for busy, pricey evenings.',
            backup: pro ? 'Charge to 100% from solar and grid (C/10), then hold.' : 'Fill up and hold on to it, ready for a blackout.'
        }[sim.strategy];
        const outage = !sim.now.gridUp;
        const linked = sim.buildings.filter(b => b.connected);
        const dirt = sim.arrays.length ? sim.arrays.reduce((s, a) => s + a.soiling * a.kw, 0) / sim.solarCapacity : 0;
        const snow = sim.arrays.some(a => a.snow > 0.2);
        return {
            title: 'Control room',
            html: `${next.outage ? `<div class="warn"><b>${next.outage.name} expected in ${nextMonth}</b><br>${fmt.hours(next.outage.end - next.outage.start)} without the grid.</div>` : ''}
                ${outage || (sim.plan.vpp && sim.plan.vpp.accepted) ? `<label class="check tipbox"><input type="checkbox" id="saver" ${sim.saver ? 'checked' : ''}><span><b>Ask the town to save power</b><small class="note"><br>${pro ? 'Cuts non-critical load by roughly a third during the event.' : 'Lights off, thermostats down. Everybody helps!'}</small></span></label>` : ''}
                <div class="field"><span class="lab">Battery plan</span>${seg('strategy', [['self', 'Sun first'], ['peak', 'Peak saver'], ['backup', 'Storm ready']], sim.strategy)}<p class="note">${say}${sim.batteries.length ? '' : ' Build a battery to use this.'}</p></div>
                <div class="field"><label for="reserve">${pro ? 'Backup reserve' : 'Always keep'} <output id="reserveOut">${fmt.pct(sim.reserve)}</output></label><input type="range" id="reserve" min="5" max="90" step="5" value="${Math.round(sim.reserve * 100)}"></div>
                <div class="field"><span class="lab">${pro ? 'Flexible load (EVs, hot water, pumps)' : 'Car charging and hot water'}</span>${seg('flex', [['evening', pro ? 'Unmanaged' : 'Whenever'], ['solar', 'Sunny hours']], sim.flex)}</div>
                <h3>${pro ? 'Outage priority' : 'Who gets power first in a blackout?'}</h3>
                <div class="list">${linked.map(b => `<div class="item"><span class="grow">${BUILDINGS.find(x => x.id === b.id).name}</span><div class="seg" data-prio="${b.id}" role="group" aria-label="Priority">${[[2, 'First'], [1, 'Next'], [0, 'Last']].map(([v, l]) => `<button data-v="${v}" aria-pressed="${b.prio === v}">${l}</button>`).join('')}</div></div>`).join('')}</div>
                <h3>Upkeep</h3>
                <button class="item" id="wash" ${!sim.arrays.length || sim.money < sim.washCost() ? 'disabled' : ''}>${icon(snow ? 'snow' : 'drop')}<span class="grow">${snow ? 'Clear snow and wash' : 'Wash all panels'}<small>${sim.arrays.length ? `Dirt is costing ${fmt.n(dirt * 100, 1)}%` : 'No panels yet'}</small></span><span class="val">${fmt.money(sim.washCost())}</span></button>`,
            bind(root) {
                onSeg(root, 'strategy', v => { sim.strategy = v; sim.autoRestore = null; ui.game.sound.play('tap'); ui.refresh(); });
                onSeg(root, 'flex', v => { sim.flex = v; if (v === 'solar') sim.learn('flex'); ui.game.sound.play('tap'); ui.refresh(); });
                const r = root.querySelector('#reserve');
                r.addEventListener('input', () => { sim.reserve = Number(r.value) / 100; root.querySelector('#reserveOut').textContent = fmt.pct(sim.reserve); });
                const s = root.querySelector('#saver');
                if (s) s.addEventListener('change', () => { sim.saver = s.checked; });
                root.querySelectorAll('[data-prio]').forEach(el => el.addEventListener('click', e => {
                    const b = e.target.closest('button');
                    if (!b) return;
                    sim.buildings.find(x => x.id === el.dataset.prio).prio = Number(b.dataset.v);
                    ui.refresh();
                }));
                root.querySelector('#wash').addEventListener('click', () => {
                    const res = sim.wash();
                    if (res.ok) { ui.game.sound.play('card'); ui.toast({ icon: 'drop', text: 'Panels are sparkling clean.' }); }
                    ui.refresh();
                });
            }
        };
    },

    // ---- report ---------------------------------------------------------------------

    report(ui) {
        const sim = ui.game.sim, pro = ui.pro, r = sim.recent(12), m = sim.lastMonth || sim.history[sim.history.length - 1];
        if (!m) {
            return { title: 'Report', html: `<p>${pro ? 'Your first statement arrives at the end of the month.' : 'Play until midnight to finish your first month. Then your scores show up here!'}</p><p class="tipbox">Each day you play stands for one whole month, so a year takes 12 days.</p>`, bind() {} };
        }
        const lcoe = sim.levelisedCost();
        const cars = r.co2 / (4600 * r.months / 12);
        const kpis = pro
            ? [['Self-sufficiency', fmt.pct(r.cleanShare)], ['Self-consumption', fmt.pct(r.selfUse)], ['Solar / load', fmt.pct(r.balance)], ['Performance ratio', r.performance ? fmt.n(r.performance, 2) : '–'],
                ['Fleet LCOE', lcoe ? `$${fmt.n(lcoe, 3)} <small>/kWh</small>` : '–'], ['Simple payback', r.payback ? `${fmt.n(r.payback, 1)} <small>years</small>` : '–'],
                ['Outage load served', r.resilience === null ? 'No outages' : fmt.pct(r.resilience)], ['CO₂ avoided', `${fmt.n(r.co2 / 1000, 1)} <small>t</small>`]]
            : [['Powered by our sun', fmt.pct(r.cleanShare)], ['Saved so far', fmt.money(sim.history.reduce((s, x) => s + x.savings, 0))],
                ['Lights on in blackouts', r.resilience === null ? 'None yet' : fmt.pct(r.resilience)], ['Like parking', `${fmt.n(cars, cars < 9.95 ? 1 : 0)} <small>cars all year</small>`]];
        const line = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${fmt.money(v)}</td></tr>`;
        const label = `${MONTHS[m.month]}, year ${m.year}`;
        return {
            title: 'Report',
            html: `<p class="note">${r.months < 12 ? (r.months === 1 ? 'First month' : `First ${r.months} months`) : 'Last 12 months'}</p>${facts(kpis)}
                <div><h3>Energy by month, kWh</h3><div class="legend" style="margin:6px 0"><span><i class="k-solar"></i>Solar used</span><span><i class="k-battery"></i>Battery</span><span><i class="k-grid"></i>Grid</span><span><i class="k-made dotted"></i>Solar made</span></div>
                <div class="chartbox"><canvas id="monthChart" style="width:100%;height:150px;display:block" role="img" aria-label="Energy by month. The same figures are in the table below."></canvas><div class="tip" id="monthTip" hidden></div></div></div>
                <div><h3>${pro ? 'Loss diagram, all arrays' : 'Where does the sunshine go?'}</h3><div style="margin-top:8px">${lossList(r.losses, pro)}</div></div>
                <div><h3>Statement, ${label}</h3><table><tbody>
                    ${line('Members paid', m.revenue)}${line('Sold to the grid', m.exportIncome)}${m.vppIncome ? line('Grid support events', m.vppIncome) : ''}
                    ${line('Bought from the grid', -m.importCost)}${line(pro ? `Demand charge (${fmt.n(m.peakImport)} kW peak)` : 'Busiest-moment fee', -m.demandCharge)}${line('Upkeep', -m.om)}${line('Net', m.net, 'sum')}</tbody></table></div>
                <details><summary>Monthly table</summary><div class="scroller"><table><thead><tr><th>Month</th><th>Solar</th><th>Load</th><th>Battery</th><th>Import</th><th>Export</th><th>Net</th></tr></thead><tbody>
                    ${sim.history.slice(-12).map(x => `<tr><td>${MONTHS[x.month].slice(0, 3)}</td><td>${fmt.n(x.solar)}</td><td>${fmt.n(x.load)}</td><td>${fmt.n(x.batteryToLoad)}</td><td>${fmt.n(x.gridToLoad + x.gridToBattery)}</td><td>${fmt.n(x.solarToGrid + x.batteryToGrid)}</td><td>${fmt.money(x.net)}</td></tr>`).join('')}</tbody></table></div></details>
                ${pro ? '<button class="btn wide" id="csv">Copy 12×24 hourly profile (CSV)</button><p class="note">One average day per month, hourly means in kW.</p>' : ''}`,
            bind(root) {
                const cv = root.querySelector('#monthChart'), tip = root.querySelector('#monthTip');
                const draw = x => {
                    const h = Charts.months(cv, sim, x);
                    tip.hidden = !h;
                    if (!h) return;
                    const q = h.row;
                    tip.innerHTML = `<b>${MONTHS[q.month]}</b>` + [['Solar used', q.solarToLoad, CHART.solar], ['Battery', q.batteryToLoad, CHART.battery], ['Grid', q.gridToLoad, CHART.grid], ['Solar made', q.solar, '#ffc233']].map(([l, v, c]) => `<span><i style="background:${c}"></i>${l}<em>${fmt.n(v)} kWh</em></span>`).join('');
                    ui.placeTip(tip, h.x, cv.clientWidth);
                };
                draw(null);
                cv.addEventListener('pointermove', e => draw(e.offsetX));
                cv.addEventListener('pointerdown', e => draw(e.offsetX));
                cv.addEventListener('pointerleave', () => draw(null));
                const csv = root.querySelector('#csv');
                if (csv) csv.addEventListener('click', () => ui.copy(Panels.csv(sim), csv));
            }
        };
    },

    csv(sim) {
        const rows = ['month,hour,solar_kw,solar_to_load_kw,battery_kw,grid_kw,load_kw,state_of_charge'];
        sim.history.slice(-12).forEach(m => m.hourly.forEach((h, i) => rows.push([MONTHS[m.month].slice(0, 3), i, ...h].join(','))));
        return rows.join('\n');
    },

    // ---- field guide ------------------------------------------------------------------

    guide(ui) {
        const sim = ui.game.sim;
        if (ui.lesson === 'model') return Panels.modelNotes(ui);
        if (ui.lesson) {
            const c = CONCEPTS[ui.lesson];
            return {
                title: c.title,
                html: `<div class="lesson">${icon(c.icon)}<p>${ui.pro ? c.pro : c.kid}</p><details><summary>${ui.pro ? 'The simple version' : 'Go deeper'}</summary><p>${ui.pro ? c.kid : c.pro}</p></details></div><button class="btn" id="back">All topics</button>`,
                bind(root) { root.querySelector('#back').addEventListener('click', () => { ui.lesson = null; ui.refresh(); }); }
            };
        }
        const ids = Object.keys(CONCEPTS);
        return {
            title: 'Field guide',
            html: `<p class="note">${sim.cards.length} of ${ids.length} found. New topics open up as things happen in your town.</p>
                <div class="guide">${ids.map(id => { const open = sim.cards.includes(id) || ui.pro; return `<button data-id="${id}" class="${ui.fresh.has(id) ? 'fresh' : ''}" ${open ? '' : 'disabled'}>${icon(open ? CONCEPTS[id].icon : 'lock')}<span>${open ? CONCEPTS[id].title : 'Not found yet'}</span></button>`; }).join('')}</div>
                <h3>Badges</h3><div class="list">${Object.entries(BADGES).map(([id, b]) => { const got = sim.badges.includes(id); return `<div class="item" style="${got ? '' : 'opacity:.65'}">${icon(got ? b.icon : 'lock')}<span class="grow">${b.title}<small>${b.text}</small></span>${got ? icon('check') : ''}</div>`; }).join('')}</div>
                <button class="btn wide" id="model">How the simulation works</button>`,
            bind(root) {
                root.querySelectorAll('[data-id]').forEach(x => x.addEventListener('click', () => { ui.lesson = x.dataset.id; ui.fresh.delete(x.dataset.id); ui.refresh(); }));
                root.querySelector('#model').addEventListener('click', () => { ui.lesson = 'model'; ui.refresh(); });
            }
        };
    },

    modelNotes(ui) {
        const s = ui.game.sim.site;
        const list = [
            ['Climate', `Monthly irradiance, temperature, rain and wind for ${s.name} come from NASA POWER climatologies. Clouds within a day are generated, then scaled so the month matches.`],
            ['Sun', 'Spencer declination and equation of time, in local standard time. Each day uses Klein’s average day for the month.'],
            ['Irradiance', 'Haurwitz clear sky, Erbs diffuse split fitted to the measured diffuse share, Hay–Davies transposition, ASHRAE incidence losses.'],
            ['Panels', 'Faiman cell temperature, linear power coefficient, 8% fixed losses, PVWatts inverter curve with clipping. Shade is ray-traced from trees, buildings and rows.'],
            ['Batteries', '90% round trip, 0.5C, fade from cycling and age. Fast transients, phase balance and fault currents are not modelled.'],
            ['Money', 'Tariffs and installed costs are illustrative round numbers, before incentives. Grants are part of the game. Each day counts as a whole month.']
        ];
        return {
            title: 'How it works',
            html: `<dl class="lesson">${list.map(([t, d]) => `<div><dt><b>${t}</b></dt><dd class="note" style="font-size:15px">${d}</dd></div>`).join('')}</dl><p class="tipbox">Good for learning and rough comparison. Use a design tool and a licensed professional for a real project.</p><button class="btn" id="back">All topics</button>`,
            bind(root) { root.querySelector('#back').addEventListener('click', () => { ui.lesson = null; ui.refresh(); }); }
        };
    },

    // ---- sun studio ---------------------------------------------------------------------

    sun(ui) {
        const g = ui.game, sim = g.sim, o = g.studio;
        const day = () => {
            let up = 0;
            for (let h = 0; h < 24; h += 1 / 12) if (Solar.sunPosition(sim.site, Solar.MONTH_DOY[o.month], h).alt > 0) up += 1 / 12;
            return up;
        };
        return {
            title: ui.pro ? 'Sun and shade study' : 'Move the sun',
            html: `<p>${ui.pro ? 'Scrub the date and time to check shading in the model. The game is paused.' : 'Slide to move the sun! Watch the shadows stretch. The game waits for you.'}</p>
                <div class="field"><label for="sunHour">Time <output id="sunHourOut"></output></label><input type="range" id="sunHour" min="4" max="21" step="0.1" value="${o.hour}"></div>
                <div class="field"><label for="sunMonth">Month <output id="sunMonthOut"></output></label><input type="range" id="sunMonth" min="0" max="11" step="1" value="${o.month}"></div>
                <div class="chartbox"><canvas id="sunChart" style="width:100%;height:180px;display:block" role="img" aria-label="Height of the sun through the day"></canvas></div>
                <div id="sunFacts"></div>`,
            bind(root) {
                const hour = root.querySelector('#sunHour'), month = root.querySelector('#sunMonth');
                const draw = () => {
                    o.hour = Number(hour.value); o.month = Number(month.value);
                    g.world.sunOverride = o;
                    root.querySelector('#sunHourOut').textContent = fmt.clock(o.hour);
                    root.querySelector('#sunMonthOut').textContent = MONTHS[o.month];
                    const s = Charts.sunPath(root.querySelector('#sunChart'), sim.site, o.month, o.hour);
                    const down = s.alt <= 0;
                    root.querySelector('#sunFacts').innerHTML = facts(ui.pro
                        ? [['Altitude', fmt.n(s.alt, 1) + '°'], ['Azimuth', fmt.n(s.az, 0) + '°'], ['Day length', fmt.n(day(), 1) + ' h'], ['Clear-sky GHI', `${fmt.n(Solar.clearSkyGHI(s.cosz))} <small>W/m²</small>`]]
                        : [['Sun is', down ? 'Below the horizon' : s.alt > 55 ? 'High up' : s.alt > 25 ? 'Halfway up' : 'Low'], ['Daylight', fmt.n(day(), 1) + ' hours']]);
                };
                hour.addEventListener('input', draw); month.addEventListener('input', draw);
                draw();
            }
        };
    },

    // ---- inspector ------------------------------------------------------------------------

    inspect(ui) {
        const g = ui.game, sim = g.sim, s = g.selected, pro = ui.pro;
        if (!s) return null;
        if (s.type === 'tree') {
            const t = sim.trees[s.id];
            return {
                title: 'Tree', html: `<p>${t.trim ? 'This tree has been trimmed. It will throw a shorter shadow.' : `About ${fmt.n(t.h, 0)} m tall. ${pro ? 'Crown reduction lowers its shading on nearby arrays.' : 'Trees are great! But this one may shade your panels.'}`}</p>`,
                foot: t.trim ? '' : `<button class="btn wide" id="trim" ${sim.money < COSTS.trim ? 'disabled' : ''}>Trim it for ${fmt.money(COSTS.trim)}</button>`,
                bind() { const b = document.getElementById('trim'); if (b) b.addEventListener('click', () => { if (sim.trimTree(s.id).ok) g.sound.play('build'); ui.refresh(); }); }
            };
        }
        if (s.type === 'array') {
            const a = sim.arrays.find(x => x.id === s.id);
            if (!a) return null;
            const spot = sim.town.byId[a.spot], d = a.design, life = a.life.nominal > a.today.nominal ? a.life : a.today;
            const back = sim.salvageValue(a);
            return {
                title: spot.kind === 'ground' ? `${d.mount === 'tracker' ? 'Tracker' : 'Field array'}, ${spot.name.replace('Field ', '')}` : spot.name,
                html: `${a.fault ? '<div class="warn"><b>Inverter fault.</b> This array is making nothing until it is fixed.</div>' : ''}
                    ${facts(pro ? [['Output', '', 'iKw'], ['Today', '', 'iToday'], ['Plane irradiance', '', 'iPoa'], ['Cell temperature', '', 'iCell'], ['Rating', `${fmt.n(a.kw, 1)} <small>kW DC</small>`], ['Expected yield', a.expected ? `${fmt.n(a.expected)} <small>kWh/yr</small>` : '–'], ['Solar access', a.access ? fmt.pct(a.access) : '–'], ['Soiling', '', 'iDirt']]
                        : [['Making now', '', 'iKw'], ['Made today', '', 'iToday'], ['Panel heat', '', 'iCell'], ['Dirt', '', 'iDirt']])}
                    ${pro ? `<p class="note">${d.mount === 'tracker' ? 'Single-axis, ±60°' : `Tilt ${a.design.tilt}°, azimuth ${a.design.az}°`}, ${Solar.MODULES[d.module].name}, DC/AC ${d.ratio}${d.optimizers ? ', optimizers' : ''}</p>` : ''}
                    <div><h3>${pro ? 'Loss diagram' : 'Where does the sunshine go?'}</h3><div style="margin-top:8px">${lossList(life, pro)}</div></div>`,
                foot: `<div class="row">${a.fault ? `<button class="btn go" id="fix">Repair ${fmt.money(COSTS.repair)}</button>` : ''}<button class="btn" id="sell">${icon('trash')}Remove for ${fmt.money(back)}</button></div>`,
                bind() {
                    const f = document.getElementById('fix');
                    if (f) f.addEventListener('click', () => g.repair(a.id));
                    document.getElementById('sell').addEventListener('click', () => g.removeItem(a.id));
                },
                tick(root) {
                    const l = a.live || { ac: 0, poa: 0, cell: sim.now.temp }, set = (id, v) => { const e = root.querySelector('#' + id); if (e) e.innerHTML = v; };
                    set('iKw', fmt.kw(l.ac)); set('iToday', fmt.kwh(a.today.ac)); set('iPoa', `${fmt.n(l.poa)} <small>W/m²</small>`); set('iCell', ui.temp(l.cell)); set('iDirt', fmt.n(a.soiling * 100, 1) + '%');
                }
            };
        }
        if (s.type === 'battery') {
            const b = sim.batteries.find(x => x.id === s.id);
            if (!b) return null;
            const back = sim.salvageValue(b);
            return {
                title: BATTERIES[b.type].name,
                html: facts([['Charge', '', 'bSoc'], ['Flow', '', 'bFlow'], ['Holds', `${fmt.n(b.kwh * b.health, 0)} <small>kWh</small>`], ['Top power', fmt.kw(b.kw)], pro && ['State of health', fmt.n(b.health * 100, 1) + '%'], pro && ['Equivalent cycles', fmt.n(b.cycles)]])
                    + `<p class="note">${pro ? 'Cabinets are dispatched together and share one state of charge.' : 'The glowing strip on the door shows how full it is.'}</p><button class="btn" id="toControl">Change the battery plan</button>`,
                foot: `<button class="btn wide" id="sell">${icon('trash')}Remove for ${fmt.money(back)}</button>`,
                bind(root) {
                    document.getElementById('sell').addEventListener('click', () => g.removeItem(b.id));
                    root.querySelector('#toControl').addEventListener('click', () => ui.open('control'));
                },
                tick(root) {
                    const share = sim.batteryPower ? sim.now.battery * b.kw / sim.batteryPower : 0;
                    root.querySelector('#bSoc').textContent = fmt.pct(b.charge / (b.kwh * b.health));
                    root.querySelector('#bFlow').textContent = Math.abs(share) < 0.05 ? 'Resting' : `${share > 0 ? 'Out' : 'In'} ${fmt.kw(Math.abs(share))}`;
                }
            };
        }
        const b = sim.buildings.find(x => x.id === s.id), spec = BUILDINGS.find(x => x.id === s.id);
        const open = sim.town.spots.filter(x => x.building === b.id && !sim.occupant(x.id));
        const built = sim.arrays.filter(a => sim.town.byId[a.spot].building === b.id);
        return {
            title: spec.name,
            html: `${facts([['Using now', '', 'bKw'], ['Roof solar now', '', 'bSolar'], ['Uses each day', `about ${fmt.n(spec.kwh)} <small>kWh</small>`], ['Lights', '', 'bLit']])}
                ${b.connected ? `<div class="field"><span class="lab">In a blackout</span>${seg('bPrio', [[2, 'First'], [1, 'Next'], [0, 'Last']], b.prio)}</div>` : `<p class="tipbox">${pro ? 'Still a utility customer. Goes dark in any outage.' : 'Not in the microgrid yet, so it goes dark in every blackout.'}</p>`}
                ${built.length ? `<div class="list">${built.map(a => `<button class="item" data-array="${a.id}">${icon('panel')}<span class="grow">${sim.town.byId[a.spot].name}<small>${fmt.n(a.kw, 1)} kW</small></span></button>`).join('')}</div>` : ''}
                ${open.length ? `<div class="list">${open.map(x => { const e = g.estimates.get(x.id); return `<button class="item" data-roof="${x.id}">${icon('build')}<span class="grow">Solar on ${x.kind === 'roof' ? x.name.split(', ')[1] : x.kind === 'carport' ? 'the canopy' : 'the roof'}<small>${e ? `${fmt.n(e.kw, 1)} kW, ${pro ? fmt.n(e.specific) + ' kWh/kW' : Panels.homes(e.kwh)}` : 'Measuring…'}</small></span></button>`; }).join('')}</div>` : ''}`,
            foot: b.connected ? '' : `<button class="btn go wide" id="join" ${sim.money < spec.connect ? 'disabled' : ''}>Connect for ${fmt.money(spec.connect)}</button>`,
            bind(root) {
                onSeg(root, 'bPrio', v => { b.prio = Number(v); ui.refresh(); });
                root.querySelectorAll('[data-roof]').forEach(x => x.addEventListener('click', () => { ui.build.tool = 'solar'; ui.open('build'); g.selectSpot(x.dataset.roof, true); }));
                root.querySelectorAll('[data-array]').forEach(x => x.addEventListener('click', () => g.select({ type: 'array', id: Number(x.dataset.array) })));
                const j = document.getElementById('join');
                if (j) j.addEventListener('click', () => g.connect(b.id));
            },
            tick(root) {
                root.querySelector('#bKw').textContent = b.powered ? fmt.kw(b.kw) : '0 kW';
                root.querySelector('#bSolar').textContent = fmt.kw(b.solarKw);
                root.querySelector('#bLit').textContent = b.powered ? 'On' : 'Out';
            }
        };
    },

    // ---- menu ---------------------------------------------------------------------------------

    menu(ui) {
        const g = ui.game, s = g.settings;
        return {
            title: 'Menu',
            html: `<div class="field"><span class="lab">Detail</span>${seg('mView', [['kid', 'Explorer'], ['pro', 'Pro']], s.view)}</div>
                <div class="field"><span class="lab">Temperature</span>${seg('mUnits', [['c', '°C'], ['f', '°F']], s.units)}</div>
                <div class="field"><span class="lab">Graphics</span>${seg('mQuality', [['auto', 'Auto'], ['3', 'High'], ['1', 'Light']], s.quality)}</div>
                <label class="check"><input type="checkbox" id="mSound" ${s.sound ? 'checked' : ''}><b>Sound</b></label>
                <details><summary>Controls</summary><table><tbody>
                    <tr><td>Move</td><td>Drag, or arrow keys</td></tr><tr><td>Turn and tilt</td><td>Right-drag, or two fingers</td></tr><tr><td>Zoom</td><td>Wheel or pinch</td></tr>
                    <tr><td>Pause, speeds</td><td>Space, 1, 2, 3</td></tr><tr><td>Build, Control, Report</td><td>B, C, R</td></tr><tr><td>Turn, reset view</td><td>Q, E, H</td></tr></tbody></table></details>
                <button class="btn" id="mTitle">Save and go to the title screen</button>`,
            bind(root) {
                onSeg(root, 'mView', v => { g.set('view', v); ui.refresh(); });
                onSeg(root, 'mUnits', v => { g.set('units', v); ui.refresh(); });
                onSeg(root, 'mQuality', v => { g.set('quality', v); ui.refresh(); });
                root.querySelector('#mSound').addEventListener('change', e => g.set('sound', e.target.checked));
                root.querySelector('#mTitle').addEventListener('click', () => g.toTitle());
            }
        };
    },

    // Phones have no room for the chart, so the live strip opens it here.
    live(ui) {
        const sim = ui.game.sim;
        return {
            title: 'Energy today',
            html: `<p id="liveSay"></p><div class="legend"><span><i class="k-solar"></i>Solar used</span><span><i class="k-battery"></i>Battery</span><span><i class="k-grid"></i>Grid</span><span><i class="k-load"></i>Town use</span><span><i class="k-made"></i>Solar made</span></div>
                <div class="chartbox"><canvas id="bigDay" style="width:100%;height:190px;display:block;touch-action:pan-y" role="img" aria-label="Power today by source"></canvas><div class="tip" id="bigTip" hidden></div></div>
                ${facts([['Solar today', '', 'lSolar'], ['Town used', '', 'lLoad'], ['From the grid', '', 'lGrid'], ['Battery', '', 'lSoc']])}`,
            bind(root) { ui.chartHover(root.querySelector('#bigDay'), root.querySelector('#bigTip')); },
            tick(root) {
                root.querySelector('#liveSay').textContent = ui.sentence();
                ui.drawDay(root.querySelector('#bigDay'), root.querySelector('#bigTip'));
                root.querySelector('#lSolar').textContent = fmt.kwh(sim.today.solar);
                root.querySelector('#lLoad').textContent = fmt.kwh(sim.today.load);
                root.querySelector('#lGrid').textContent = fmt.kwh(sim.today.gridToLoad + sim.today.gridToBattery);
                root.querySelector('#lSoc').textContent = sim.batteries.length ? `${fmt.pct(sim.now.soc)} full` : 'None yet';
            }
        };
    }
};

Object.assign(window, { Panels, fmt });
