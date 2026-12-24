// Weather for one game day. Each day is the average day of its month, with believable
// minute-to-minute clouds whose daily total still lands on the measured climatology.

const STEPS_PER_DAY = 288; // five minutes each

// Small deterministic random generator, so a saved game replays the same weather.
class Random {
    constructor(seed) { this.s = seed >>> 0; }
    next() {
        this.s = (this.s + 0x6D2B79F5) >>> 0;
        let t = this.s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(a, b) { return a + (b - a) * this.next(); }
    static hash(a, b) {
        let h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15, 0xC2B2AE35);
        h ^= h >>> 13;
        return Math.imul(h, 0x27D4EB2F) >>> 0;
    }
}

const Weather = {
    // Coolest near 5:30, warmest near 15:00.
    airTemp(lo, hi, h) {
        const mean = (hi + lo) / 2, amp = (hi - lo) / 2;
        let phase;
        if (h >= 5.5 && h <= 15) phase = -Math.cos(Math.PI * (h - 5.5) / 9.5);
        else phase = Math.cos(Math.PI * ((h > 15 ? h - 15 : h + 9)) / 14.5);
        return mean + amp * phase;
    },

    // kind: 'normal' | 'storm' | 'heat' | 'dust'
    makeDay(site, month, seed, kind, windowHours) {
        const rng = new Random(seed);
        const doy = Solar.MONTH_DOY[month];
        const base = Math.min(1.02, YieldModel.clearness(site, month));
        const spread = 0.35 * Math.min(base, Math.max(0.05, 1 - base));
        let target = base + rng.range(-spread, spread);
        if (kind === 'heat') target = Math.max(target, Math.min(1, base * 1.1));
        const wetness = Math.min(0.75, site.rain[month] * 0.16);
        const rainy = kind === 'normal' && rng.next() < wetness;
        // Wet days are darker, so dry ones run a touch brighter to keep the monthly mean.
        target = rainy ? Math.min(0.62, target * 0.8) : target + (base - Math.min(0.62, base * 0.8)) * wetness;

        // Layered smooth noise stands in for passing clouds.
        const layers = [3, 9, 26, 60].map(n => ({ n, v: Array.from({ length: n + 2 }, () => rng.range(-1, 1)) }));
        const noise = x => layers.reduce((sum, l, i) => {
            const p = x * l.n, k = Math.floor(p), f = p - k, s = f * f * (3 - 2 * f);
            return sum + (l.v[k] * (1 - s) + l.v[k + 1] * s) * [0.5, 0.45, 0.35, 0.2][i];
        }, 0);
        const amp = 0.75 * Math.sqrt(Math.max(0, Math.min(base, 1 - base * 0.95))) + 0.04;

        const kc = [], ghiClear = [], temp = [], rain = [];
        const shift = kind === 'heat' ? 5 : rng.range(-1.5, 1.5);
        for (let i = 0; i < STEPS_PER_DAY; i++) {
            const h = (i + 0.5) / 12;
            ghiClear.push(Solar.clearSkyGHI(Solar.sunPosition(site, doy, h).cosz));
            kc.push(noise(h / 24) * amp);
            temp.push(Weather.airTemp(site.lo[month], site.hi[month], h) + shift);
        }
        // Slide the whole series until its light-weighted mean hits the target.
        const total = ghiClear.reduce((a, b) => a + b, 0);
        let offset = target;
        const clampKc = v => Math.max(0.12, Math.min(1.03, v));
        for (let k = 0; k < 12; k++) {
            const got = kc.reduce((s, v, i) => s + clampKc(v + offset) * ghiClear[i], 0) / total;
            offset += (target - got) * 1.2;
        }
        for (let i = 0; i < STEPS_PER_DAY; i++) {
            const h = (i + 0.5) / 12;
            let v = clampKc(kc[i] + offset);
            let r = rainy && v < 0.62 ? Math.min(1, (0.62 - v) * 3) : 0;
            if (kind === 'storm') {
                const w = Weather.window(h, windowHours[0] - 1.5, Math.min(23.9, windowHours[1]), 1.5);
                v = v * (1 - w) + (0.16 + 0.1 * noise(h / 24 + 0.003)) * w;
                v = Math.max(0.08, v);
                r = Math.max(r, w);
            }
            if (kind === 'dust') v *= 1 - 0.55 * Weather.window(h, 14, 17, 1);
            kc[i] = v;
            rain.push(r);
        }
        // Match the month's measured diffuse share, adjusted for how clear today is.
        let erbs = 0, ghi = 0;
        for (let i = 0; i < STEPS_PER_DAY; i++) {
            const irr = Solar.splitIrradiance(ghiClear[i] * kc[i], Solar.sunPosition(site, doy, (i + 0.5) / 12).cosz, doy);
            erbs += irr.dhi; ghi += irr.ghi;
        }
        const usual = site.dhi[month] / site.ghi[month];
        const wanted = Math.min(0.97, usual + (1 - usual) * Math.max(-0.4, Math.min(1, (base - ghi / total) / base)));
        const diffuseScale = Math.max(0.5, Math.min(1.2, wanted / (erbs / ghi)));
        const wind = site.wind[month] * rng.range(0.75, 1.25);
        const snowy = temp[STEPS_PER_DAY / 2] < 0.5 && rain.some(r => r > 0.05);
        return { kind, diffuseScale, kc, temp, rain, wind, rainy: rain.some(r => r > 0.05), snowy };
    },

    // 1 inside [a, b], easing to 0 over `ease` hours outside it.
    window(h, a, b, ease) {
        return Math.max(0, Math.min(1, Math.min((h - a) / ease + 1, (b - h) / ease + 1)));
    },

    // Cloud cover (0..1) that would give this clearness, inverting Kasten and Czeplak.
    cloudCover(kc) {
        return Math.pow(Math.max(0, Math.min(1, (1 - kc) / 0.78)), 1 / 2.2);
    }
};

Object.assign(window, { Weather, Random, STEPS_PER_DAY });
