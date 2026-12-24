// Geometry of the town: where panels can go, what shape they take, and what shades them.

const ROOF_PITCH = 25;
const EAVE = 0.5;
const ROW_SLOPE = 2.4;   // metres of module up the slope in a ground row
const ROW_PITCH = 5;     // metres between ground rows
const GCR = ROW_SLOPE / ROW_PITCH;

const Vec = {
    add: (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
};

// A flat rectangle of modules: centre c, u along the row, v up the slope, n the normal.
function makeTable(c, tilt, az, hu, hv) {
    const a = az * Solar.DEG, t = tilt * Solar.DEG;
    return {
        c, hu, hv,
        u: [Math.cos(a), 0, Math.sin(a)],
        v: [-Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)],
        n: Solar.normalFrom(tilt, az)
    };
}

class Town {
    constructor(site) {
        this.site = site;
        this.equatorAz = site.lat >= 0 ? 180 : 0;
        this.spots = [];
        this.byId = {};
        BUILDINGS.forEach(b => this.addRoofSpots(b));
        FIELD.zs.forEach((z, r) => FIELD.xs.forEach((x, c) => {
            this.addSpot({ id: `g${c}${r}`, kind: 'ground', x, z, name: `Field plot ${'ABCDEF'[c]}${r + 1}` });
        }));
        PADS.forEach((p, i) => this.addSpot({ id: p.id, kind: 'pad', x: p.x, z: p.z, name: `Battery pad ${i + 1}` }));
    }

    addSpot(s) {
        this.spots.push(s);
        this.byId[s.id] = s;
    }

    addRoofSpots(b) {
        const compass = { 0: 'north', 90: 'east', 180: 'south', 270: 'west' };
        if (b.roof === 'ew' || b.roof === 'ns') {
            const span = b.roof === 'ew' ? b.d : b.w;
            const length = b.roof === 'ew' ? b.w : b.d;
            const rise = Math.tan(ROOF_PITCH * Solar.DEG);
            (b.roof === 'ew' ? [0, 180] : [90, 270]).forEach(az => {
                const dir = Solar.dirFrom(az, 0);
                const y = b.h + span / 4 * rise;
                this.addSpot({
                    id: `${b.id}.${az}`, kind: 'roof', building: b.id, az, tilt: ROOF_PITCH,
                    x: b.x + dir[0] * span / 4, z: b.z + dir[2] * span / 4, y,
                    hu: length / 2 * 0.88, hv: span / 4 / Math.cos(ROOF_PITCH * Solar.DEG) * 0.86,
                    name: `${b.name}, ${compass[az]} roof`
                });
            });
        } else {
            this.addSpot({
                id: `${b.id}.flat`, kind: b.roof === 'carport' ? 'carport' : 'flat', building: b.id,
                az: this.equatorAz, tilt: b.roof === 'carport' ? 7 : 10,
                x: b.x, z: b.z, y: b.h, w: b.w, d: b.d,
                name: b.roof === 'carport' ? `${b.name} canopy` : `${b.name} roof`
            });
        }
    }

    // Default design for a spot. The player can change tilt and facing only on open ground.
    defaultDesign(spot) {
        const best = Math.round((Math.abs(this.site.lat) * 0.85) / 5) * 5;
        return {
            mount: spot.kind === 'ground' ? 'fixed' : spot.kind,
            tilt: spot.kind === 'ground' ? Math.max(10, best) : spot.tilt,
            az: spot.kind === 'ground' ? this.equatorAz : spot.az,
            module: 'standard', optimizers: false, ratio: 1.2
        };
    }

    // Tables of modules for a design on a spot. track is the tracker rotation in degrees.
    tables(spot, design, track = 0) {
        if (spot.kind === 'roof') {
            const n = Solar.normalFrom(spot.tilt, spot.az);
            return [makeTable(Vec.add([spot.x, spot.y, spot.z], n, 0.18), spot.tilt, spot.az, spot.hu, spot.hv)];
        }
        if (spot.kind === 'carport') {
            return [makeTable([spot.x, spot.y + 0.75, spot.z], spot.tilt, spot.az, spot.w / 2 * 0.97, spot.d / 2 * 0.97)];
        }
        if (spot.kind === 'flat') {
            const out = [], pitch = 2.4, usable = spot.d - 2.4;
            const rows = Math.floor(usable / pitch);
            for (let i = 0; i < rows; i++) {
                const z = spot.z + (i - (rows - 1) / 2) * pitch;
                out.push(makeTable([spot.x, spot.y + 0.55, z], spot.tilt, spot.az, (spot.w - 2.4) / 2, 0.85));
            }
            return out;
        }
        const out = [];
        const tilt = design.mount === 'tracker' ? Math.abs(track) : design.tilt;
        const az = design.mount === 'tracker' ? (track >= 0 ? 270 : 90) : design.az;
        const step = design.mount === 'tracker' ? [1, 0, 0] : Solar.dirFrom(design.az, 0);
        const y = Math.max(1.4, 0.5 + Math.sin(tilt * Solar.DEG) * ROW_SLOPE / 2);
        [-0.5, 0.5].forEach(k => {
            const c = Vec.add([spot.x, y, spot.z], step, k * ROW_PITCH);
            out.push(makeTable(c, tilt, az, 4.6, ROW_SLOPE / 2));
        });
        return out;
    }

    kilowatts(spot, design) {
        const area = this.tables(spot, design).reduce((s, t) => s + 4 * t.hu * t.hv, 0);
        return Math.round(area * 0.96 * Solar.MODULES[design.module].eff * 10) / 10;
    }

    cost(spot, design) {
        const watts = this.kilowatts(spot, design) * 1000;
        const c = COSTS.perWatt[spot.kind === 'ground' ? design.mount : spot.kind]
            + (design.module === 'premium' ? COSTS.premium : 0)
            + (design.optimizers ? COSTS.optimizers : 0)
            + (1 / design.ratio - 1 / 1.2) * COSTS.inverterPerWac;
        return Math.round(watts * c / 100) * 100;
    }
}

// Ray-traced shading. Everything that can cast a shadow is a box, an ellipsoid (tree crown)
// or a rectangle (a row of modules).
class ShadeModel {
    constructor(town) {
        this.town = town;
        this.boxes = [];
        this.trees = [];
        BUILDINGS.forEach(b => {
            const span = b.roof === 'ew' ? b.d : b.w;
            const gable = b.roof === 'ew' || b.roof === 'ns';
            if (b.roof === 'carport') return;
            this.boxes.push({
                id: b.id, x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2,
                y1: b.h + (gable ? span / 2 * Math.tan(ROOF_PITCH * Solar.DEG) * 0.6 : 0.4)
            });
        });
    }

    setTrees(trees) {
        this.trees = trees.map(t => {
            const h = t.trim ? t.h * 0.55 : t.h;
            return { x: t.x, z: t.z, y: h * 0.6, ry: h * 0.42, r: 1.1 + t.h * 0.21 };
        });
    }

    // Share of direct sun a tree crown lets through: bare deciduous crowns leak most of it.
    static crownTransmission(site, month) {
        if (site.biome !== 'temperate') return 0.2;
        return [0.6, 0.6, 0.55, 0.4, 0.2, 0.15, 0.15, 0.15, 0.2, 0.35, 0.55, 0.6][month];
    }

    // Transmission (0..1) from point p towards the sun.
    transmission(p, s, skipBuilding, rows, skipTable, crown) {
        for (const b of this.boxes) {
            if (b.id === skipBuilding || p[1] >= b.y1) continue;
            // Slab test in x and z, then height of entry against the roofline.
            let t0 = 0, t1 = 1e9;
            if (Math.abs(s[0]) < 1e-6) { if (p[0] < b.x0 || p[0] > b.x1) continue; } else {
                const a = (b.x0 - p[0]) / s[0], c = (b.x1 - p[0]) / s[0];
                t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
            }
            if (Math.abs(s[2]) < 1e-6) { if (p[2] < b.z0 || p[2] > b.z1) continue; } else {
                const a = (b.z0 - p[2]) / s[2], c = (b.z1 - p[2]) / s[2];
                t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
            }
            if (t0 < t1 && p[1] + s[1] * t0 < b.y1) return 0;
        }
        for (const q of rows) {
            if (q === skipTable) continue;
            const dx = q.c[0] - p[0], dz = q.c[2] - p[2];
            if (dx * dx + dz * dz > 900) continue;
            const denom = Vec.dot(s, q.n);
            if (Math.abs(denom) < 1e-4) continue;
            const d = [dx, q.c[1] - p[1], dz];
            const t = Vec.dot(d, q.n) / denom;
            if (t < 0.05) continue;
            const hit = [s[0] * t - d[0], s[1] * t - d[1], s[2] * t - d[2]];
            if (Math.abs(Vec.dot(hit, q.u)) < q.hu && Math.abs(Vec.dot(hit, q.v)) < q.hv) return 0;
        }
        let light = 1;
        for (const t of this.trees) {
            const ox = (p[0] - t.x) / t.r, oy = (p[1] - t.y) / t.ry, oz = (p[2] - t.z) / t.r;
            const dx = s[0] / t.r, dy = s[1] / t.ry, dz = s[2] / t.r;
            const b = ox * dx + oy * dy + oz * dz;
            if (b > 0) continue;
            const a = dx * dx + dy * dy + dz * dz;
            const c = ox * ox + oy * oy + oz * oz - 1;
            if (b * b - a * c > 0) light *= crown;
        }
        return light;
    }

    // Fraction of an array's direct sun that is blocked right now.
    //   tables   the array's own tables     rows  every free-standing table in the field
    blocked(spot, tables, rows, sunVec, crown) {
        if (sunVec[1] <= 0.02) return 0;
        const own = spot.kind === 'flat' ? rows.concat(tables) : rows;
        const us = spot.kind === 'carport' || spot.kind === 'flat' ? [-0.8, -0.27, 0.27, 0.8] : [-0.7, 0, 0.7];
        const vs = spot.kind === 'carport' ? [-0.7, 0, 0.7] : [-0.65, 0.65];
        let lit = 0, count = 0;
        for (const t of tables) {
            for (const i of us) for (const j of vs) {
                const p = [
                    t.c[0] + t.u[0] * i * t.hu + t.v[0] * j * t.hv + t.n[0] * 0.05,
                    t.c[1] + t.u[1] * i * t.hu + t.v[1] * j * t.hv + t.n[1] * 0.05,
                    t.c[2] + t.u[2] * i * t.hu + t.v[2] * j * t.hv + t.n[2] * 0.05
                ];
                lit += this.transmission(p, sunVec, spot.building, own, t, crown);
                count++;
            }
        }
        return 1 - lit / count;
    }
}

// Yearly forecast for a design before it is built: twelve average days, hour by hour.
class YieldModel {
    constructor(site) {
        this.site = site;
        this.hours = [];
        for (let m = 0; m < 12; m++) {
            const doy = Solar.MONTH_DOY[m];
            const kc = YieldModel.clearness(site, m);
            const day = [];
            const suns = [];
            let erbs = 0;
            for (let h = 0.25; h < 24; h += 0.5) {
                const sun = Solar.sunPosition(site, doy, h);
                if (sun.alt <= 0) continue;
                suns.push([h, sun]);
                erbs += Solar.splitIrradiance(Solar.clearSkyGHI(sun.cosz) * kc, sun.cosz, doy).dhi * 0.5 / 1000;
            }
            for (const [h, sun] of suns) {
                const irr = Solar.splitIrradiance(Solar.clearSkyGHI(sun.cosz) * kc, sun.cosz, doy, site.dhi[m] / erbs);
                const temp = Weather.airTemp(site.lo[m], site.hi[m], h);
                day.push({ sun, irr, temp, h });
            }
            this.hours.push(day);
        }
    }

    // Ratio of measured monthly irradiance to a cloudless sky.
    static clearness(site, m) {
        const doy = Solar.MONTH_DOY[m];
        let clear = 0;
        for (let h = 1 / 12; h < 24; h += 1 / 6) clear += Solar.clearSkyGHI(Solar.sunPosition(site, doy, h).cosz) / 6000;
        return site.ghi[m] / clear;
    }

    // step skips samples to trade accuracy for speed (the map overlay uses 4).
    estimate(town, shade, spot, design, rows, step = 2) {
        const kw = town.kilowatts(spot, design);
        const array = Object.assign({ kw, flush: spot.kind === 'roof' }, design, spot.kind === 'ground' ? {} : { tilt: spot.tilt, az: spot.az });
        const monthly = [], profile = [];
        let kwh = 0, light = 0, lightOpen = 0;
        const fixedTables = town.tables(spot, design);
        for (let m = 0; m < 12; m++) {
            const crown = ShadeModel.crownTransmission(this.site, m);
            const weather = { temp: 0, wind: this.site.wind[m], albedo: 0.2 };
            let day = 0;
            const curve = new Array(24).fill(0);
            for (let i = step >> 1; i < this.hours[m].length; i += step) {
                const { sun, irr, temp, h } = this.hours[m][i];
                weather.temp = temp;
                let tables = fixedTables;
                if (design.mount === 'tracker') {
                    const r = Solar.trackerAngle(sun, GCR);
                    array.tilt = Math.abs(r); array.az = r >= 0 ? 270 : 90;
                    tables = town.tables(spot, design, r);
                }
                const others = spot.kind === 'ground' ? rows(sun, spot.id).concat(tables) : rows(sun, spot.id);
                const blocked = this.shadeFor(shade, spot, tables, others, sun, crown);
                const out = Solar.arrayOutput(array, irr, sun, weather, { shade: blocked, soiling: 0.02, snow: 0 });
                day += out.ac * 0.5 * step;
                curve[Math.floor(h)] = Math.max(curve[Math.floor(h)], out.ac);
                light += out.nominal - out.shade;
                lightOpen += out.nominal;
            }
            monthly.push(day * Solar.DAYS_PER_MONTH);
            profile.push(curve.map(v => Math.round(v * 100) / 100));
            kwh += day * Solar.DAYS_PER_MONTH;
        }
        return { kw, kwh, monthly, profile, specific: kwh / kw, access: lightOpen ? light / lightOpen : 1, cost: town.cost(spot, design) };
    }

    shadeFor(shade, spot, tables, rows, sun, crown) {
        return shade.blocked(spot, tables, rows, sun.vec, crown);
    }
}

Object.assign(window, { Vec, Town, ShadeModel, YieldModel, makeTable, ROOF_PITCH, EAVE, GCR });
