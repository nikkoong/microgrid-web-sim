// Procedural models: terrain, buildings, trees, solar arrays, batteries, vehicles.

// Look of each landscape. Grass and leaf colours run January to December (north), and are
// shifted six months for the Southern Hemisphere.
const BIOMES = {
    tropical: { grassA: '#456f36', grassB: '#7f9a48', leaf: '#3c8436', rock: '#7d7466', hill: 34, water: [0.25, -1], far: ['palm', 'round', 'round'], roofs: ['#b5523b', '#3f7f86', '#c98b43'], walls: ['#f2c879', '#8ec9c0', '#f09a83', '#f5ead2'] },
    desert: { grassA: '#b98a58', grassB: '#d2ab74', leaf: '#6f7f42', rock: '#a45c3d', hill: 38, water: null, far: ['saguaro', 'saguaro', 'scrub'], roofs: ['#a2583c', '#8c6a50', '#b67a4b'], walls: ['#e3c39c', '#d9a77f', '#efe0c8', '#c98f6d'] },
    temperate: { grassA: ['#8a8a62', '#8a8a62', '#7f8f52', '#5f9642', '#4f9139', '#4c8d38', '#54913a', '#62933e', '#75953f', '#86903f', '#8c8752', '#8a8a62'], grassB: ['#a39d74', '#a39d74', '#98a25f', '#86b04f', '#7db04c', '#7bac49', '#86ae4b', '#93ad4e', '#a3a84e', '#a99a4c', '#a3985f', '#a39d74'],
        leaf: ['#7b6a52', '#7b6a52', '#8c8f56', '#7fae4a', '#549a3d', '#468f37', '#458b36', '#4d8c37', '#8d9a3a', '#d07a2b', '#a8602f', '#7b6a52'], bare: [0.62, 0.62, 0.5, 0.15, 0, 0, 0, 0, 0, 0.12, 0.45, 0.6], rock: '#77787a', hill: 32, water: [-1, 0.2], far: ['pine', 'pine', 'round'], roofs: ['#56606c', '#7a4038', '#4e6a5e'], walls: ['#e9e4d8', '#b9483d', '#8fb0c4', '#e8cf97'] },
    fynbos: { grassA: '#7d9150', grassB: '#b3ad66', leaf: '#5f8248', rock: '#8c8175', hill: 26, water: [1, -0.3], far: ['stone', 'scrub', 'round'], roofs: ['#8b4a3a', '#5d6d78', '#9a6b45'], walls: ['#f4f0e6', '#e9c46f', '#7fb0c9', '#ef9d83'], mesa: true }
};

const lerpNum = (a, b, t) => a + (b - a) * t;

const Scenery = {
    seeded: seed => new Random(seed),

    seasonal(site, key, month) {
        const v = BIOMES[site.biome][key];
        if (v === undefined) return key === 'bare' ? 0 : '#808080';
        return Array.isArray(v) ? v[month] : v;
    },

    // Ground height. The town sits on a flat floor; hills rise past 90 m and roads keep a valley.
    height(site, x, z) {
        const biome = BIOMES[site.biome];
        const r = Math.hypot(x, z);
        if (r < 88) return 0;
        const wave = Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.018 - 0.7) * 0.5 + Math.sin(x * 0.047 - z * 0.031) * 0.28 + Math.sin(z * 0.071 + x * 0.013) * 0.16;
        const rise = Math.min(1, Math.max(0, (r - 88) / 190));
        const s = rise * rise * (3 - 2 * rise);
        let h = s * biome.hill * (0.55 + wave * 0.75);
        if (site.biome === 'desert') h = Math.floor(h / 9) * 9 * 0.6 + h * 0.4;
        const lane = Math.min(1, Math.max(0, (Math.min(Math.abs(z), Math.abs(x)) - 9) / 45));
        h *= 0.12 + 0.88 * lane * lane * (3 - 2 * lane);
        if (biome.mesa) {
            // Flat-topped mountain to the south, out of the sun's path.
            const m = Math.min(1, Math.max(0, (235 - Math.hypot(x * 0.62, z - 330)) / 85));
            h = Math.max(h, 74 * m * m * (3 - 2 * m) + Math.sin(x * 0.12) * 2 * m);
        }
        if (biome.water) {
            const l = Math.hypot(biome.water[0], biome.water[1]);
            const side = (x * biome.water[0] + z * biome.water[1]) / l;
            const w = Math.min(1, Math.max(0, (side - 96) / 38));
            h = h * (1 - w) - 4.5 * w;
        }
        return h;
    },

    ground(site) {
        const m = new MeshBuilder(), biome = BIOMES[site.biome], N = 92, S = 7.6;
        const rock = rgb(biome.rock);
        const y = (i, j) => Scenery.height(site, (i - N / 2) * S, (j - N / 2) * S);
        const p = (i, j) => [(i - N / 2) * S, y(i, j), (j - N / 2) * S];
        m.mat = MAT.terrain;
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
            m.color = [rock[0], rock[1], rock[2]];
            const a = p(i, j), b = p(i, j + 1), c = p(i + 1, j + 1), d = p(i + 1, j);
            if ((i + j) % 2) { m.tri(a, b, c); m.tri(a, c, d); } else { m.tri(a, b, d); m.tri(b, c, d); }
        }
        if (biome.water) {
            m.paint('#1d5a6e', MAT.water);
            const w = 340;
            m.quad([-w, -1.3, w], [w, -1.3, w], [w, -1.3, -w], [-w, -1.3, -w]);
        }
        Scenery.roads(m);
        return m;
    },

    roads(m) {
        const flat = (x0, z0, x1, z1, y) => m.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], x1 - x0, z1 - z0);
        m.paint('#c9c2b4');
        flat(-86, -5.6, 86, 5.6, 0.03); flat(-4.6, -78, 4.6, 78, 0.032); flat(4, 28.6, 72, 35.4, 0.031);
        m.paint('#4a4d52');
        // Long stretches follow the valley floor out of town.
        for (let k = -32; k < 32; k++) {
            const a = k * 10, b = a + 10;
            const lift = (x, z) => Scenery.roadHeight(x, z) + 0.07;
            // A road stops where the land drops into water or climbs a cliff.
            const open = (x, z) => { const h = Scenery.height(Scenery.site, x, z); return h > -0.6 && h < 13; };
            if (open(a, 0) && open(b, 0)) m.quad([a, lift(a, 0), 3.4], [b, lift(b, 0), 3.4], [b, lift(b, 0), -3.4], [a, lift(a, 0), -3.4]);
            if (open(0, a) && open(0, b)) m.quad([-3, lift(0, b), b], [3, lift(0, b), b], [3, lift(0, a), a], [-3, lift(0, a), a]);
        }
        flat(3, 29.5, 70, 34.5, 0.075);
        flat(13, 26.4, 38, 29.6, 0.07);  // market loading strip
        flat(36, 35, 64, 49.5, 0.07);    // charging lot
        flat(14, 4, 40, 9.6, 0.07);      // market parking
        m.paint('#e9e3cf');
        for (let x = -84; x < 84; x += 6) if (Math.abs(x + 1.2) > 5) flat(x, -0.09, x + 2.4, 0.09, 0.09);
        for (let z = -76; z < 76; z += 6) if (Math.abs(z + 1.2) > 5) flat(-0.09, z, 0.09, z + 2.4, 0.09);
        for (let i = 0; i < 9; i++) flat(15 + i * 3, 5, 15.12 + i * 3, 9.2, 0.09);
        for (let i = 0; i < 9; i++) { flat(38 + i * 3, 37, 38.12 + i * 3, 41.4, 0.09); flat(38 + i * 3, 43, 38.12 + i * 3, 47.4, 0.09); }
        for (let i = 0; i < 5; i++) { flat(-2.6 + i * 1.15, -5.4, -2 + i * 1.15, -3.7, 0.09); flat(-2.6 + i * 1.15, 3.7, -2 + i * 1.15, 5.4, 0.09); }
    },

    roadHeight(x, z) { return Scenery.site ? Math.max(0, Scenery.height(Scenery.site, x, z), Scenery.height(Scenery.site, x + (z ? 3 : 0), z + (x ? 3 : 0))) : 0; },

    // ---- buildings ----------------------------------------------------------------

    windowsAlong(m, b, id, face, y, h, count, w, skipDoor) {
        const along = face === 'n' || face === 's' ? b.w : b.d;
        for (let i = 0; i < count; i++) {
            if (skipDoor === i) continue;
            const t = ((i + 0.5) / count - 0.5) * along * 0.92;
            const e = 0.05;
            m.paint('#f4f1e8');
            const place = {
                s: [b.x + t, b.z + b.d / 2, w, 0.1, 0], n: [b.x + t, b.z - b.d / 2, w, 0.1, 0],
                e: [b.x + b.w / 2, b.z + t, 0.1, w, 0], w: [b.x - b.w / 2, b.z + t, 0.1, w, 0]
            }[face];
            m.box(place[0], y - 0.09, place[1], place[2] + 0.18 + (place[3] > 0.5 ? 0 : 0), h + 0.18, place[3] + (place[3] > 0.5 ? 0.18 : 0));
            m.paint('#22303a', MAT.window, id);
            m.box(place[0], y, place[1], place[2] + (place[2] > 0.5 ? 0 : e * 2.4), h, place[3] + (place[3] > 0.5 ? 0 : e * 2.4));
        }
    },

    door(m, x, z, w, h, color, facing = 1) {
        m.paint('#f4f1e8').box(x, 0, z, w + 0.24, h + 0.12, 0.12);
        m.paint(color).box(x, 0, z + 0.05 * facing, w, h, 0.12);
    },

    gable(m, b, wall, roof) {
        const e = EAVE, ew = b.roof === 'ew';
        const L = (ew ? b.w : b.d) / 2, S = (ew ? b.d : b.w) / 2, tan = Math.tan(ROOF_PITCH * Solar.DEG);
        const top = b.h + S * tan;
        // (l along the ridge, s across it)
        const at = (l, y, s) => ew ? [b.x + l, y, b.z + s] : [b.x + s, y, b.z - l];
        m.paint(wall);
        m.tri(at(L, b.h, S), at(L, b.h, -S), at(L, top, 0));
        m.tri(at(-L, b.h, -S), at(-L, b.h, S), at(-L, top, 0));
        m.paint(roof);
        const T = 0.16, edge = b.h - e * tan;
        [1, -1].forEach(k => {
            const a = at(-(L + e) * k, edge + T, (S + e) * k), c = at((L + e) * k, edge + T, (S + e) * k);
            const d = at((L + e) * k, top + T, 0), f = at(-(L + e) * k, top + T, 0);
            m.quad(a, c, d, f);
            const low = p => [p[0], p[1] - T, p[2]];
            m.quad(low(c), low(a), low(f), low(d));
            m.quad(low(a), low(c), c, a);
            m.quad(low(c), low(d), d, c);
            m.quad(low(f), low(a), a, f);
        });
        // Ridge cap
        const r0 = at(-(L + e), top + T + 0.03, 0), r1 = at(L + e, top + T + 0.03, 0);
        m.beam(r0, r1, 0.09);
    },

    parapet(m, b, wall, deck) {
        m.paint(deck).box(b.x, b.h, b.z, b.w, 0.12, b.d);
        m.paint(wall);
        m.box(b.x, b.h, b.z + b.d / 2 - 0.14, b.w, 0.45, 0.28); m.box(b.x, b.h, b.z - b.d / 2 + 0.14, b.w, 0.45, 0.28);
        m.box(b.x + b.w / 2 - 0.14, b.h, b.z, 0.28, 0.45, b.d); m.box(b.x - b.w / 2 + 0.14, b.h, b.z, 0.28, 0.45, b.d);
    },

    buildings(site) {
        const m = new MeshBuilder(), biome = BIOMES[site.biome], rng = new Random(77);
        BUILDINGS.forEach((b, id) => {
            const wall = biome.walls[id % biome.walls.length], roof = biome.roofs[id % biome.roofs.length];
            if (b.roof === 'carport') return Scenery.carport(m, b, id);
            m.paint('#a9a294').box(b.x, 0, b.z, b.w + 0.5, 0.22, b.d + 0.5);
            const walls = { home: wall, clinic: '#eef1ef', cafe: '#d98e4a', office: '#b9705a', school: '#d9b36c', market: '#e8e2d2', water: '#8fa6ad' }[b.type];
            m.paint(walls).box(b.x, 0, b.z, b.w, b.h, b.d);
            if (b.roof === 'ew' || b.roof === 'ns') Scenery.gable(m, b, walls, b.type === 'cafe' ? '#5c4a44' : roof);
            else Scenery.parapet(m, b, walls, '#bfbcb4');
            Scenery[b.type](m, b, id, rng);
        });
        Scenery.infrastructure(m);
        return m;
    },

    home(m, b, id, rng) {
        const front = b.z + b.d / 2, side = id % 2 ? 1 : -1;
        Scenery.windowsAlong(m, b, id, 's', 1.05, 1.25, 3, 1.35, 1);
        Scenery.windowsAlong(m, b, id, 'n', 1.05, 1.25, 3, 1.35);
        Scenery.windowsAlong(m, b, id, 'e', 1.05, 1.25, 2, 1.25);
        Scenery.windowsAlong(m, b, id, 'w', 1.05, 1.25, 2, 1.25);
        Scenery.door(m, b.x, front, 1.1, 2.2, ['#2f6d6a', '#a33f34', '#34506e'][id % 3]);
        m.paint('#a9a294').box(b.x, 0, front + 0.9, 3, 0.2, 1.8);
        m.paint('#cfc8ba').box(b.x, 0, front + 3.2, 1.3, 0.06, 3);
        m.paint('#f4f1e8').box(b.x - 1.35, 0.2, front + 1.6, 0.14, 2.3, 0.14).box(b.x + 1.35, 0.2, front + 1.6, 0.14, 2.3, 0.14);
        m.paint('#8a8f94').box(b.x, 2.5, front + 0.9, 3.1, 0.14, 1.9);
        m.paint('#ffd9a0', MAT.lamp, id).box(b.x + 0.95, 2, front + 0.12, 0.18, 0.28, 0.16);
        // Garden: hedges, a shed and a mailbox make each yard a little different.
        m.paint([0.55 + rng.next() * 0.2, 0, 0], MAT.leaf);
        for (let i = 0; i < 4; i++) m.blob(b.x + side * (b.w / 2 - 0.6 - i * 1.1), 0.45, front + 0.7, 0.62, 0.55, 0.55, 1, rng);
        m.paint('#8d6f52').box(b.x - side * (b.w / 2 + 2.2), 0, b.z - 2.5, 2.4, 2, 2.6);
        m.paint('#6a5a4c').box(b.x - side * (b.w / 2 + 2.2), 2, b.z - 2.5, 2.8, 0.16, 3);
        m.paint('#c94f3d').box(b.x + 1.6, 0.9, front + 4.9, 0.3, 0.3, 0.5);
        m.paint('#6b5a48').box(b.x + 1.6, 0, front + 4.9, 0.1, 0.9, 0.1);
    },

    clinic(m, b, id) {
        const front = b.z + b.d / 2;
        ['s', 'n'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1.2, 1.7, 6, 1.6, f === 's' ? 2 : -1));
        ['e', 'w'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1.2, 1.7, 4, 1.6));
        m.paint('#2f8f86').box(b.x, 3.35, front + 1.6, 5, 0.25, 3.2);
        m.paint('#dfe6e4').box(b.x - 2.2, 0, front + 2.9, 0.22, 3.35, 0.22).box(b.x + 2.2, 0, front + 2.9, 0.22, 3.35, 0.22);
        m.paint('#9ad0ff', MAT.window, id).box(b.x - 1.4, 0.2, front + 0.04, 2.4, 2.6, 0.14);
        m.paint('#2f8f86').box(b.x + 4.8, 2.6, front + 0.1, 1.9, 1.5, 0.2);
        m.paint('#ffffff', MAT.lamp, id).box(b.x + 4.8, 3.15, front + 0.22, 1.1, 0.36, 0.08).box(b.x + 4.8, 2.78, front + 0.22, 0.36, 1.1, 0.08);
        m.paint('#c5cbcc').box(b.x + 6.9, b.h + 0.1, b.z - 4.7, 1.4, 0.7, 1.4);
    },

    cafe(m, b, id) {
        const front = b.z + b.d / 2;
        m.paint('#22303a', MAT.window, id).box(b.x - 2.4, 0.7, front, 4.4, 2, 0.16).box(b.x + 3.4, 0.7, front, 2.6, 2, 0.16);
        Scenery.windowsAlong(m, b, id, 'e', 1.1, 1.4, 2, 1.5); Scenery.windowsAlong(m, b, id, 'w', 1.1, 1.4, 2, 1.5);
        Scenery.door(m, b.x + 1, front, 1.2, 2.3, '#5a2f28');
        for (let i = 0; i < 10; i++) {
            const x = b.x - 4.9 + i * 1.09;
            m.paint(i % 2 ? '#f6f0e2' : '#b8443a');
            m.quad([x - 0.54, 2.5, front + 1.6], [x + 0.55, 2.5, front + 1.6], [x + 0.55, 3.2, front + 0.05], [x - 0.54, 3.2, front + 0.05]);
        }
        [-3.6, 0, 3.6].forEach((dx, i) => {
            m.paint('#d8d0c0').cone(b.x + dx, 0.72, front + 3.2, 0.62, 0.62, 0.08, 10);
            m.paint('#6d6f72').box(b.x + dx, 0, front + 3.2, 0.1, 2.3, 0.1);
            m.paint(['#e0a53a', '#b8443a', '#2f8f86'][i]).cone(b.x + dx, 2.1, front + 3.2, 1.35, 0, 0.55, 8);
        });
    },

    office(m, b, id) {
        const front = b.z + b.d / 2;
        ['s', 'n'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1, 2.8, 5, 1.5, f === 's' ? 2 : -1));
        ['e', 'w'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1, 2.8, 4, 1.5));
        Scenery.door(m, b.x, front, 1.8, 2.8, '#4d3528');
        m.paint('#efe8d8');
        for (let i = 0; i < 4; i++) m.cone(b.x - 3 + i * 2, 0.4, front + 1.6, 0.26, 0.22, 3.7, 10);
        m.box(b.x, 4.1, front + 0.95, 7.4, 0.45, 2.1).box(b.x, 0, front + 1.2, 7.8, 0.4, 2.8);
        m.tri([b.x - 3.7, 4.55, front + 2], [b.x + 3.7, 4.55, front + 2], [b.x, 6, front + 2]);
        m.tri([b.x + 3.7, 4.55, front], [b.x - 3.7, 4.55, front], [b.x, 6, front]);
        m.quad([b.x - 3.7, 4.55, front + 2], [b.x, 6, front + 2], [b.x, 6, front], [b.x - 3.7, 4.55, front]);
        m.quad([b.x + 3.7, 4.55, front], [b.x, 6, front], [b.x, 6, front + 2], [b.x + 3.7, 4.55, front + 2]);
    },

    school(m, b, id) {
        const front = b.z + b.d / 2;
        ['s', 'n'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1.1, 2.4, 11, 2, f === 's' ? 5 : -1));
        ['e', 'w'].forEach(f => Scenery.windowsAlong(m, b, id, f, 1.1, 2.4, 5, 2));
        m.paint('#a84f3c').box(b.x, 0, front + 0.8, 5.4, 4.3, 1.8);
        m.paint('#9ad0ff', MAT.window, id).box(b.x, 0.2, front + 1.72, 3.6, 2.8, 0.1);
        m.paint('#ffffff', MAT.lamp, id).cone(b.x, 3.35, front + 1.75, 0.5, 0.5, 0.06, 14);
        m.paint('#c8ccd0', MAT.metal).box(b.x + 5, 0, front + 5, 0.14, 8, 0.14);
        m.paint('#e0a53a'); m.quad([b.x + 5.1, 6.6, front + 5], [b.x + 7.3, 6.5, front + 5.2], [b.x + 7.3, 7.7, front + 5.2], [b.x + 5.1, 7.8, front + 5]);
        m.quad([b.x + 7.3, 6.5, front + 5.2], [b.x + 5.1, 6.6, front + 5], [b.x + 5.1, 7.8, front + 5], [b.x + 7.3, 7.7, front + 5.2]);
        // Playground
        m.paint('#d8b98a').box(b.x - 10, 0, front + 4.6, 9, 0.08, 5.4);
        m.paint('#d2503f').beam([b.x - 13, 0, front + 3.4], [b.x - 13, 2.5, front + 4.6], 0.08).beam([b.x - 13, 0, front + 5.8], [b.x - 13, 2.5, front + 4.6], 0.08)
            .beam([b.x - 9.6, 0, front + 3.4], [b.x - 9.6, 2.5, front + 4.6], 0.08).beam([b.x - 9.6, 0, front + 5.8], [b.x - 9.6, 2.5, front + 4.6], 0.08).beam([b.x - 13, 2.5, front + 4.6], [b.x - 9.6, 2.5, front + 4.6], 0.08);
        m.paint('#3a78a8').beam([b.x - 7.6, 1.9, front + 4.6], [b.x - 5.9, 0.2, front + 4.6], 0.32);
        m.paint('#e0a53a').box(b.x - 8, 0, front + 4.6, 0.9, 1.8, 0.9);
    },

    market(m, b, id) {
        const front = b.z - b.d / 2; // faces the main road
        m.paint('#22303a', MAT.window, id);
        [-8.4, -4.2, 4.2, 8.4].forEach(dx => m.box(b.x + dx, 0.6, front, 3.4, 2.6, 0.16));
        m.box(b.x, 0.15, front, 3, 3, 0.18);
        Scenery.windowsAlong(m, b, id, 'e', 2.6, 1.2, 4, 2); Scenery.windowsAlong(m, b, id, 'w', 2.6, 1.2, 4, 2);
        m.paint('#3f8a4d').box(b.x, 3.7, front - 0.8, 22.5, 0.7, 1.6);
        m.paint('#f7f3e6', MAT.lamp, id).box(b.x, 4.5, front - 0.3, 7.5, 1.1, 0.35);
        m.paint('#3f8a4d');
        for (let i = 0; i < 6; i++) m.box(b.x - 2.7 + i * 1.08, 4.75, front - 0.52, 0.62, 0.62, 0.08);
        [-9, -6, 6].forEach((dx, i) => {
            m.paint('#8d6f52').box(b.x + dx, 0, front - 1.7, 2.2, 0.7, 1);
            m.paint(['#e08a2e', '#c9463a', '#7da63e'][i]).box(b.x + dx, 0.7, front - 1.7, 2, 0.22, 0.85);
        });
        m.paint('#c5cbcc').box(b.x + 10, b.h + 0.1, b.z - 6, 2, 1, 1.6);
        m.paint('#9aa0a3').box(b.x - 6, 0.2, b.z + b.d / 2, 3.2, 3.2, 0.2).box(b.x + 2, 0.2, b.z + b.d / 2, 3.2, 3.2, 0.2);
    },

    water(m, b, id) {
        Scenery.windowsAlong(m, b, id, 'n', 1.4, 1.3, 4, 1.5, 1); Scenery.windowsAlong(m, b, id, 's', 1.4, 1.3, 4, 1.5);
        Scenery.door(m, b.x - 1.6, b.z - b.d / 2, 1.3, 2.3, '#3a5a66', -1);
        const x = b.x + 12, z = b.z - 1; // water tower
        [[-1.9, -1.9], [1.9, -1.9], [1.9, 1.9], [-1.9, 1.9]].forEach(([i, j]) => m.paint('#7f8a90', MAT.metal).beam([x + i * 1.25, 0, z + j * 1.25], [x + i, 8.6, z + j], 0.13));
        m.paint('#d5dfe2').cone(x, 8.6, z, 2.4, 3.1, 0.9, 16).cone(x, 9.5, z, 3.1, 3.1, 3.2, 16).cone(x, 12.7, z, 3.25, 0, 1.4, 16);
        m.paint('#3a7ea1').cone(x, 10.5, z, 3.14, 3.14, 0.9, 16);
        m.paint('#6f7b80').cone(x, 0, z, 0.32, 0.32, 8.6, 8);
        m.paint('#3a7ea1').beam([b.x + b.w / 2, 0.7, b.z], [x, 0.7, z], 0.22);
    },

    carport(m, b, id) {
        const tilt = 7 * Solar.DEG, eq = Scenery.site.lat >= 0 ? 1 : -1;
        const y = z => b.h + 0.55 - (z - b.z) * Math.tan(tilt) * eq;
        m.paint('#e6e9ea', MAT.metal);
        for (let i = 0; i < 5; i++) {
            const x = b.x - b.w / 2 + 1.5 + i * (b.w - 3) / 4;
            m.box(x, 0, b.z, 0.32, b.h + 0.3, 0.32);
            m.beam([x, y(b.z - b.d / 2 + 0.4), b.z - b.d / 2 + 0.4], [x, y(b.z + b.d / 2 - 0.4), b.z + b.d / 2 - 0.4], 0.12);
        }
        [-0.44, 0, 0.44].forEach(k => m.beam([b.x - b.w / 2 + 0.3, y(b.z + k * b.d) + 0.12, b.z + k * b.d], [b.x + b.w / 2 - 0.3, y(b.z + k * b.d) + 0.12, b.z + k * b.d], 0.07));
        const colors = ['#d9dde0', '#3a78a8', '#c14b3c', '#e6e2d6', '#4b8a63'];
        for (let i = 0; i < 8; i++) {
            const x = b.x - 10.5 + i * 3;
            m.paint('#f2f4f4').box(x - 1.5, 0, b.z, 0.42, 1.5, 0.3);
            m.paint('#46d6b8', MAT.lamp, id).box(x - 1.5, 1.05, b.z + 0.16, 0.26, 0.26, 0.04).box(x - 1.5, 1.05, b.z - 0.16, 0.26, 0.26, 0.04);
            if (i % 4 !== 3) Scenery.car(m, x, b.z + 3, 0, colors[i % 5]);
            if (i % 3 !== 1) Scenery.car(m, x, b.z - 3, Math.PI, colors[(i + 2) % 5]);
        }
    },

    // Car centred on (x, z), nose towards +z when yaw is 0.
    car(m, x, z, yaw, color) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const at = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
        const part = (dx, y, dz, w, h, d) => { const p = at(dx, dz); m.box(p[0], y, p[1], w, h, d, yaw); };
        m.paint(color, MAT.metal); part(0, 0.32, 0, 1.75, 0.62, 4.1);
        m.paint('#1d2a33', MAT.metal); part(0, 0.94, -0.25, 1.5, 0.52, 2.1);
        m.paint(color, MAT.metal); part(0, 1.42, -0.25, 1.44, 0.08, 1.85);
        m.paint('#23262a');
        [[-0.8, 1.25], [0.8, 1.25], [-0.8, -1.25], [0.8, -1.25]].forEach(([i, j]) => part(i, 0, j, 0.26, 0.62, 0.66));
        m.paint('#fff2cf', MAT.lamp, 15); part(-0.55, 0.58, 2.05, 0.34, 0.18, 0.06); part(0.55, 0.58, 2.05, 0.34, 0.18, 0.06);
        m.paint('#ff4a34', MAT.lamp, 15); part(-0.6, 0.6, -2.05, 0.34, 0.16, 0.06); part(0.6, 0.6, -2.05, 0.34, 0.16, 0.06);
    },

    // Poles, wires, lamps, the control hub and the utility line.
    infrastructure(m) {
        const wire = (a, b, sag) => {
            m.paint('#33383c');
            for (let i = 0, n = 5; i < n; i++) {
                const f = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
                m.beam(f(i / n), f((i + 1) / n), 0.035);
            }
        };
        Scenery.dressing(m);
        Grid.poles.forEach(([x, z]) => {
            m.paint('#6e5a45').cone(x, 0, z, 0.17, 0.12, 7.6, 7);
            m.paint('#5a4a3a').box(x, 6.9, z, 1.5, 0.16, 0.16).box(x, 6.9, z, 0.16, 0.16, 1.5);
        });
        Grid.spans.forEach(([a, b]) => wire(a, b, Math.hypot(a[0] - b[0], a[2] - b[2]) * 0.028));
        Grid.towers.forEach(([x, z, y]) => {
            const h = 19;
            m.paint('#8d969b', MAT.metal);
            [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, j]) => m.beam([x + i * 1.9, y, z + j * 1.9], [x + i * 0.35, y + h, z + j * 0.35], 0.11));
            for (let k = 0; k < 4; k++) {
                const t = k / 4, u = (k + 1) / 4, r = v => 1.9 - 1.55 * v;
                m.beam([x - r(t), y + h * t, z - r(t)], [x + r(u), y + h * u, z - r(u)], 0.06).beam([x + r(t), y + h * t, z + r(t)], [x - r(u), y + h * u, z + r(u)], 0.06);
            }
            m.box(x, y + h - 2.6, z, 6.4, 0.2, 0.2).box(x, y + h - 0.6, z, 4.4, 0.2, 0.2);
        });
        for (let x = -78; x <= 78; x += 26) {
            m.paint('#4b5358', MAT.metal).cone(x, 0, 5, 0.1, 0.07, 5.4, 6).beam([x, 5.35, 5], [x, 5.5, 3.6], 0.05);
            m.paint('#ffe2ae', MAT.lamp, 15).box(x, 5.34, 3.5, 0.36, 0.12, 0.7);
        }
        // Control hub: small building, transformer, fence.
        const { x, z } = HUB;
        m.paint('#b9b6ad').box(x, 0, z, 9, 0.16, 8);
        m.paint('#30475a').box(x - 1.6, 0.16, z, 4.2, 3, 4.4);
        m.paint('#dfe3e4').box(x - 1.6, 3.16, z, 4.7, 0.2, 4.9);
        m.paint('#22303a', MAT.window, 14).box(x - 1.6, 1.2, z + 2.2, 2.6, 1.1, 0.1);
        m.paint('#f0b429', MAT.lamp, 14).box(x - 1.6, 2.6, z + 2.24, 2.2, 0.24, 0.08);
        m.paint('#7f8c86', MAT.metal).box(x + 2.6, 0.16, z + 0.8, 1.9, 1.9, 1.7);
        m.paint('#6d7973', MAT.metal);
        for (let i = 0; i < 5; i++) m.box(x + 2 + i * 0.3, 0.4, z + 1.8, 0.08, 1.4, 0.4);
        m.paint('#a5633f'); [-0.5, 0, 0.5].forEach(k => m.cone(x + 2.6 + k, 2.06, z + 0.8, 0.13, 0.08, 0.7, 6));
        m.paint('#c8ccd0', MAT.metal).cone(x - 3, 3.3, z - 1.4, 0.06, 0.04, 4, 5);
        m.paint('#d4d0c4');
        PADS.forEach(p => m.box(p.x, 0, p.z, 6.4, 0.18, 4.6));
    },

    // Fences, garden beds, benches, rocks and flowers: nothing that casts meaningful shade.
    dressing(m) {
        const rng = new Random(812);
        m.paint('#a08a6c');
        const rail = (x0, z0, x1, z1) => {
            const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 4));
            for (let i = 0; i <= n; i++) m.box(lerpNum(x0, x1, i / n), 0, lerpNum(z0, z1, i / n), 0.14, 1.05, 0.14);
            [0.5, 0.9].forEach(y => m.beam([x0, y, z0], [x1, y, z1], 0.045));
        };
        rail(-71, 10.5, -9.5, 10.5); rail(-71, 10.5, -71, 62); rail(-71, 62, -9.5, 62); rail(-9.5, 10.5, -9.5, 38); rail(-9.5, 47, -9.5, 62);
        rail(-70, -28, -46, -28); rail(-46, -26, -26, -26);
        // Vegetable beds behind the front row of homes
        [[-58, -24], [-40, -23.6], [-14, -24]].forEach(([x, z]) => {
            for (let i = 0; i < 3; i++) {
                m.paint('#5b4433').box(x, 0, z + i * 1.5, 5, 0.22, 0.9);
                for (let k = 0; k < 6; k++) m.paint([0.3 + rng.next() * 0.1, 0.5 + rng.next() * 0.15, 0.22]).blob(x - 2 + k * 0.8, 0.36, z + i * 1.5, 0.26, 0.24, 0.26, 0, rng);
            }
        });
        const clear = (x, z) => Math.abs(z) > 7 && Math.abs(x) > 6 && !(x < -9 && z > 9 && z < 63) && !(x > 8 && z > 24)
            && !BUILDINGS.some(b => Math.abs(x - b.x) < b.w / 2 + 2.6 && Math.abs(z - b.z) < b.d / 2 + 4);
        const blooms = ['#f0c541', '#e86f5a', '#f3efe2', '#b684d6', '#f09ab0'];
        for (let i = 0, n = 0; i < 900 && n < 170; i++) {
            const x = rng.range(-82, 82), z = rng.range(-72, 78);
            if (!clear(x, z)) continue;
            n++;
            if (n % 9 === 0) m.paint('#8f8a80').blob(x, 0.12, z, 0.7, 0.45, 0.6, 0, rng, 0.3);
            else if (n % 4 === 0) m.paint([0.4 + rng.next() * 0.4, 0, 0], MAT.leaf).blob(x, 0.4, z, 0.9, 0.7, 0.9, 1, rng, 0.2);
            else {
                m.paint(blooms[n % 5]);
                for (let k = 0; k < 5; k++) m.cone(x + rng.range(-0.9, 0.9), 0.1, z + rng.range(-0.9, 0.9), 0.05, 0.17, 0.26, 5);
            }
        }
        m.paint('#8d6f52');
        [[-24, 6.4], [-50, 6.4], [46, -6.3], [16, -6.3], [62, -6.3]].forEach(([x, z]) => {
            const k = z > 0 ? 1 : -1;
            m.box(x, 0.42, z, 2, 0.1, 0.6).box(x, 0.5, z + 0.3 * k, 2, 0.6, 0.08).box(x - 0.8, 0, z, 0.1, 0.42, 0.5).box(x + 0.8, 0, z, 0.1, 0.42, 0.5);
        });
    },

    // ---- trees --------------------------------------------------------------------

    broad(m, x, y, z, h, rng, trim) {
        const H = trim ? h * 0.55 : h, r = 1.1 + h * 0.21;
        m.paint('#6b523c').cone(x, y, z, 0.12 + h * 0.022, 0.09 + h * 0.012, H * 0.5, 6);
        m.paint([0.35 + rng.next() * 0.4, 0, 0], MAT.leaf);
        m.blob(x, y + H * 0.58, z, r, H * 0.36, r, 1, rng);
        m.color = [0.5 + rng.next() * 0.45, 0, 0];
        m.blob(x + r * 0.3, y + H * 0.76, z - r * 0.18, r * 0.62, H * 0.24, r * 0.62, 1, rng);
    },

    tree(m, kind, x, y, z, h, rng) {
        if (kind === 'pine') {
            m.paint('#5f4a38').cone(x, y, z, 0.24, 0.14, h * 0.35, 5);
            const g = 0.24 + rng.next() * 0.1;
            for (let i = 0; i < 3; i++) m.paint([0.13, g + i * 0.03, 0.17], MAT.evergreen).cone(x, y + h * (0.18 + i * 0.24), z, h * (0.25 - i * 0.055), 0, h * 0.4, 7, i);
        } else if (kind === 'palm') {
            const lean = rng.range(-0.12, 0.12) * h, top = [x + lean, y + h, z + lean * 0.5];
            m.paint('#8b735a').beam([x, y, z], [x + lean * 0.35, y + h * 0.5, z], 0.17).beam([x + lean * 0.35, y + h * 0.5, z], top, 0.13);
            m.paint([0.2, 0.46 + rng.next() * 0.1, 0.17], MAT.evergreen);
            for (let i = 0; i < 8; i++) {
                const a = i / 8 * 6.283 + rng.next(), c = Math.cos(a), s = Math.sin(a), L = 2.3 + rng.next() * 0.8;
                const mid = [top[0] + c * L * 0.55, top[1] + 0.45, top[2] + s * L * 0.55], tip = [top[0] + c * L, top[1] - 0.8, top[2] + s * L];
                const w = [-s * 0.38, 0, c * 0.38];
                const l = Vec.add(mid, w), r = Vec.add(mid, w, -1);
                m.tri(top, l, r); m.tri(top, r, l); m.tri(l, tip, r); m.tri(r, tip, l);
            }
        } else if (kind === 'saguaro') {
            m.paint([0.33, 0.46, 0.28], MAT.matte).cone(x, y, z, 0.3, 0.24, h * 0.55, 7);
            [[1, 0.24], [-1, 0.32]].forEach(([k, t]) => m.beam([x, y + h * t * 0.8, z], [x + k * 0.95, y + h * t * 0.8, z], 0.17).beam([x + k * 0.95, y + h * t * 0.76, z], [x + k * 0.95, y + h * (t * 0.8 + 0.17), z], 0.17));
        } else if (kind === 'scrub') {
            m.paint([0.4 + rng.next() * 0.5, 0, 0], MAT.leaf).blob(x, y + 0.5, z, 1.2, 0.9, 1.2, 0, rng, 0.25);
        } else if (kind === 'stone') {
            m.paint('#6d5644').cone(x, y, z, 0.24, 0.15, h * 0.75, 5);
            m.paint([0.23, 0.36, 0.2], MAT.evergreen).blob(x, y + h * 0.86, z, h * 0.4, h * 0.16, h * 0.4, 1, rng);
        } else {
            m.paint('#6b523c').cone(x, y, z, 0.24, 0.16, h * 0.45, 5);
            m.paint([0.35 + rng.next() * 0.5, 0, 0], MAT.leaf).blob(x, y + h * 0.62, z, h * 0.33, h * 0.38, h * 0.33, 1, rng);
        }
    },

    trees(site, townTrees) {
        const m = new MeshBuilder(), rng = new Random(4242), biome = BIOMES[site.biome];
        townTrees.forEach(t => Scenery.broad(m, t.x, 0, t.z, t.h, rng, t.trim));
        let placed = 0;
        for (let i = 0; i < 1500 && placed < 280; i++) {
            const a = rng.next() * 6.283, r = 88 + Math.pow(rng.next(), 0.8) * 200;
            const x = Math.cos(a) * r, z = Math.sin(a) * r, y = Scenery.height(site, x, z);
            if (y < -0.4 || Math.abs(z) < 9 || Math.abs(x) < 9 || y > 40) continue;
            if (Math.abs(Scenery.height(site, x + 3, z) - y) + Math.abs(Scenery.height(site, x, z + 3) - y) > 3) continue;
            if (Grid.towers.some(t => Math.hypot(t[0] - x, t[1] - z) < 9)) continue;
            Scenery.tree(m, biome.far[placed % biome.far.length], x, y - 0.1, z, rng.range(6, 11), rng);
            placed++;
        }
        return m;
    },

    // ---- things the player builds ---------------------------------------------------

    slab(m, t, thick, edge) {
        const at = (i, j, k) => [
            t.c[0] + t.u[0] * i * t.hu + t.v[0] * j * t.hv + t.n[0] * k,
            t.c[1] + t.u[1] * i * t.hu + t.v[1] * j * t.hv + t.n[1] * k,
            t.c[2] + t.u[2] * i * t.hu + t.v[2] * j * t.hv + t.n[2] * k];
        // u × v points along -n or +n depending on the azimuth convention; keep the glass outward.
        const flip = Vec.dot(Vec.cross(t.u, t.v), t.n) < 0;
        const q = (a, b, c, d, w, h) => flip ? m.quad(b, a, d, c, w, h) : m.quad(a, b, c, d, w, h);
        m.paint('#10203f', MAT.solar);
        q(at(-1, -1, thick), at(1, -1, thick), at(1, 1, thick), at(-1, 1, thick), t.hu * 2, t.hv * 2);
        m.paint(edge || '#9aa3aa', MAT.metal);
        q(at(1, -1, 0), at(-1, -1, 0), at(-1, 1, 0), at(1, 1, 0));
        q(at(-1, -1, 0), at(1, -1, 0), at(1, -1, thick), at(-1, -1, thick));
        q(at(1, 1, 0), at(-1, 1, 0), at(-1, 1, thick), at(1, 1, thick));
        q(at(1, -1, 0), at(1, 1, 0), at(1, 1, thick), at(1, -1, thick));
        q(at(-1, 1, 0), at(-1, -1, 0), at(-1, -1, thick), at(-1, 1, thick));
    },

    equipment(sim) {
        const m = new MeshBuilder();
        sim.arrays.forEach(a => {
            const spot = sim.town.byId[a.spot], tracker = a.design.mount === 'tracker';
            sim.town.tables(spot, a.design, 0).forEach(t => {
                if (tracker) m.pivot = [t.c[0], t.c[1], t.c[2], 1];
                Scenery.slab(m, t, 0.06);
                if (tracker) {
                    m.paint('#7f8a90', MAT.metal).beam([t.c[0], t.c[1] - 0.1, t.c[2] - t.hu], [t.c[0], t.c[1] - 0.1, t.c[2] + t.hu], 0.08);
                    m.pivot = [0, 0, 0, 0];
                }
                if (spot.kind === 'ground') {
                    m.paint('#8b949a', MAT.metal);
                    [-0.75, 0, 0.75].forEach(k => {
                        const p = Vec.add(t.c, t.u, k * t.hu);
                        m.box(p[0], 0, p[2], 0.14, p[1] - 0.1, 0.14);
                    });
                } else if (spot.kind === 'flat') {
                    m.paint('#7f8a90');
                    [-0.8, -0.3, 0.3, 0.8].forEach(k => { const p = Vec.add(t.c, t.u, k * t.hu); m.box(p[0], spot.y + 0.1, p[2], 0.12, 0.42, 1.3); });
                }
            });
            if (spot.kind === 'ground') {
                m.paint('#e6e9ea').box(spot.x + 4.2, 0.35, spot.z + 4.3, 0.7, 0.95, 0.35);
                m.paint('#3ddc97', MAT.lamp, 14).box(spot.x + 4.2, 1, spot.z + 4.49, 0.16, 0.12, 0.04);
            }
        });
        sim.batteries.forEach(b => {
            const s = sim.town.byId[b.spot], y = 0.18;
            if (b.type === 'container') {
                m.paint('#eef1f1').box(s.x, y, s.z, 6, 2.6, 2.5);
                m.paint('#c9d0d2');
                for (let i = 0; i < 5; i++) m.box(s.x - 2.3 + i * 1.15, y + 0.2, s.z + 1.27, 1, 2.2, 0.06);
                m.paint('#7f8a90'); [-1.6, 0.4].forEach(k => m.box(s.x + k, y + 2.6, s.z, 1.3, 0.35, 1.6));
                m.paint('#0b3b3a', MAT.led).box(s.x + 2.72, y + 0.45, s.z + 1.29, 0.24, 1.7, 0.08);
                m.paint('#f0b429').box(s.x, y + 2.35, s.z + 1.3, 5.9, 0.1, 0.03);
            } else {
                [-1.05, 1.05].forEach((k, i) => {
                    m.paint('#eef1f1').box(s.x + k, y, s.z, 1.7, 2.2, 1.2);
                    m.paint('#c9d0d2').box(s.x + k, y + 0.15, s.z + 0.62, 1.45, 1.85, 0.05);
                    if (i) m.paint('#0b3b3a', MAT.led).box(s.x + k + 0.45, y + 0.4, s.z + 0.66, 0.18, 1.3, 0.05);
                });
                m.paint('#f0b429').box(s.x, y + 2.02, s.z + 0.66, 3.6, 0.07, 0.03);
            }
        });
        return m;
    },

    // Movers share one origin-centred mesh each and are placed with a matrix.
    movers() {
        const cars = ['#c14b3c', '#3a78a8', '#e6e2d6', '#4b8a63', '#d9a23b'].map(c => { const m = new MeshBuilder(); Scenery.car(m, 0, 0, 0, c); return m; });
        const people = [['#c9564a', '#3a4a5c'], ['#e0a53a', '#5a4a3a'], ['#3f8a86', '#2f3a48'], ['#7a5aa0', '#6a6456']].map(([shirt, trousers], i) => {
            const m = new MeshBuilder(), skin = ['#8d5a3b', '#e0ac84', '#c68a5e', '#5f3d2a'][i];
            m.paint(trousers).box(-0.12, 0, 0, 0.17, 0.75, 0.2).box(0.12, 0, 0, 0.17, 0.75, 0.2);
            m.paint(shirt).box(0, 0.72, 0, 0.5, 0.62, 0.28);
            m.paint(skin).box(0, 1.38, 0, 0.27, 0.3, 0.27);
            m.paint('#3a2c22').box(0, 1.62, -0.02, 0.3, 0.1, 0.3);
            return m;
        });
        const bird = new MeshBuilder();
        bird.paint('#dfe5e6');
        [-1, 1].forEach(k => {
            const inner = [k * 0.5, 0.2, -0.02], tip = [k * 1.15, 0.24, -0.3];
            [[[0, 0, 0.16], [0, 0, -0.2], inner], [[k * 0.45, 0.19, 0.12], [k * 0.45, 0.19, -0.16], tip]].forEach(t => { bird.tri(...t); bird.tri(t[1], t[0], t[2]); });
        });
        return { cars, people, bird };
    }
};

// The wires. Every building hangs off a pole line that leads back to the hub, and energy
// pulses travel these same paths.
const Grid = { build(site) {
    const Y = 6.95, trunkX = 7;
    const lineA = -7, lineC = -28.5;
    const poles = [], spans = [];
    const row = (z, xs) => {
        xs.forEach((x, i) => { poles.push([x, z]); if (i) spans.push([[xs[i - 1], Y, z], [x, Y, z]]); });
    };
    row(lineA, [-62, -44, -26, -8, trunkX, 24, 41, 58]);
    row(lineC, [-57, -38, -20, trunkX, 20, 34]);
    const trunk = [lineC, -18, lineA, 7.5, 24, 38];
    trunk.forEach((z, i) => {
        if (z !== lineC && z !== lineA) poles.push([trunkX, z]);
        if (i) spans.push([[trunkX, Y, trunk[i - 1]], [trunkX, Y, z]]);
    });
    const hubTop = [HUB.x + 2.6, 2.8, HUB.z + 0.8];
    spans.push([[trunkX, Y, 38], hubTop]);
    const paths = {};
    BUILDINGS.forEach(b => {
        const top = [b.x, b.h + (b.roof === 'ew' || b.roof === 'ns' ? 0.4 : 0.5), b.z];
        const trunkLine = z => [[trunkX, Y, z], [trunkX, Y, 38], hubTop];
        let drop, route;
        if (b.id === 'ev') {
            drop = [b.x - b.w / 2 + 1.5, b.h + 0.6, b.z];
            route = [[36, 0.35, 45], [HUB.x + 6, 0.35, 45], hubTop];
        } else if (b.id === 'market' || b.id === 'water') {
            drop = [b.x, b.h + 0.6, b.z - b.d / 2];
            const x = b.id === 'market' ? 24 : 58;
            route = [[x, Y, lineA], ...trunkLine(lineA)];
        } else {
            const back = b.z < -30, line = back ? lineC : lineA;
            const edge = b.z + b.d / 2;
            drop = [b.x, top[1] - 0.6, edge];
            route = [[b.x, Y - 0.25, line], ...trunkLine(line)];
        }
        if (b.id !== 'ev') spans.push([route[0], drop]);
        paths[b.id] = [top, drop, ...route];
    });
    const towers = [[84, 66], [128, 104], [178, 146], [232, 192]].map(([x, z]) => [x, z, Math.max(0, Scenery.height(site, x, z))]);
    const ends = [];
    [-2.6, 2.6].forEach(dx => {
        let last = [HUB.x + 2.6 + dx * 0.15, 2.9, HUB.z + 0.8];
        const pole = [40, 9, 57];
        spans.push([last, [pole[0] + dx * 0.3, pole[1], pole[2]]]);
        last = [pole[0] + dx * 0.3, pole[1], pole[2]];
        towers.forEach(t => { const next = [t[0] + dx, t[2] + 16.4, t[1]]; spans.push([last, next]); last = next; });
        ends.push(last);
    });
    poles.push([40, 57]);
    paths.utility = [hubTop, [40, 9, 57], ...towers.map(t => [t[0], t[2] + 16.4, t[1]])];
    paths.field = z => [[-15, 0.5, z], [-8, 0.5, z], [-8, 0.5, 44], [HUB.x - 5, 0.5, 44], hubTop];
    Object.assign(Grid, { poles, spans, paths, towers, hubTop });
} };

Object.assign(window, { Scenery, BIOMES, Grid });
