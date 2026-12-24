// Solar physics. Pure functions, no DOM: also runs under Node for the tests.
//
// World axes: +x east, +y up, +z south. Azimuths are degrees clockwise from north.
// Angles in the public API are degrees unless a name says otherwise.

const DEG = Math.PI / 180;

const Solar = {
    DEG,

    // Klein's "average day" for each month: the day whose sun best represents the month.
    MONTH_DOY: [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344],
    DAYS_PER_MONTH: 365.25 / 12,

    // Module families. gamma = power loss per °C of cell temperature above 25.
    MODULES: {
        standard: { name: 'Standard (PERC)', eff: 0.207, gamma: -0.0034 },
        premium: { name: 'Premium (TOPCon)', eff: 0.228, gamma: -0.0029 }
    },

    // Wiring, mismatch, light-induced degradation, nameplate tolerance, downtime.
    // Shade, soiling, snow, heat and inverter losses are simulated instead of assumed.
    FIXED_LOSS: 0.08,

    // Sun position from Spencer's declination and equation-of-time series.
    // hour is local standard time (no daylight saving).
    sunPosition(site, doy, hour) {
        const b = 2 * Math.PI * (doy - 1) / 365;
        const decl = 0.006918 - 0.399912 * Math.cos(b) + 0.070257 * Math.sin(b)
            - 0.006758 * Math.cos(2 * b) + 0.000907 * Math.sin(2 * b)
            - 0.002697 * Math.cos(3 * b) + 0.00148 * Math.sin(3 * b);
        const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(b) - 0.032077 * Math.sin(b)
            - 0.014615 * Math.cos(2 * b) - 0.040849 * Math.sin(2 * b)); // minutes
        const solarHour = hour + eot / 60 + (site.lon - site.tz * 15) / 15;
        const h = (solarHour - 12) * 15 * DEG;
        const lat = site.lat * DEG;
        const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(h);
        const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
        const az = Math.PI + Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
        return {
            alt: alt / DEG,
            az: ((az / DEG) % 360 + 360) % 360,
            cosz: Math.max(0, sinAlt),
            vec: Solar.dirFrom(az / DEG, alt / DEG),
            solarHour,
            decl: decl / DEG
        };
    },

    dirFrom(azDeg, altDeg) {
        const a = azDeg * DEG, e = altDeg * DEG;
        return [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)];
    },

    // Unit normal of a plane tilted from horizontal towards an azimuth.
    normalFrom(tilt, az) {
        return Solar.dirFrom(az, 90 - tilt);
    },

    extraterrestrial(doy) {
        return 1367 * (1 + 0.033 * Math.cos(2 * Math.PI * doy / 365));
    },

    // Haurwitz clear-sky global horizontal irradiance, W/m².
    clearSkyGHI(cosz) {
        return cosz > 0.01 ? 1098 * cosz * Math.exp(-0.057 / cosz) : 0;
    },

    // Split global horizontal into diffuse and beam (Erbs correlation). diffuseScale nudges the
    // result towards the diffuse share measured for the month.
    splitIrradiance(ghi, cosz, doy, diffuseScale = 1) {
        if (ghi <= 0 || cosz <= 0.01) return { ghi: 0, dhi: 0, dni: 0, ext: Solar.extraterrestrial(doy) };
        const ext = Solar.extraterrestrial(doy);
        const kt = Math.min(1, ghi / (ext * cosz));
        let fd;
        if (kt <= 0.22) fd = 1 - 0.09 * kt;
        else if (kt <= 0.8) fd = 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4;
        else fd = 0.165;
        const dhi = ghi * Math.min(1, fd * diffuseScale);
        // Near the horizon a tiny cosz would blow the beam up, so cap it.
        const dni = Math.min((ghi - dhi) / Math.max(cosz, 0.05), ext * 0.85);
        return { ghi, dhi, dni, ext };
    },

    // Hay–Davies transposition to the plane of array, with ASHRAE incidence losses on the beam.
    planeOfArray(irr, sun, tilt, az, albedo) {
        const n = Solar.normalFrom(tilt, az);
        const cosi = Math.max(0, n[0] * sun.vec[0] + n[1] * sun.vec[1] + n[2] * sun.vec[2]);
        const tiltR = tilt * DEG;
        const beam = sun.cosz > 0 ? irr.dni * cosi : 0;
        const aniso = irr.dni / irr.ext;
        const rb = sun.cosz > 0.087 ? cosi / sun.cosz : 0;
        const circumsolar = irr.dhi * aniso * rb;
        const isotropic = irr.dhi * (1 - (sun.cosz > 0.087 ? aniso : 0)) * (1 + Math.cos(tiltR)) / 2;
        const ground = irr.ghi * albedo * (1 - Math.cos(tiltR)) / 2;
        const iam = cosi > 0.09 ? Math.max(0, 1 - 0.05 * (1 / cosi - 1)) : 0;
        // Shade blocks everything that arrives from the sun's direction.
        return { direct: beam + circumsolar, diffuse: isotropic + ground, iam, cosi };
    },

    // Faiman cell temperature model, open-rack coefficients. Flush roof mounts breathe less.
    cellTemperature(airC, poa, wind, flush) {
        const u0 = flush ? 20 : 25;
        const u1 = flush ? 3.5 : 6.84;
        return airC + poa / (u0 + u1 * Math.max(0.5, wind));
    },

    // PVWatts v5 inverter curve. Returns AC kW, before clipping at the rating.
    inverterAC(dcKw, acRating) {
        if (dcKw <= 0) return 0;
        const zeta = Math.max(0.005, dcKw / (acRating / 0.96));
        const eff = 0.96 / 0.9637 * (-0.0162 * zeta - 0.0059 / zeta + 0.9858);
        return Math.max(0, dcKw * eff);
    },

    // Single-axis tracker on a north–south axis, ±60°, with backtracking so rows never
    // shade each other. Positive rotation faces west.
    trackerAngle(sun, gcr) {
        if (sun.alt <= 0) return 0;
        const ideal = Math.atan2(-sun.vec[0], sun.vec[1]);
        const c = Math.cos(ideal) / gcr;
        let r = ideal;
        if (Math.abs(c) < 1) r = ideal - Math.sign(ideal) * Math.acos(Math.abs(c));
        return Math.max(-60, Math.min(60, r / DEG));
    },

    // Full chain for one array at one instant. Every loss is returned so the UI can
    // show where the energy went.
    //   shade    fraction of the array's direct sun that is blocked, 0..1
    //   soiling  fraction lost to dirt; snow fraction covered
    arrayOutput(a, irr, sun, weather, state) {
        const p = Solar.planeOfArray(irr, sun, a.tilt, a.az, weather.albedo);
        const zero = { ac: 0, nominal: 0, shade: 0, angle: 0, dirt: 0, heat: 0, fixed: 0, inverter: 0, clip: 0, poa: 0, cell: weather.temp };
        const raw = p.direct + p.diffuse;
        if (raw < 1) return zero;
        // A plain string is dragged down by its worst module: about twice the shaded share.
        const hit = Math.min(1, state.shade * (a.optimizers ? 1 : 2));
        const directLit = p.direct * (1 - hit);
        const afterShade = directLit + p.diffuse;
        const afterAngle = directLit * p.iam + p.diffuse * 0.96;
        const cover = (1 - state.soiling) * (1 - state.snow);
        const effective = afterAngle * cover;
        const cell = Solar.cellTemperature(weather.temp, effective, weather.wind, a.flush);
        const mod = Solar.MODULES[a.module];
        const heatFactor = Math.max(0.5, 1 + mod.gamma * (cell - 25));
        const k = a.kw / 1000 * (state.health === undefined ? 1 : state.health);
        const dcIdeal = k * effective * heatFactor;
        const dc = dcIdeal * (1 - Solar.FIXED_LOSS);
        const rating = a.kw / a.ratio;
        const unclipped = Solar.inverterAC(dc, rating);
        const ac = Math.min(rating, unclipped);
        return {
            ac,
            poa: raw,
            cell,
            nominal: k * raw,
            shade: k * (raw - afterShade),
            angle: k * (afterShade - afterAngle),
            dirt: k * (afterAngle - effective),
            heat: k * effective - dcIdeal,
            fixed: dcIdeal - dc,
            inverter: dc - unclipped,
            clip: unclipped - ac
        };
    }
};

window.Solar = Solar;
