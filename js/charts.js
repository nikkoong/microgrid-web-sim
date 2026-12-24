// Canvas charts. Colours were checked for colour-blind separation on the panel surface.

const CHART = {
    solar: '#d08a00', battery: '#17a398', grid: '#a06ee0',
    ink: '#eef3ea', muted: '#a3b5a9', line: '#2e4038', surface: '#18231f'
};

const Charts = {
    prepare(canvas, height) {
        const w = Math.max(120, canvas.clientWidth), h = height || canvas.clientHeight || 160;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const W = Math.round(w * dpr), H = Math.round(h * dpr);
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        const c = canvas.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        c.font = '500 12px Barlow, sans-serif';
        c.lineJoin = 'round'; c.lineCap = 'round';
        return { c, w, h };
    },

    niceMax(v) {
        if (!(v > 0)) return 10;
        const p = Math.pow(10, Math.floor(Math.log10(v)));
        return [1, 1.5, 2, 3, 4, 5, 8, 10].map(k => k * p).find(x => x >= v * 1.04) || 10 * p;
    },

    label(v) { return v >= 10000 ? Math.round(v / 1000) + 'K' : v >= 10 || v === 0 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10); },

    // Today, hour by hour: what fed the town, and what the panels made.
    day(canvas, sim, hover, forecast) {
        const { c, w, h } = Charts.prepare(canvas);
        const s = sim.series, n = s.load.length;
        const box = { l: 32, r: w - 6, t: 8, b: h - 18 };
        const peak = Math.max(4, ...s.load, ...s.solar, ...(forecast || []));
        const max = Charts.niceMax(peak);
        const X = i => box.l + (box.r - box.l) * i / 96;
        const Y = v => box.b - (box.b - box.t) * v / max;
        const t = sim.site.tariff;

        c.fillStyle = 'rgba(160,110,224,0.13)';
        c.fillRect(X(t.peakFrom * 4), box.t, X(t.peakTo * 4) - X(t.peakFrom * 4), box.b - box.t);
        if (sim.plan.outage) {
            c.fillStyle = 'rgba(232,98,78,0.16)';
            const a = sim.plan.outage;
            if (sim.hour >= a.start || !sim.sawForecast) c.fillRect(X(a.start * 4), box.t, X(a.end * 4) - X(a.start * 4), box.b - box.t);
        }
        c.strokeStyle = CHART.line; c.lineWidth = 1; c.fillStyle = CHART.muted; c.textAlign = 'right'; c.textBaseline = 'middle';
        [0, 0.5, 1].forEach(k => {
            const y = Math.round(Y(max * k)) + 0.5;
            c.beginPath(); c.moveTo(box.l, y); c.lineTo(box.r, y); c.stroke();
            c.fillText(Charts.label(max * k), box.l - 6, y);
        });
        c.textBaseline = 'alphabetic';
        [[0, 'left', '0'], [6, 'center', '6'], [12, 'center', 'noon'], [18, 'center', '18'], [24, 'right', '24']].forEach(([hr, a, l]) => { c.textAlign = a; c.fillText(l, X(hr * 4), h - 4); });
        if (box.r - box.l > 200) { c.textAlign = 'center'; c.fillStyle = CHART.muted; c.fillText('peak', X((t.peakFrom + t.peakTo) * 2), box.t + 11); }

        if (n > 1) {
            const base = new Array(n).fill(0);
            [['direct', CHART.solar], ['battery', CHART.battery], ['grid', CHART.grid]].forEach(([k, color]) => {
                const top = base.map((b, i) => b + s[k][i]);
                c.beginPath();
                c.moveTo(X(0), Y(base[0]));
                for (let i = 0; i < n; i++) c.lineTo(X(i), Y(top[i]));
                for (let i = n - 1; i >= 0; i--) c.lineTo(X(i), Y(base[i]));
                c.closePath();
                c.globalAlpha = 0.82; c.fillStyle = color; c.fill(); c.globalAlpha = 1;
                c.strokeStyle = CHART.surface; c.lineWidth = 1.5; c.stroke();
                top.forEach((v, i) => { base[i] = v; });
            });
        }
        const path = (arr, color, width, dash) => {
            if (arr.length < 2) return;
            c.beginPath(); c.setLineDash(dash || []);
            arr.forEach((v, i) => { const x = X(i * (dash ? 4 : 1) + (dash ? 2 : 0)); if (i) c.lineTo(x, Y(v)); else c.moveTo(x, Y(v)); });
            c.strokeStyle = CHART.surface; c.lineWidth = width + 2.5; if (!dash) c.stroke();
            c.strokeStyle = color; c.lineWidth = width; c.stroke(); c.setLineDash([]);
        };
        if (forecast && forecast.some(v => v > 0)) path(forecast, CHART.muted, 1.5, [5, 4]);
        path(s.solar, '#ffc233', 2);
        path(s.load, CHART.ink, 2);

        const tip = { x: 0, rows: null };
        if (hover !== null && hover !== undefined && n) {
            const i = Math.max(0, Math.min(n - 1, Math.round((hover - box.l) / (box.r - box.l) * 96)));
            c.strokeStyle = CHART.muted; c.lineWidth = 1;
            c.beginPath(); c.moveTo(X(i), box.t); c.lineTo(X(i), box.b); c.stroke();
            [[s.load[i], CHART.ink], [s.solar[i], '#ffc233']].forEach(([v, col]) => { c.beginPath(); c.arc(X(i), Y(v), 4, 0, 7); c.fillStyle = col; c.fill(); c.strokeStyle = CHART.surface; c.lineWidth = 2; c.stroke(); });
            tip.x = X(i);
            tip.time = `${String(Math.floor(i / 4)).padStart(2, '0')}:${String(i % 4 * 15).padStart(2, '0')}`;
            tip.rows = [['Town use', s.load[i], CHART.ink], ['Solar made', s.solar[i], '#ffc233'], ['Solar used', s.direct[i], CHART.solar], ['Battery', s.battery[i], CHART.battery], ['Grid', s.grid[i], CHART.grid]];
            tip.soc = s.soc[i];
        }
        return tip;
    },

    // Where each month's energy came from.
    months(canvas, sim, hover) {
        const { c, w, h } = Charts.prepare(canvas);
        const rows = sim.history.slice(-12), box = { l: 40, r: w - 4, t: 8, b: h - 18 };
        const max = Charts.niceMax(Math.max(10, ...rows.map(r => Math.max(r.load, r.solar))));
        const Y = v => box.b - (box.b - box.t) * v / max;
        c.strokeStyle = CHART.line; c.fillStyle = CHART.muted; c.textAlign = 'right'; c.textBaseline = 'middle'; c.lineWidth = 1;
        [0, 0.5, 1].forEach(k => {
            const y = Math.round(Y(max * k)) + 0.5;
            c.beginPath(); c.moveTo(box.l, y); c.lineTo(box.r, y); c.stroke();
            c.fillText(Charts.label(max * k), box.l - 6, y);
        });
        c.textBaseline = 'alphabetic';
        const slot = (box.r - box.l) / 12, bw = Math.min(22, slot * 0.66);
        let hit = -1;
        rows.forEach((r, i) => {
            const x = box.l + slot * (i + 0.5);
            const inside = hover !== null && hover !== undefined && Math.abs(hover - x) < slot / 2;
            if (inside) { hit = i; c.fillStyle = 'rgba(238,243,234,0.07)'; c.fillRect(x - slot / 2, box.t, slot, box.b - box.t); }
            let y = box.b;
            const parts = [[r.solarToLoad, CHART.solar], [r.batteryToLoad, CHART.battery], [r.gridToLoad, CHART.grid]].filter(p => p[0] / max * (box.b - box.t) > 2.5);
            parts.forEach(([v, color], k) => {
                const H = (box.b - box.t) * v / max, top = y - H + (k < parts.length - 1 ? 2 : 0);
                c.fillStyle = color; c.beginPath();
                if (c.roundRect) c.roundRect(x - bw / 2, top, bw, y - top, k === parts.length - 1 ? [4, 4, 0, 0] : 0); else c.rect(x - bw / 2, top, bw, y - top);
                c.fill();
                y -= H;
            });
            c.fillStyle = '#ffc233';
            c.strokeStyle = CHART.surface; c.lineWidth = 2;
            c.beginPath(); c.arc(x, Y(r.solar), 4.5, 0, 7); c.fill(); c.stroke();
            c.fillStyle = CHART.muted; c.textAlign = 'center';
            c.fillText(MONTHS[r.month][0], x, h - 4);
        });
        return hit >= 0 ? { x: box.l + slot * (hit + 0.5), row: rows[hit] } : null;
    },

    // Sun paths for the solstices, the equinox and the chosen month: altitude over azimuth.
    sunPath(canvas, site, month, hour) {
        const { c, w, h } = Charts.prepare(canvas);
        const north = site.lat < 0, box = { l: 26, r: w - 6, t: 8, b: h - 18 };
        // Centre the chart on the side of the sky the sun uses.
        const spread = az => { const d = north ? ((az + 180) % 360) - 180 : az - 180; return d; };
        // Between the tropics the summer sun crosses to the far side, so show the whole compass there.
        const wide = Math.abs(site.lat) < 23.5 ? 180 : 135;
        const X = az => box.l + (box.r - box.l) * (Math.max(-wide, Math.min(wide, spread(az))) + wide) / (2 * wide);
        const Y = alt => box.b - (box.b - box.t) * alt / 90;
        c.lineWidth = 1; c.strokeStyle = CHART.line; c.fillStyle = CHART.muted; c.textAlign = 'right'; c.textBaseline = 'middle';
        [0, 30, 60, 90].forEach(a => { c.beginPath(); c.moveTo(box.l, Y(a)); c.lineTo(box.r, Y(a)); c.stroke(); c.fillText(a + '°', box.l - 4, Y(a)); });
        c.textBaseline = 'alphabetic'; c.textAlign = 'center';
        (north ? [[90, 'E'], [45, 'NE'], [0, 'N'], [315, 'NW'], [270, 'W']] : [[90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W']]).forEach(([az, l]) => c.fillText(l, X(az), h - 4));
        const trace = (doy, color, width, name) => {
            c.beginPath();
            let started = false, best = null, prev = null;
            for (let t = 3; t <= 21; t += 0.1) {
                const s = Solar.sunPosition(site, doy, t);
                if (s.alt < 0) { started = false; continue; }
                const d = spread(s.az);
                if (prev !== null && Math.abs(d - prev) > 90) started = false; // passes overhead
                prev = d;
                if (!started) { c.moveTo(X(s.az), Y(s.alt)); started = true; } else c.lineTo(X(s.az), Y(s.alt));
                if (!best || s.alt > best.alt) best = s;
            }
            c.strokeStyle = color; c.lineWidth = width; c.stroke();
            if (name && best && Math.abs(spread(best.az)) < 90) { c.fillStyle = CHART.muted; c.textAlign = 'center'; c.fillText(name, (box.l + box.r) / 2, Math.max(box.t + 10, Y(best.alt) - 5)); }
        };
        trace(172, '#64786d', 1.5, 'Jun'); trace(355, '#64786d', 1.5, 'Dec');
        trace(Solar.MONTH_DOY[month], '#ffc233', 2.5);
        const now = Solar.sunPosition(site, Solar.MONTH_DOY[month], hour);
        if (now.alt > 0) { c.beginPath(); c.arc(X(now.az), Y(now.alt), 6, 0, 7); c.fillStyle = '#ffc233'; c.fill(); c.strokeStyle = CHART.surface; c.lineWidth = 2; c.stroke(); }
        return now;
    }
};

Object.assign(window, { Charts, CHART });
