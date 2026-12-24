// All sound is synthesised: no audio files. Starts only after the first tap or click.

class Sound {
    constructor() {
        this.on = true;
        this.ctx = null;
    }

    start() {
        if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { this.ctx = new AC(); } catch (e) { return; }
        const c = this.ctx;
        this.master = c.createGain();
        this.master.gain.value = this.on ? 0.55 : 0;
        this.master.connect(c.destination);
        const buffer = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = buffer.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buffer;
        this.wind = this.bed('lowpass', 420, 0.6);
        this.rain = this.bed('highpass', 1800, 0.4);
        this.hum = this.drone();
        this.nextCall = 0;
    }

    bed(type, freq, q) {
        const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
        src.buffer = this.noise; src.loop = true;
        f.type = type; f.frequency.value = freq; f.Q.value = q;
        g.gain.value = 0;
        src.connect(f).connect(g).connect(this.master);
        src.start();
        return { gain: g.gain, freq: f.frequency };
    }

    drone() {
        const c = this.ctx, g = c.createGain();
        g.gain.value = 0;
        [120, 240, 361].forEach((f, i) => {
            const o = c.createOscillator(), k = c.createGain();
            o.frequency.value = f; k.gain.value = [0.5, 0.25, 0.08][i];
            o.connect(k).connect(g); o.start();
        });
        g.connect(this.master);
        return { gain: g.gain };
    }

    setOn(on) {
        this.on = on;
        if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.05);
    }

    // Called a few times a second with the state of the world.
    ambience({ wind, rain, sunAlt, kw, storm, running }) {
        if (!this.ctx || this.ctx.state !== 'running') return;
        const t = this.ctx.currentTime, k = running ? 1 : 0.4;
        this.wind.gain.setTargetAtTime((0.012 + wind * 0.006 + (storm ? 0.12 : 0)) * k, t, 0.6);
        this.wind.freq.setTargetAtTime(280 + wind * 40 + Math.sin(t * 0.4) * 90, t, 0.6);
        this.rain.gain.setTargetAtTime(rain * 0.07 * k, t, 0.5);
        this.hum.gain.setTargetAtTime(Math.min(0.012, kw * 0.0001) * k, t, 0.5);
        if (running && !storm && rain < 0.2 && t > this.nextCall) {
            this.nextCall = t + 1.2 + Math.random() * (sunAlt > 0 ? 3.5 : 1.2);
            if (sunAlt > 2) this.bird(); else if (sunAlt < -3) this.cricket();
        }
    }

    tone(freq, at, length, volume, type = 'sine', slide) {
        if (!this.ctx || !this.on) return;
        const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + length);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(volume, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + length);
        o.connect(g).connect(this.master);
        o.start(t); o.stop(t + length + 0.05);
    }

    bird() {
        const base = 2200 + Math.random() * 1500, n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.tone(base * (1 + Math.random() * 0.2), i * 0.13, 0.1, 0.018, 'sine', base * (1.1 + Math.random() * 0.4));
    }

    cricket() { for (let i = 0; i < 4; i++) this.tone(4300, i * 0.06, 0.035, 0.008, 'triangle'); }

    thunder() {
        if (!this.ctx || !this.on) return;
        const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + 0.35;
        s.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(50, t + 2.2);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 2.5);
    }

    play(name) {
        const n = {
            tap: () => this.tone(520, 0, 0.06, 0.05, 'triangle'),
            build: () => { this.tone(196, 0, 0.12, 0.16, 'square', 120); this.tone(392, 0.09, 0.14, 0.1, 'triangle'); this.tone(587, 0.17, 0.22, 0.1, 'triangle'); },
            coin: () => { this.tone(988, 0, 0.09, 0.06, 'square'); this.tone(1319, 0.08, 0.24, 0.05, 'square'); },
            win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, i * 0.1, 0.35, 0.1, 'triangle')),
            no: () => this.tone(190, 0, 0.2, 0.1, 'sawtooth', 130),
            card: () => { this.tone(784, 0, 0.12, 0.06, 'sine'); this.tone(1175, 0.1, 0.25, 0.06, 'sine'); },
            down: () => { this.tone(320, 0, 0.9, 0.16, 'sawtooth', 40); },
            up: () => { this.tone(80, 0, 0.7, 0.12, 'sawtooth', 330); this.tone(660, 0.6, 0.3, 0.07, 'triangle'); },
            alarm: () => { [0, 0.28].forEach(t => this.tone(740, t, 0.18, 0.08, 'square')); }
        }[name];
        if (n) n();
    }
}

window.Sound = Sound;
