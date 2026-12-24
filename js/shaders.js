// GLSL for the world view. Colours are authored in sRGB, lit in linear light.

const GLSL_COMMON = `
uniform vec3 uSunDir, uZenith, uHorizon, uGlow, uFogColor;
uniform float uTime, uCloud, uNight, uFlash;
uniform vec2 uWindDir;
uniform sampler2D uNoise;
float fbm(vec2 p){ return texture(uNoise, p).r; }
vec3 skyBase(vec3 d){
    float h = max(d.y, 0.0);
    vec3 c = mix(uHorizon, uZenith, pow(h, 0.45));
    float s = max(dot(d, uSunDir), 0.0);
    c += uGlow * (pow(s, 6.0) * 0.35 + pow(s, 48.0) * 0.5) * (1.0 - uCloud * 0.75);
    return c;
}
vec3 tone(vec3 c){
    c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
    return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}`;

const GLSL_VERTEX = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aUV;
layout(location=4) in vec2 aMat;
layout(location=5) in vec4 aPivot;
uniform mat4 uModel, uViewProj;
uniform float uTrack, uTime, uWind;
void pose(out vec3 p, out vec3 n){
    p = aPos; n = aNormal;
    if (aPivot.w > 0.5) {
        float c = cos(uTrack), s = sin(uTrack);
        vec2 d = p.xy - aPivot.xy;
        p.xy = aPivot.xy + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
        n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
    }
    p = (uModel * vec4(p, 1.0)).xyz;
    n = mat3(uModel) * n;
    if (aMat.x > 1.5 && aMat.x < 3.5) {
        float k = max(p.y - 1.5, 0.0) * 0.012 * uWind;
        p.x += sin(uTime * 1.7 + p.x * 0.35 + p.z * 0.2) * k;
        p.z += cos(uTime * 1.3 + p.z * 0.3) * k * 0.7;
    }
}`;

const SHADERS = {
    world: {
        vertex: GLSL_VERTEX + `
uniform mat4 uLightProj;
out vec3 vPos, vNormal, vColor, vLight;
out vec2 vUV;
flat out vec2 vMat;
void main(){
    vec3 p, n; pose(p, n);
    vPos = p; vNormal = n; vColor = aColor; vUV = aUV; vMat = aMat;
    vLight = (uLightProj * vec4(p + n * 0.09, 1.0)).xyz * 0.5 + 0.5;
    gl_Position = uViewProj * vec4(p, 1.0);
}`,
        fragment: GLSL_COMMON + `
uniform highp sampler2DShadow uShadow;
uniform vec3 uEye, uLightDir, uLightColor, uAmbientSky, uAmbientGround;
uniform vec3 uGrassA, uGrassB, uLeaf;
uniform float uLit[16];
uniform float uSnow, uBare, uDust, uPanelSnow, uSoc, uShadowOn, uSoft, uWet;
in vec3 vPos, vNormal, vColor, vLight;
in vec2 vUV;
flat in vec2 vMat;
out vec4 outColor;
float hash(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float shadowAt(){
    vec3 l = vLight;
    if (uShadowOn < 0.5 || l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0 || l.z > 1.0) return 1.0;
    float bias = 0.0007, s = 0.0, t = 1.1 / float(textureSize(uShadow, 0).x);
    if (uSoft < 0.5) s = texture(uShadow, vec3(l.xy, l.z - bias));
    else {
        for (int i = 0; i < 4; i++) {
            vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5) * 2.0 * t;
            s += texture(uShadow, vec3(l.xy + o, l.z - bias));
        }
        s *= 0.25;
    }
    vec2 e = abs(l.xy - 0.5) * 2.0;
    return mix(s, 1.0, smoothstep(0.88, 1.0, max(e.x, e.y)));
}
void main(){
    int m = int(vMat.x + 0.5);
    vec3 N = normalize(vNormal);
    vec3 V = normalize(uEye - vPos);
    vec3 base = pow(vColor, vec3(2.2));
    float glow = 0.0; vec3 emit = vec3(0.0);
    if (m == 2 && uBare > 0.01 && hash(floor(vPos * 5.0)) < uBare) discard;
    float grain = fbm(vPos.xz * 0.013);
    if (m == 1) {
        float g = fbm(vPos.xz * 0.05) * 0.6 + grain * 0.6;
        vec3 grass = mix(pow(uGrassA, vec3(2.2)), pow(uGrassB, vec3(2.2)), clamp(g + vColor.r - 0.5, 0.0, 1.0));
        // Mown stripes and tufts up close, broad meadow patches further off.
        float near = clamp(1.4 - length(uEye - vPos) / 130.0, 0.0, 1.0);
        float tuft = fbm(vPos.xz * 0.31) * 0.6 + fbm(vPos.zx * 0.83 + 0.4) * 0.4;
        grass *= mix(1.0, 0.62 + tuft * 0.76, near);
        grass = mix(grass, grass * vec3(1.22, 1.12, 0.72), smoothstep(0.55, 0.8, fbm(vPos.xz * 0.0047 + 0.2)) * 0.7);
        float steep = smoothstep(0.86, 0.68, N.y);
        base = mix(grass, base * 0.6 + vec3(0.03), steep * 0.75);
    } else if (m == 2) base = pow(uLeaf, vec3(2.2)) * (0.72 + vColor.r * 0.55);
    float snowy = 0.0;
    if (uSnow > 0.01 && m != 4 && m != 5 && m != 6 && m != 7 && m != 8) {
        snowy = smoothstep(0.35, 0.75, N.y) * smoothstep(0.02, 0.3, uSnow - grain * 0.25);
        if (m == 2 || m == 3) snowy *= 0.75;
        if (m == 0 && vPos.y < 0.2) snowy *= 0.3; // ploughed
        base = mix(base, vec3(0.80, 0.85, 0.92), snowy);
    }
    float ndl = max(dot(N, uLightDir), 0.0);
    if (m == 2 || m == 3) ndl = ndl * 0.75 + 0.25 * max(0.0, dot(N, uLightDir) * 0.5 + 0.5);
    float sh = ndl > 0.0 ? shadowAt() : 0.0;
    float drift = smoothstep(0.62 - uCloud * 0.45, 0.8 - uCloud * 0.35, fbm(vPos.xz * 0.0016 + uWindDir * uTime * 0.0022));
    float patchy = 1.0 - drift * 0.6 * smoothstep(0.05, 0.35, uCloud) * (1.0 - smoothstep(0.75, 1.0, uCloud));
    vec3 light = uLightColor * ndl * sh * patchy;
    light += mix(uAmbientGround, uAmbientSky, N.y * 0.5 + 0.5) + uFlash * vec3(0.7, 0.8, 1.0);
    if (m != 1 && vPos.y < 3.0 && m != 7) light *= mix(0.82, 1.0, clamp(vPos.y / 2.0, 0.0, 1.0)); // grounding
    vec3 col = base * light;
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
    if (m == 4) {
        vec2 cell = vUV / vec2(0.182, 0.182);
        vec2 module = vUV / vec2(1.134, 1.18);
        float fade = clamp(1.6 - length(uEye - vPos) / 70.0, 0.0, 1.0);
        vec2 ce = abs(fract(cell) - 0.5), me = abs(fract(module) - 0.5);
        float lines = smoothstep(0.44, 0.49, max(ce.x, ce.y)) * fade;
        float frame = smoothstep(0.462, 0.48, max(me.x, me.y)) * mix(0.55, 1.0, fade);
        vec3 pv = mix(vec3(0.010, 0.022, 0.060), vec3(0.045, 0.075, 0.14), lines);
        pv = mix(pv, vec3(0.32, 0.36, 0.42), frame);
        pv = mix(pv, vec3(0.34, 0.27, 0.18), clamp(uDust * 2.2, 0.0, 0.6) * (0.6 + 0.6 * fbm(vUV * 0.21 + vPos.xz * 0.05)));
        col = pv * light;
        col += skyBase(vec3(R.x, abs(R.y), R.z)) * (0.05 + 0.6 * fres) * (1.0 - uDust);
        float glint = pow(max(dot(R, uLightDir), 0.0), 260.0) * sh * (1.0 - uNight);
        col += uLightColor * glint * 2.2; glow = min(glint, 1.0);
        float cover = smoothstep(uPanelSnow, uPanelSnow - 0.12, fbm(vUV * 0.08 + 0.3) * 0.5 + fract(vUV.y * 0.21) * 0.5) * step(0.02, uPanelSnow);
        col = mix(col, vec3(0.82, 0.87, 0.93) * light, cover);
    } else if (m == 5) {
        float lit = uLit[int(vMat.y + 0.5)];
        vec3 glass = vec3(0.03, 0.05, 0.07) * light + skyBase(vec3(R.x, abs(R.y), R.z)) * (0.16 + 0.6 * fres);
        float on = lit * smoothstep(0.12, 0.7, uNight) * step(0.22, hash(floor(vPos * 0.55) + vMat.y));
        vec3 warm = vec3(1.0, 0.62, 0.26) * 1.7;
        col = mix(glass, warm, on * 0.92); glow = on * 0.55;
    } else if (m == 6) {
        float on = uLit[int(vMat.y + 0.5)] * smoothstep(0.1, 0.6, uNight);
        col = mix(col, base * 3.0, on); glow = on;
    } else if (m == 7) {
        vec2 q = vPos.xz * 0.043;
        float w1 = fbm(q + uTime * 0.012) * 0.6 + fbm(q.yx * 0.31 - uTime * 0.004) * 0.4, w2 = fbm(q * 1.63 - uTime * 0.015) * 0.6 + fbm(q * 0.37 + uTime * 0.005) * 0.4;
        vec3 wn = normalize(vec3((w1 - 0.5) * 0.32, 1.0, (w2 - 0.5) * 0.32));
        vec3 wr = reflect(-V, wn);
        float wf = 0.06 + 0.94 * pow(1.0 - max(dot(wn, V), 0.0), 4.0);
        col = mix(base * light * 0.8, skyBase(vec3(wr.x, abs(wr.y), wr.z)), wf);
        float g = pow(max(dot(wr, uLightDir), 0.0), 180.0);
        col += uLightColor * g * 1.4; glow = g * 0.6;
    } else if (m == 8) {
        float on = step(vUV.y, uSoc + 0.02);
        col = mix(vec3(0.03, 0.05, 0.06), vec3(0.05, 0.85, 0.70) * 1.5, on); glow = on * 0.7;
    } else if (m == 9) {
        col += skyBase(vec3(R.x, abs(R.y), R.z)) * (0.12 + 0.4 * fres);
    }
    if (uWet > 0.01 && N.y > 0.7 && m == 0) col = mix(col, col * 0.7 + skyBase(vec3(R.x, abs(R.y), R.z)) * 0.18, uWet);
    float dist = length(uEye - vPos);
    float fog = 1.0 - exp(-pow(dist / 520.0, 2.2) * (1.0 + uCloud * 1.6 + uWet));
    col = mix(col, skyBase(normalize(vec3(vPos.x - uEye.x, 0.02 * dist, vPos.z - uEye.z))), clamp(fog, 0.0, 1.0));
    outColor = vec4(tone(col), glow * (1.0 - fog));
}`
    },

    depth: {
        vertex: GLSL_VERTEX + `
out vec3 vPos; flat out float vLeaf;
void main(){ vec3 p, n; pose(p, n); vPos = p; vLeaf = abs(aMat.x - 2.0) < 0.5 ? 1.0 : 0.0; gl_Position = uViewProj * vec4(p, 1.0); }`,
        fragment: `
uniform float uBare; in vec3 vPos; flat in float vLeaf;
float hash(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){ if (vLeaf > 0.5 && uBare > 0.01 && hash(floor(vPos * 5.0)) < uBare) discard; }`
    },

    sky: {
        vertex: `
layout(location=0) in vec2 aPos; uniform mat4 uInverse; uniform vec3 uEye; out vec3 vDir;
void main(){ vec4 w = uInverse * vec4(aPos, 1.0, 1.0); vDir = w.xyz / w.w - uEye; gl_Position = vec4(aPos, 0.99999, 1.0); }`,
        fragment: GLSL_COMMON + `
uniform vec3 uMoonDir, uCloudLit, uCloudDark;
in vec3 vDir; out vec4 outColor;
float hash2(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main(){
    vec3 d = normalize(vDir);
    vec3 col = skyBase(d);
    float glow = 0.0;
    if (uNight > 0.02 && d.y > 0.0) {
        vec3 g = floor(d * 170.0);
        float s = step(0.9975, hash2(g)) * smoothstep(0.0, 0.25, d.y);
        float tw = 0.6 + 0.4 * sin(uTime * 2.0 + hash2(g + 3.0) * 40.0);
        col += s * tw * uNight * uNight * vec3(0.75, 0.82, 1.0) * (1.0 - uCloud);
        float md = dot(d, uMoonDir);
        float disc = smoothstep(0.99925, 0.9995, md);
        float bite = smoothstep(0.9990, 0.9994, dot(d, normalize(uMoonDir + vec3(0.018, 0.012, 0.0))));
        col += (disc * (1.0 - bite * 0.93) * 1.3 + pow(max(md, 0.0), 300.0) * 0.16) * uNight * vec3(0.85, 0.9, 1.0) * (1.0 - uCloud * 0.8);
    }
    float sd = dot(d, uSunDir);
    float disc = smoothstep(0.99955, 0.9998, sd) * step(-0.02, d.y);
    col += disc * (uGlow + 0.3) * 6.0 * (1.0 - uCloud * 0.9);
    glow = disc * (1.0 - uCloud);
    if (d.y > 0.0) {
        vec2 p = d.xz / (d.y + 0.14) * 0.055 + uWindDir * uTime * 0.0013;
        float n = fbm(p) * 0.62 + fbm(p * 2.7 + 0.31) * 0.28 + fbm(p * 6.1 - 0.2) * 0.12;
        float lo = mix(0.82, 0.16, uCloud);
        float c = smoothstep(lo, lo + 0.26, n) * smoothstep(0.0, 0.12, d.y);
        float lift = fbm(p + uSunDir.xz * 0.018);
        vec3 body = mix(uCloudLit, uCloudDark, clamp((n - lo) * 1.7 + (lift - 0.5) * 0.8 + uCloud * 0.25, 0.0, 1.0));
        body += uGlow * pow(max(sd, 0.0), 10.0) * 0.5 * (1.0 - uCloud * 0.6);
        col = mix(col, body + uFlash * 1.5, c * 0.95);
        glow *= 1.0 - c;
    }
    outColor = vec4(tone(col), glow);
}`
    },

    // Flat translucent shapes: placement map, selection outlines, light pools.
    overlay: {
        vertex: `
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aColor; layout(location=2) in vec2 aUV;
uniform mat4 uViewProj; out vec4 vColor; out vec2 vUV;
void main(){ vColor = aColor; vUV = aUV; gl_Position = uViewProj * vec4(aPos, 1.0); gl_Position.z -= 0.0006 * gl_Position.w; }`,
        fragment: `
in vec4 vColor; in vec2 vUV; uniform float uRadial, uAlpha; out vec4 outColor;
void main(){
    float a = vColor.a * uAlpha;
    if (uRadial > 0.5) { float r = length(vUV); a *= pow(max(0.0, 1.0 - r), 2.0); outColor = vec4(vColor.rgb * a, 0.0); }
    else { vec2 e = 1.0 - abs(vUV); float edge = 1.0 - smoothstep(0.0, 0.09, min(e.x, e.y)); a *= 0.72 + edge * 0.6; a = min(a, 1.0); outColor = vec4(vColor.rgb * a, a); }
}`
    },

    // Energy pulses on the wires.
    pulse: {
        vertex: `
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aColor;
uniform mat4 uViewProj; uniform float uPixels; out vec4 vColor;
void main(){ gl_Position = uViewProj * vec4(aPos, 1.0); gl_PointSize = clamp(uPixels * aColor.a / gl_Position.w, 2.5, 64.0); vColor = aColor; }`,
        fragment: `
in vec4 vColor; uniform float uNight; out vec4 outColor;
void main(){ float r = length(gl_PointCoord - 0.5) * 2.0;
    float halo = pow(max(0.0, 1.0 - r), 1.6), body = smoothstep(0.62, 0.45, r), core = smoothstep(0.34, 0.05, r);
    vec3 c = vColor.rgb * mix(0.92, 1.0, uNight);
    float a = max(body, halo * 0.55);
    outColor = vec4((c * max(body, halo * 0.7) + core * 0.5), a); }`
    },

    rain: {
        vertex: `
layout(location=0) in vec4 aSeed; uniform mat4 uViewProj; uniform vec3 uEye; uniform float uTime, uSnowfall, uAmount, uPixels; uniform vec2 uWindDir; out float vA;
void main(){
    vec3 box = vec3(90.0, 46.0, 90.0);
    float speed = mix(38.0, 4.0, uSnowfall) * (0.8 + aSeed.x * 0.4);
    vec3 p = aSeed.xyz * box; p.y -= uTime * speed; p.xz += uWindDir * uTime * mix(6.0, 2.0, uSnowfall);
    if (uSnowfall > 0.5) p.xz += vec2(sin(uTime + aSeed.x * 40.0), cos(uTime * 0.8 + aSeed.z * 40.0)) * 0.8;
    vec3 c = uEye; p = mod(p - c, box) - box * 0.5 + c;
    p.y += aSeed.w * 0.9 * (1.0 - uSnowfall); p.xz -= uWindDir * aSeed.w * 0.14 * (1.0 - uSnowfall);
    gl_Position = uViewProj * vec4(p, 1.0); gl_PointSize = clamp(uPixels * 0.16 / gl_Position.w, 1.0, 9.0);
    vA = step(fract(aSeed.x * 97.0), uAmount) * step(0.0, p.y);
    if (vA < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
        fragment: `
in float vA; uniform float uSnowfall, uNight; uniform vec3 uFogColor; out vec4 outColor;
void main(){ float a = mix(0.28, 0.85, uSnowfall) * (1.0 - uNight * 0.55);
    if (uSnowfall > 0.5) { float r = length(gl_PointCoord - 0.5) * 2.0; a *= smoothstep(1.0, 0.4, r); }
    outColor = vec4(vec3(0.85, 0.9, 0.97) * a, a); outColor.a *= 0.999; }`
    },

    copy: {
        vertex: 'layout(location=0) in vec2 aPos; out vec2 vUV; void main(){ vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }',
        blur: `
in vec2 vUV; uniform sampler2D uImage; uniform vec2 uStep; uniform float uBright; out vec4 outColor;
vec3 get(vec2 p){ vec4 t = texture(uImage, p); return uBright > 0.5 ? t.rgb * t.a : t.rgb; }
void main(){ vec3 c = get(vUV) * 0.227; float w[4]; w[0] = 0.1946; w[1] = 0.1216; w[2] = 0.054; w[3] = 0.0162;
    for (int i = 0; i < 4; i++) { vec2 o = uStep * (float(i) + 1.0); c += (get(vUV + o) + get(vUV - o)) * w[i]; }
    outColor = vec4(c, 1.0); }`,
        final: `
in vec2 vUV; uniform sampler2D uImage, uBloomA, uBloomB; uniform float uBloomOn, uDim; out vec4 outColor;
void main(){ vec3 c = texture(uImage, vUV).rgb;
    if (uBloomOn > 0.5) { vec3 b = texture(uBloomA, vUV).rgb * 0.75 + texture(uBloomB, vUV).rgb * 0.9; c = 1.0 - (1.0 - c) * (1.0 - clamp(b, 0.0, 1.0)); }
    vec2 q = vUV - 0.5; c *= 1.0 - dot(q, q) * 0.32; c *= uDim;
    outColor = vec4(c, 1.0); }`
    }
};

Object.assign(window, { SHADERS });
