// Draws the town: sky, sun, shadows, weather, buildings, equipment and energy flow.

const FLOW_COLORS = { solar: [1.0, 0.70, 0.12], battery: [0.12, 0.92, 0.78], grid: [0.70, 0.48, 1.0] };

const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Colours of the sky and sunlight by solar altitude, in linear light.
const SKY_KEYS = [
    { alt: -14, zenith: [0.006, 0.011, 0.030], horizon: [0.016, 0.026, 0.055], sun: [0, 0, 0], glow: [0, 0, 0], ambient: [0.075, 0.10, 0.19] },
    { alt: -5, zenith: [0.020, 0.036, 0.095], horizon: [0.20, 0.12, 0.13], sun: [0, 0, 0], glow: [0.35, 0.12, 0.05], ambient: [0.10, 0.125, 0.21] },
    { alt: 0, zenith: [0.060, 0.11, 0.25], horizon: [0.62, 0.31, 0.19], sun: [0.25, 0.08, 0.02], glow: [1.0, 0.42, 0.14], ambient: [0.19, 0.20, 0.27] },
    { alt: 6, zenith: [0.090, 0.19, 0.42], horizon: [0.68, 0.46, 0.32], sun: [2.1, 1.05, 0.45], glow: [0.95, 0.55, 0.24], ambient: [0.23, 0.27, 0.36] },
    { alt: 18, zenith: [0.090, 0.23, 0.54], horizon: [0.52, 0.58, 0.60], sun: [3.0, 2.15, 1.35], glow: [0.60, 0.48, 0.32], ambient: [0.25, 0.31, 0.42] },
    { alt: 45, zenith: [0.075, 0.22, 0.56], horizon: [0.44, 0.60, 0.72], sun: [3.1, 2.75, 2.2], glow: [0.40, 0.38, 0.32], ambient: [0.26, 0.34, 0.47] },
    { alt: 90, zenith: [0.070, 0.21, 0.55], horizon: [0.42, 0.59, 0.73], sun: [3.2, 2.95, 2.5], glow: [0.36, 0.35, 0.32], ambient: [0.27, 0.35, 0.48] }
];

const QUALITY = [
    { dpr: 0.75, samples: 0, shadow: 1024, soft: 0, bloom: false },
    { dpr: 1, samples: 2, shadow: 1024, soft: 1, bloom: false },
    { dpr: 1.5, samples: 4, shadow: 2048, soft: 1, bloom: true },
    { dpr: 2, samples: 4, shadow: 2048, soft: 1, bloom: true }
];

class Camera {
    constructor(site) {
        const north = site.lat >= 0;
        this.home = { x: -4, z: 2, yaw: north ? 0.42 : Math.PI + 0.42, pitch: 0.56, dist: 132 };
        this.goal = Object.assign({}, this.home);
        this.now = Object.assign({}, this.home, { dist: 190, pitch: 0.3 });
        this.shift = [0, 0];
        this.shiftGoal = [0, 0];
        this.spin = 0;
        this.fit = 1;
    }

    clamp() {
        const g = this.goal;
        g.pitch = Math.max(0.1, Math.min(1.45, g.pitch));
        g.dist = Math.max(22, Math.min(230, g.dist));
        g.x = Math.max(-85, Math.min(85, g.x));
        g.z = Math.max(-80, Math.min(80, g.z));
    }

    update(dt) {
        this.goal.yaw += this.spin * dt;
        this.clamp();
        const k = 1 - Math.exp(-dt * 7);
        ['x', 'z', 'yaw', 'pitch', 'dist'].forEach(p => { this.now[p] += (this.goal[p] - this.now[p]) * k; });
        [0, 1].forEach(i => { this.shift[i] += (this.shiftGoal[i] - this.shift[i]) * k; });
    }

    matrices(aspect) {
        const n = this.now, dist = n.dist * this.fit;
        const at = [n.x, 2, n.z];
        const eye = [
            n.x + Math.sin(n.yaw) * Math.cos(n.pitch) * dist,
            Math.max(1.6, 2 + Math.sin(n.pitch) * dist),
            n.z + Math.cos(n.yaw) * Math.cos(n.pitch) * dist
        ];
        const view = Mat4.lookAt(eye, at, [0, 1, 0]);
        const proj = Mat4.perspective(0.72, aspect, 0.8, 1400, this.shift[0], this.shift[1]);
        this.eye = eye;
        this.viewProj = Mat4.multiply(proj, view);
        this.inverse = Mat4.invert(this.viewProj);
        return this.viewProj;
    }

    // Slide across the ground by a drag measured in CSS pixels.
    pan(dx, dy, height) {
        const n = this.goal, k = n.dist * this.fit * 0.78 / height;
        const c = Math.cos(n.yaw), s = Math.sin(n.yaw), up = 1 / Math.max(0.35, Math.sin(n.pitch));
        n.x -= (dx * c + dy * up * s) * k;
        n.z -= (-dx * s + dy * up * c) * k;
        this.clamp();
    }

    focus(x, z, dist) {
        this.goal.x = x; this.goal.z = z;
        if (dist) this.goal.dist = dist;
    }
}

class World {
    constructor(canvas, sim, quality) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
        if (!gl) throw new Error('WebGL2 is not available');
        this.gl = gl;
        this.level = quality;
        this.time = 0;
        this.night = 0;
        this.cloud = 0;
        this.flash = 0;
        this.lit = new Float32Array(16).fill(1);
        this.sunOverride = null;
        this.preview = [];
        this.pulsePhase = {};
        const names = ['aPos', 'aNormal', 'aColor', 'aUV', 'aMat', 'aPivot'];
        const S = SHADERS;
        this.programs = {
            world: new Program(gl, S.world.vertex, S.world.fragment, names),
            depth: new Program(gl, S.depth.vertex, S.depth.fragment, names),
            sky: new Program(gl, S.sky.vertex, S.sky.fragment, ['aPos']),
            overlay: new Program(gl, S.overlay.vertex, S.overlay.fragment, ['aPos', 'aColor', 'aUV']),
            pulse: new Program(gl, S.pulse.vertex, S.pulse.fragment, ['aPos', 'aColor']),
            rain: new Program(gl, S.rain.vertex, S.rain.fragment, ['aSeed']),
            blur: new Program(gl, S.copy.vertex, S.copy.blur, ['aPos']),
            final: new Program(gl, S.copy.vertex, S.copy.final, ['aPos'])
        };
        this.screen = this.dynamic([[0, 2, 0]], 8);
        this.fill(this.screen, new Float32Array([-1, -1, 3, -1, -1, 3]));
        this.overlayMesh = this.dynamic([[0, 3, 0], [1, 4, 12], [2, 2, 28]], 36);
        this.poolMesh = this.dynamic([[0, 3, 0], [1, 4, 12], [2, 2, 28]], 36);
        this.pulseMesh = this.dynamic([[0, 3, 0], [1, 4, 12]], 28);
        this.rainMesh = this.dynamic([[0, 4, 0]], 16);
        const drops = new Float32Array(5200 * 4), rng = new Random(9);
        for (let i = 0; i < 2600; i++) {
            const a = rng.next(), b = rng.next(), c = rng.next();
            drops.set([a, b, c, 0, a, b, c, 1], i * 8);
        }
        this.fill(this.rainMesh, drops);
        this.makeNoise();
        this.model = Mat4.identity();
        const movers = Scenery.movers();
        this.carMeshes = movers.cars.map(m => m.upload(gl));
        this.personMeshes = movers.people.map(m => m.upload(gl));
        this.birdMesh = movers.bird.upload(gl);
        this.setSim(sim);
        this.applyQuality();
    }

    // ---- setup --------------------------------------------------------------------

    dynamic(attributes, stride) {
        const gl = this.gl, m = { vao: gl.createVertexArray(), buffer: gl.createBuffer(), count: 0, stride };
        gl.bindVertexArray(m.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
        attributes.forEach(([i, n, at]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, at); });
        gl.bindVertexArray(null);
        return m;
    }

    fill(m, data) {
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        m.count = data.byteLength / m.stride;
    }

    // Tiling cloud noise, stretched to use the full 0..1 range.
    makeNoise() {
        const gl = this.gl, N = 256, rng = new Random(31), v = new Float32Array(N * N);
        [4, 8, 16, 32, 64].forEach((n, o) => {
            const g = Array.from({ length: n * n }, () => rng.next());
            for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
                const fx = x / N * n, fy = y / N * n, ix = Math.floor(fx), iy = Math.floor(fy);
                const sx = fx - ix, sy = fy - iy, ux = sx * sx * (3 - 2 * sx), uy = sy * sy * (3 - 2 * sy);
                const at = (i, j) => g[(j % n) * n + (i % n)];
                v[y * N + x] += lerp(lerp(at(ix, iy), at(ix + 1, iy), ux), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), ux), uy) / Math.pow(2, o);
            }
        });
        let lo = 1e9, hi = -1e9;
        v.forEach(x => { lo = Math.min(lo, x); hi = Math.max(hi, x); });
        const data = new Uint8Array(N * N);
        v.forEach((x, i) => { data[i] = Math.round((x - lo) / (hi - lo) * 255); });
        this.noise = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.noise);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, data);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }

    setSim(sim) {
        const gl = this.gl;
        const newSite = !this.sim || this.sim.siteId !== sim.siteId;
        this.sim = sim;
        if (newSite) {
            this.camera = new Camera(sim.site);
            Scenery.site = sim.site;
            Grid.build(sim.site);
            this.groundMesh = Scenery.ground(sim.site).upload(gl, this.groundMesh);
            this.buildingMesh = Scenery.buildings(sim.site).upload(gl, this.buildingMesh);
            const reach = (dx, dz) => {
                let d = 90;
                while (d < 165) { const h = Scenery.height(sim.site, dx * (d + 12), dz * (d + 12)); if (h < -0.6 || h > 13) break; d += 5; }
                return d;
            };
            this.roadEnds = { x: [-reach(-1, 0), reach(1, 0)], z: [-reach(0, -1), reach(0, 1)] };
            const rng = new Random(5);
            this.cars = Array.from({ length: 7 }, (_, i) => ({ axis: i % 3 === 2 ? 'z' : 'x', dir: i % 2 ? 1 : -1, at: rng.range(-85, 85), speed: rng.range(7, 11), mesh: i % this.carMeshes.length }));
            this.people = Array.from({ length: 12 }, (_, i) => ({ side: i % 2 ? 1 : -1, axis: i % 4 === 3 ? 'z' : 'x', at: rng.range(-60, 60), speed: rng.range(0.9, 1.5) * (i % 3 ? 1 : -1), mesh: i % this.personMeshes.length, wake: rng.range(6, 8.5), sleep: rng.range(18, 22.5) }));
        }
        this.sceneChanged();
    }

    sceneChanged() {
        const gl = this.gl;
        this.equipmentMesh = Scenery.equipment(this.sim).upload(gl, this.equipmentMesh);
        this.treeMesh = Scenery.trees(this.sim.site, this.sim.trees).upload(gl, this.treeMesh);
        this.shadowDirty = true;
    }

    applyQuality() {
        const gl = this.gl, q = QUALITY[this.level];
        if (this.shadowTex) { gl.deleteTexture(this.shadowTex); gl.deleteFramebuffer(this.shadowFbo); }
        this.shadowTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, q.shadow, q.shadow, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
            [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
        this.shadowFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this.width = 0; // forces resize() to rebuild the targets
        this.shadowDirty = true;
    }

    target(w, h) {
        const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { tex, fbo, w, h };
    }

    resize() {
        const gl = this.gl, q = QUALITY[this.level];
        const cssW = Math.max(1, this.canvas.clientWidth), cssH = Math.max(1, this.canvas.clientHeight);
        const dpr = q.dpr < 1 ? q.dpr : Math.min(q.dpr, window.devicePixelRatio || 1);
        // Never more than about 5 million pixels, whatever the monitor.
        const scale = Math.min(dpr, Math.sqrt(5e6 / (cssW * cssH)));
        const w = Math.max(2, Math.round(cssW * scale)), h = Math.max(2, Math.round(cssH * scale));
        this.cssW = cssW; this.cssH = cssH;
        if (w === this.width && h === this.height) return;
        this.width = w; this.height = h;
        this.canvas.width = w; this.canvas.height = h;
        if (this.targets) {
            this.targets.forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); });
            gl.deleteRenderbuffer(this.colorRb); gl.deleteRenderbuffer(this.depthRb); gl.deleteFramebuffer(this.sceneFbo);
        }
        const samples = Math.min(q.samples, gl.getParameter(gl.MAX_SAMPLES));
        this.sceneFbo = gl.createFramebuffer();
        this.colorRb = gl.createRenderbuffer(); this.depthRb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.colorRb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.colorRb);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
        const half = k => [Math.max(1, Math.round(w / k)), Math.max(1, Math.round(h / k))];
        this.targets = [this.target(w, h), this.target(...half(4)), this.target(...half(4)), this.target(...half(10)), this.target(...half(10))];
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // Portrait screens need to stand further back to see the whole town.
        this.camera.fit = Math.max(1, Math.min(1.6, 1.45 / (cssW / cssH)));
    }

    // ---- light and weather ----------------------------------------------------------

    atmosphere(dt) {
        const sim = this.sim, o = this.sunOverride;
        const doy = o ? Solar.MONTH_DOY[o.month] : sim.doy;
        const hour = o ? o.hour : sim.hour;
        const sun = Solar.sunPosition(sim.site, doy, hour);
        this.sun = sun;
        const f = sim.now;
        const step = Math.min(STEPS_PER_DAY - 1, sim.step);
        const kc = o ? 1 : sim.weather.kc[step];
        const cloudGoal = o ? 0.05 : Weather.cloudCover(kc);
        const ease = o ? 1 : 1 - Math.exp(-dt * 1.6);
        this.cloud += (cloudGoal - this.cloud) * ease;
        const c = this.cloud;
        let i = 0;
        while (i < SKY_KEYS.length - 2 && sun.alt > SKY_KEYS[i + 1].alt) i++;
        const a = SKY_KEYS[i], b = SKY_KEYS[i + 1], t = clamp01((sun.alt - a.alt) / (b.alt - a.alt));
        const day = smooth(-8, 12, sun.alt);
        const grey = smooth(0.45, 1, c);
        const pick = k => mix3(a[k], b[k], t);
        const dull = [0.34 * day + 0.012, 0.38 * day + 0.014, 0.43 * day + 0.022];
        const u = {};
        u.uZenith = mix3(pick('zenith'), dull.map(v => v * 0.75), grey * 0.85);
        u.uHorizon = mix3(pick('horizon'), dull, grey * 0.85);
        u.uGlow = pick('glow').map(v => v * (1 - grey * 0.85));
        const direct = 1 - smooth(0.25, 0.95, c) * 0.93;
        const sunColor = pick('sun').map(v => v * direct);
        const ambient = pick('ambient').map((v, k) => v * (1 + grey * 0.35 * day) * [1 + c * 0.05, 1, 1 - c * 0.06][k]);
        this.night = 1 - smooth(-6, 7, sun.alt);
        this.night = Math.max(this.night, grey * day * 0.32);
        const moonDir = Vec.norm([-0.45, 0.62, sim.site.lat >= 0 ? 0.52 : -0.52]);
        const useSun = sun.alt > -1;
        const moonLight = smooth(-1, -9, sun.alt) * (1 - c * 0.7);
        u.uSunDir = sun.vec;
        u.uMoonDir = moonDir;
        u.uLightDir = useSun ? [sun.vec[0], Math.max(0.02, sun.vec[1]), sun.vec[2]] : moonDir;
        u.uLightColor = useSun ? sunColor : [0.17 * moonLight, 0.24 * moonLight, 0.42 * moonLight];
        u.uAmbientSky = ambient;
        u.uAmbientGround = ambient.map((v, k) => v * [0.58, 0.52, 0.42][k] + sunColor[k] * 0.045);
        u.uCloudLit = mix3([0.03, 0.04, 0.07], mix3([1.0, 0.62, 0.42], [1.05, 1.05, 1.05], smooth(2, 22, sun.alt)), day).map(v => v * (1 - grey * 0.45));
        u.uCloudDark = mix3([0.015, 0.02, 0.04], [0.42, 0.46, 0.54], day).map(v => v * (1 - grey * 0.35));
        u.uCloud = c;
        u.uNight = this.night;
        const storm = !o && sim.plan.kind === 'storm' && f.rain > 0.6;
        if (storm && Math.random() < dt * 0.28) { this.flash = 1; if (this.onLightning) this.onLightning(); }
        this.flash = Math.max(0, this.flash - dt * 3.5);
        u.uFlash = this.flash * (0.6 + 0.4 * Math.sin(this.time * 60)) * 0.9;
        const wind = f.wind * (storm ? 2.6 : 1);
        this.windNow = lerp(this.windNow === undefined ? wind : this.windNow, wind, Math.min(1, dt));
        u.uWind = 0.35 + this.windNow * 0.18;
        u.uWindDir = [0.93, 0.37];
        const dusty = !o && sim.plan.kind === 'dust' ? Weather.window(sim.hour, 14, 17, 1) : 0;
        if (dusty > 0) {
            const tan = [0.62 * day, 0.42 * day, 0.24 * day];
            u.uHorizon = mix3(u.uHorizon, tan, dusty * 0.85); u.uZenith = mix3(u.uZenith, tan.map(v => v * 0.7), dusty * 0.75);
        }
        const month = o ? o.month : sim.month;
        const biomeMonth = sim.site.lat >= 0 ? month : (month + 6) % 12;
        const grab = k => rgb(Scenery.seasonal(sim.site, k, biomeMonth));
        u.uGrassA = grab('grassA'); u.uGrassB = grab('grassB'); u.uLeaf = grab('leaf');
        u.uBare = Number(Scenery.seasonal(sim.site, 'bare', biomeMonth)) || 0;
        const snowGoal = !o && sim.snowGround ? 1 : 0;
        this.snow = this.snow === undefined ? snowGoal : lerp(this.snow, snowGoal, Math.min(1, dt * 0.8));
        u.uSnow = this.snow;
        const arrays = sim.arrays, n = Math.max(1, arrays.length);
        u.uDust = arrays.reduce((s, x) => s + x.soiling, 0) / n;
        u.uPanelSnow = arrays.reduce((s, x) => s + x.snow, 0) / n;
        u.uWet = this.wet = lerp(this.wet || 0, !o && f.rain > 0.1 && !sim.weather.snowy ? Math.min(1, f.rain) : 0, Math.min(1, dt));
        u.uSoc = f.soc;
        u.uTrack = Solar.trackerAngle(sun, GCR) * Solar.DEG;
        if (sun.alt <= 0) u.uTrack = 0;
        this.trackNow = this.trackNow === undefined ? u.uTrack : lerp(this.trackNow, u.uTrack, Math.min(1, dt * 4));
        u.uTrack = this.trackNow;
        u.uTime = this.time;
        // Windows glow only where there is power.
        sim.buildings.forEach((b, k) => {
            const on = b.connected ? b.powered : f.gridUp;
            this.lit[k] = lerp(this.lit[k], on ? 1 : 0, Math.min(1, dt * 6));
        });
        const hubOn = f.gridUp || sim.batteries.length > 0;
        this.lit[14] = lerp(this.lit[14], hubOn ? 1 : 0, Math.min(1, dt * 6));
        this.lit[15] = lerp(this.lit[15], f.gridUp ? 1 : 0, Math.min(1, dt * 6));
        u.uLit = this.lit;
        this.rain = o ? 0 : f.rain;
        return u;
    }

    // ---- frame ----------------------------------------------------------------------

    render(dt, running) {
        const gl = this.gl;
        if (gl.isContextLost()) return;
        this.resize();
        this.time += dt;
        this.camera.update(dt);
        const u = this.atmosphere(dt);
        const q = QUALITY[this.level];
        const eyeVP = this.camera.matrices(this.width / this.height);
        u.uEye = this.camera.eye;
        this.moveThings(running ? dt : 0);

        // Shadows
        const L = u.uLightDir;
        const lightView = Mat4.lookAt([L[0] * 200, L[1] * 200, L[2] * 200], [0, 0, 0], Math.abs(L[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0]);
        const lightVP = Mat4.multiply(Mat4.ortho(108, 30, 390), lightView);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
        gl.viewport(0, 0, q.shadow, q.shadow);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(2.2, 4);
        this.programs.depth.use().set(u).set({ uViewProj: lightVP, uModel: this.model });
        [this.buildingMesh, this.equipmentMesh, this.treeMesh].forEach(m => this.draw(m));
        this.drawMovers(this.programs.depth);
        gl.disable(gl.POLYGON_OFFSET_FILL);

        // Scene
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
        gl.viewport(0, 0, this.width, this.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.noise);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
        const P = this.programs;
        P.world.use().set(u).set({ uViewProj: eyeVP, uModel: this.model, uLightProj: lightVP, uNoise: 0, uShadow: 1, uShadowOn: 1, uSoft: q.soft });
        [this.groundMesh, this.buildingMesh, this.equipmentMesh, this.treeMesh].forEach(m => this.draw(m));
        this.drawMovers(P.world);
        gl.depthFunc(gl.LEQUAL);
        P.sky.use().set(u).set({ uInverse: this.camera.inverse, uNoise: 0 });
        this.draw(this.screen);
        gl.depthFunc(gl.LESS);

        // Translucent layers
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        gl.blendFunc(gl.ONE, gl.ONE);
        this.lightPools();
        P.overlay.use().set({ uViewProj: eyeVP, uRadial: 1, uAlpha: smooth(0.25, 0.85, this.night) });
        this.draw(this.poolMesh);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.buildOverlay();
        P.overlay.set({ uRadial: 0, uAlpha: 1 });
        this.draw(this.overlayMesh);
        this.buildPulses(running ? dt : 0);
        P.pulse.use().set({ uViewProj: eyeVP, uPixels: this.height * 0.95, uNight: this.night });
        this.draw(this.pulseMesh, gl.POINTS);
        if (this.rain > 0.05) {
            const snowy = this.sim.weather.snowy;
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            P.rain.use().set(u).set({ uViewProj: eyeVP, uSnowfall: snowy ? 1 : 0, uAmount: this.rain, uPixels: this.height });
            this.draw(this.rainMesh, snowy ? gl.POINTS : gl.LINES);
        }
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        this.compose(q);
    }

    compose(q) {
        const gl = this.gl, [full, a1, a2, b1, b2] = this.targets;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, full.fbo);
        gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.disable(gl.DEPTH_TEST);
        gl.activeTexture(gl.TEXTURE0);
        if (q.bloom) {
            const pass = (src, dst, x, y, bright) => {
                gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
                gl.viewport(0, 0, dst.w, dst.h);
                gl.bindTexture(gl.TEXTURE_2D, src.tex);
                this.programs.blur.use().set({ uImage: 0, uStep: [x / dst.w, y / dst.h], uBright: bright });
                this.draw(this.screen);
            };
            pass(full, a1, 1.2, 0, 1); pass(a1, a2, 0, 1.2, 0);
            pass(a2, b1, 1.4, 0, 0); pass(b1, b2, 0, 1.4, 0);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.width, this.height);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, b2.tex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, a2.tex);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, full.tex);
        this.programs.final.use().set({ uImage: 0, uBloomA: 1, uBloomB: 2, uBloomOn: q.bloom ? 1 : 0, uDim: 1 });
        this.draw(this.screen);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
    }

    draw(mesh, mode) {
        if (!mesh || !mesh.count) return;
        const gl = this.gl;
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(mode === undefined ? gl.TRIANGLES : mode, 0, mesh.count);
    }

    // ---- moving things ----------------------------------------------------------------

    moveThings(dt) {
        const step = Math.min(dt, 0.1);
        this.cars.forEach(c => {
            c.at += c.dir * c.speed * step;
            const end = this.roadEnds[c.axis][c.dir > 0 ? 1 : 0];
            if (c.dir * c.at > c.dir * end) c.at = this.roadEnds[c.axis][c.dir > 0 ? 0 : 1];
        });
        this.people.forEach(p => {
            p.at += p.speed * step;
            if (Math.abs(p.at) > 68) { p.at = Math.sign(p.at) * 68; p.speed *= -1; }
        });
    }

    drawMovers(program) {
        const place = m => program.set({ uModel: m });
        const hour = this.sim.hour, storm = this.sim.plan.kind === 'storm' && this.rain > 0.5;
        const quiet = hour < 5.5 || hour > 23;
        this.cars.forEach((c, i) => {
            if ((quiet && i > 1) || (storm && i > 1)) return;
            const lane = c.dir * 1.7;
            const x = c.axis === 'x' ? c.at : -lane, z = c.axis === 'x' ? lane : c.at;
            const y = Scenery.roadHeight(c.axis === 'x' ? c.at : 0, c.axis === 'x' ? 0 : c.at) + 0.07;
            place(Mat4.place(x, y, z, c.axis === 'x' ? c.dir * Math.PI / 2 : c.dir > 0 ? 0 : Math.PI));
            this.draw(this.carMeshes[c.mesh]);
        });
        if (!storm) this.people.forEach(p => {
            if (hour < p.wake || hour > p.sleep) return;
            const off = p.side * 4.7, bob = Math.abs(Math.sin(p.at * 2.6)) * 0.06;
            const x = p.axis === 'x' ? p.at : off * 0.85, z = p.axis === 'x' ? off : p.at;
            place(Mat4.place(x, 0.04 + bob, z, p.axis === 'x' ? (p.speed > 0 ? Math.PI / 2 : -Math.PI / 2) : p.speed > 0 ? 0 : Math.PI, 1.12));
            this.draw(this.personMeshes[p.mesh]);
        });
        if (this.sun.alt > 2 && !storm && this.rain < 0.3) {
            for (let i = 0; i < 7; i++) {
                const t = this.time * 0.11 + 1.2 - i * 0.045, r = 74 + (i % 3) * 3;
                const flap = 1 + Math.sin(this.time * 9 + i * 1.3) * 0.25;
                const m = Mat4.place(Math.cos(t) * r, 36 + Math.sin(t * 2.3 + i) * 2.5, Math.sin(t) * r * 0.8, -t, 0.8);
                if (Math.hypot(m[12] - this.camera.eye[0], m[13] - this.camera.eye[1], m[14] - this.camera.eye[2]) < 55) continue;
                m[5] *= Math.sin(this.time * 8 + i * 1.7) * 1.8 * flap;
                place(m);
                this.draw(this.birdMesh);
            }
        }
        place(this.model);
    }

    // Warm pools of light under lamps and around powered buildings.
    lightPools() {
        if (this.night < 0.25) { this.poolMesh.count = 0; return; }
        const d = [];
        const pool = (x, z, r, k, col = [1, 0.62, 0.28]) => {
            if (k < 0.01) return;
            const v = (i, j) => d.push(x + i * r, 0.12, z + j * r, col[0], col[1], col[2], 0.42 * k, i, j);
            v(-1, 1); v(1, 1); v(1, -1); v(-1, 1); v(1, -1); v(-1, -1);
        };
        for (let x = -78; x <= 78; x += 26) pool(x, 3.4, 9, this.lit[15]);
        BUILDINGS.forEach((b, i) => pool(b.x, b.z + (b.id === 'market' ? -b.d / 2 - 1 : b.d / 2 + 1), Math.max(6, b.w * 0.62), this.lit[i] * 0.6, b.id === 'ev' ? [0.35, 1, 0.82] : undefined));
        this.fill(this.poolMesh, new Float32Array(d));
    }

    // Rectangle in the world for any buildable spot, used for drawing and picking.
    spotRect(spot, design) {
        if (spot.kind === 'roof' || spot.kind === 'carport') {
            const t = this.sim.town.tables(spot, this.sim.town.defaultDesign(spot))[0];
            return Object.assign({}, t, { c: Vec.add(t.c, t.n, 0.12) });
        }
        const flat = { u: [1, 0, 0], v: [0, 0, -1], n: [0, 1, 0] };
        if (spot.kind === 'flat') return Object.assign(flat, { c: [spot.x, spot.y + 0.62, spot.z], hu: spot.w / 2 - 0.4, hv: spot.d / 2 - 0.4 });
        if (spot.kind === 'pad') return Object.assign(flat, { c: [spot.x, 0.24, spot.z], hu: 3.2, hv: 2.3 });
        return Object.assign(flat, { c: [spot.x, 0.14, spot.z], hu: 4.75, hv: 4.75 });
    }

    // overlays: [{ rect, color: [r,g,b], alpha }], set by the interface.
    buildOverlay() {
        const d = [];
        const items = this.overlays || [];
        items.forEach(o => {
            const r = o.rect, a = o.alpha * (o.pulse ? 0.75 + 0.25 * Math.sin(this.time * 5) : 1);
            const v = (i, j) => d.push(
                r.c[0] + r.u[0] * i * r.hu + r.v[0] * j * r.hv, r.c[1] + r.u[1] * i * r.hu + r.v[1] * j * r.hv, r.c[2] + r.u[2] * i * r.hu + r.v[2] * j * r.hv,
                o.color[0], o.color[1], o.color[2], a, i, j);
            v(-1, -1); v(1, -1); v(1, 1); v(-1, -1); v(1, 1); v(-1, 1);
        });
        if (d.length || this.overlayMesh.count) this.fill(this.overlayMesh, new Float32Array(d));
    }

    buildPulses(dt) {
        const f = this.sim.now, d = [];
        if (this.hideFlow) { this.pulseMesh.count = 0; return; }
        const total = Math.max(0.001, f.solarToLoad + f.batteryToLoad + f.gridToLoad);
        const share = { solar: f.solarToLoad / total, battery: f.batteryToLoad / total };
        const run = (key, path, kw, pick, reverse) => {
            if (kw < 0.05) return;
            if (!path.len) {
                path.len = [0];
                for (let i = 1; i < path.length; i++) path.len.push(path.len[i - 1] + Math.hypot(...Vec.sub(path[i], path[i - 1])));
            }
            const L = path.len[path.len.length - 1];
            // Stepped, so pulses do not slide about while the power drifts.
            const gap = [15, 11, 8, 6, 4.5, 3.4][Math.min(5, Math.floor(Math.log2(1 + kw)))];
            const phase = this.pulsePhase[key] = (this.pulsePhase[key] || 0) + dt * 13;
            const first = Math.ceil(-phase / gap);
            const size = Math.min(2.4, 1.25 + kw * 0.02);
            for (let k = first; ; k++) {
                const s = k * gap + phase;
                if (s > L || d.length > 7 * 900) break;
                const at = reverse ? L - s : s;
                let i = 1;
                while (i < path.len.length - 1 && path.len[i] < at) i++;
                const t = (at - path.len[i - 1]) / Math.max(0.001, path.len[i] - path.len[i - 1]);
                const p = mix3(path[i - 1], path[i], t), c = pick(((k * 0.618034) % 1 + 1) % 1);
                d.push(p[0], p[1], p[2], c[0], c[1], c[2], size);
            }
        };
        const mixPick = r => r < share.solar ? FLOW_COLORS.solar : r < share.solar + share.battery ? FLOW_COLORS.battery : FLOW_COLORS.grid;
        this.sim.buildings.forEach(b => {
            if (!b.connected) return;
            const net = b.solarKw - b.kw;
            const dead = !f.gridUp && !this.sim.batteries.length;
            if (dead) return;
            if (net > 0) run(b.id, Grid.paths[b.id], net, () => FLOW_COLORS.solar, false);
            else run(b.id, Grid.paths[b.id], -net, mixPick, true);
        });
        if (f.solar > 0) {
            this.fieldPaths = this.fieldPaths || {};
            FIELD.zs.forEach(z => {
                const kw = this.sim.arrays.reduce((s, a) => { const p = this.sim.town.byId[a.spot]; return s + (p.kind === 'ground' && p.z === z && a.live ? a.live.ac : 0); }, 0);
                run('f' + z, this.fieldPaths[z] || (this.fieldPaths[z] = Grid.paths.field(z)), kw, () => FLOW_COLORS.solar, false);
            });
        }
        this.sim.batteries.forEach(b => {
            const p = PADS.find(x => x.id === b.spot);
            this.padPaths = this.padPaths || {};
            const path = this.padPaths[b.spot] || (this.padPaths[b.spot] = [Grid.hubTop, [p.x, 1.4, p.z]]);
            const kw = Math.abs(f.battery) / this.sim.batteries.length;
            run('b' + b.spot, path, kw, () => f.battery > 0 ? FLOW_COLORS.battery : (f.solarToBattery > f.gridToBattery ? FLOW_COLORS.solar : FLOW_COLORS.grid), f.battery > 0);
        });
        const out = f.solarToGrid + f.batteryToGrid;
        if (f.grid > 0) run('u', Grid.paths.utility, f.grid, () => FLOW_COLORS.grid, true);
        else if (out > 0) run('u', Grid.paths.utility, out, () => f.batteryToGrid > f.solarToGrid ? FLOW_COLORS.battery : FLOW_COLORS.solar, false);
        this.fill(this.pulseMesh, new Float32Array(d));
    }

    // ---- picking ------------------------------------------------------------------------

    ray(cssX, cssY) {
        const nx = cssX / this.cssW * 2 - 1, ny = 1 - cssY / this.cssH * 2;
        const near = this.unproject(nx, ny, -1);
        return { o: near, d: Vec.norm(Vec.sub(this.unproject(nx, ny, 1), near)) };
    }

    unproject(x, y, z) {
        const m = this.camera.inverse, w = m[3] * x + m[7] * y + m[11] * z + m[15];
        return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    }


    hitRect(ray, r) {
        const denom = Vec.dot(ray.d, r.n);
        if (Math.abs(denom) < 1e-5) return Infinity;
        const t = Vec.dot(Vec.sub(r.c, ray.o), r.n) / denom;
        if (t <= 0) return Infinity;
        const h = Vec.sub(Vec.add(ray.o, ray.d, t), r.c);
        return Math.abs(Vec.dot(h, r.u)) <= r.hu && Math.abs(Vec.dot(h, r.v)) <= r.hv ? t : Infinity;
    }

    hitBox(ray, lo, hi) {
        let a = 0, b = Infinity;
        for (let i = 0; i < 3; i++) {
            if (Math.abs(ray.d[i]) < 1e-7) { if (ray.o[i] < lo[i] || ray.o[i] > hi[i]) return Infinity; continue; }
            const p = (lo[i] - ray.o[i]) / ray.d[i], q = (hi[i] - ray.o[i]) / ray.d[i];
            a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
        }
        return a <= b ? a : Infinity;
    }

    pick(cssX, cssY, spots, withTrees) {
        const ray = this.ray(cssX, cssY);
        let best = null, t = Infinity;
        BUILDINGS.forEach(b => {
            const hit = this.hitBox(ray, [b.x - b.w / 2, b.roof === 'carport' ? 2.4 : 0, b.z - b.d / 2], [b.x + b.w / 2, b.h + (b.roof === 'flat' ? 0.4 : 1.2), b.z + b.d / 2]);
            if (hit < t) { t = hit; best = { type: 'building', id: b.id }; }
        });
        let ts = Infinity, spotHit = null;
        spots.forEach(s => {
            const hit = this.hitRect(ray, this.spotRect(s));
            if (hit < ts) { ts = hit; spotHit = { type: 'spot', id: s.id }; }
        });
        // Roof surfaces lie just above the wall box, so give them a little slack.
        if (spotHit && ts < t + 2.5) { best = spotHit; t = ts; }
        if (withTrees) this.sim.trees.forEach((tree, i) => {
            const h = tree.trim ? tree.h * 0.55 : tree.h, r = (1.1 + tree.h * 0.21) * 0.8;
            const hit = this.hitBox(ray, [tree.x - r, h * 0.25, tree.z - r], [tree.x + r, h * 0.95, tree.z + r]);
            if (hit < t) { t = hit; best = { type: 'tree', id: i }; }
        });
        return best;
    }

    // World point to CSS pixels, or null when behind the camera.
    toScreen(p) {
        const v = Mat4.project(this.camera.viewProj, p);
        if (v[2] <= 0) return null;
        return [(v[0] * 0.5 + 0.5) * this.cssW, (0.5 - v[1] * 0.5) * this.cssH];
    }
}

Object.assign(window, { World, Camera, QUALITY, FLOW_COLORS, clamp01 });
