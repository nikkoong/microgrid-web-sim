// Small WebGL2 toolkit: matrices, shader programs, and a mesh builder for low-poly shapes.

const Mat4 = {
    identity() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
    multiply(a, b) {
        const o = new Float32Array(16);
        for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
            o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
        return o;
    },
    perspective(fovY, aspect, near, far, shiftX, shiftY) {
        const f = 1 / Math.tan(fovY / 2), o = new Float32Array(16);
        o[0] = f / aspect; o[5] = f;
        o[8] = -shiftX; o[9] = -shiftY;
        o[10] = (far + near) / (near - far); o[11] = -1;
        o[14] = 2 * far * near / (near - far);
        return o;
    },
    ortho(half, near, far) {
        const o = new Float32Array(16);
        o[0] = 1 / half; o[5] = 1 / half; o[10] = -2 / (far - near);
        o[14] = -(far + near) / (far - near); o[15] = 1;
        return o;
    },
    lookAt(eye, at, up) {
        const z = Vec.norm(Vec.sub(eye, at));
        const x = Vec.norm(Vec.cross(up, z));
        const y = Vec.cross(z, x);
        return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
            -Vec.dot(x, eye), -Vec.dot(y, eye), -Vec.dot(z, eye), 1]);
    },
    // Translation plus a turn about the vertical axis.
    place(x, y, z, yaw, scale = 1) {
        const c = Math.cos(yaw) * scale, s = Math.sin(yaw) * scale;
        return new Float32Array([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, y, z, 1]);
    },
    project(m, p) {
        const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
        return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, w];
    },
    invert(m) {
        const o = new Float32Array(16), a = Array.from(m), inv = Array.from(Mat4.identity());
        for (let i = 0; i < 4; i++) {
            let p = i;
            for (let r = i + 1; r < 4; r++) if (Math.abs(a[i * 4 + r]) > Math.abs(a[i * 4 + p])) p = r;
            if (p !== i) for (let c = 0; c < 4; c++) {
                [a[c * 4 + i], a[c * 4 + p]] = [a[c * 4 + p], a[c * 4 + i]];
                [inv[c * 4 + i], inv[c * 4 + p]] = [inv[c * 4 + p], inv[c * 4 + i]];
            }
            const d = a[i * 4 + i] || 1e-12;
            for (let c = 0; c < 4; c++) { a[c * 4 + i] /= d; inv[c * 4 + i] /= d; }
            for (let r = 0; r < 4; r++) {
                if (r === i) continue;
                const f = a[i * 4 + r];
                for (let c = 0; c < 4; c++) { a[c * 4 + r] -= f * a[c * 4 + i]; inv[c * 4 + r] -= f * inv[c * 4 + i]; }
            }
        }
        o.set(inv);
        return o;
    }
};

class Program {
    constructor(gl, vertex, fragment, attributes) {
        this.gl = gl;
        this.handle = gl.createProgram();
        [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, src]) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
                throw new Error('Shader: ' + gl.getShaderInfoLog(s));
            }
            gl.attachShader(this.handle, s);
        });
        attributes.forEach((name, i) => gl.bindAttribLocation(this.handle, i, name));
        gl.linkProgram(this.handle);
        if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS) && !gl.isContextLost()) {
            throw new Error('Link: ' + gl.getProgramInfoLog(this.handle));
        }
        this.loc = {};
        const n = gl.getProgramParameter(this.handle, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < n; i++) {
            const u = gl.getActiveUniform(this.handle, i);
            this.loc[u.name.replace('[0]', '')] = { at: gl.getUniformLocation(this.handle, u.name), type: u.type, size: u.size };
        }
    }

    use() { this.gl.useProgram(this.handle); return this; }

    // Sets any uniforms this program actually has, by type.
    set(values) {
        const gl = this.gl;
        for (const k in values) {
            const u = this.loc[k], v = values[k];
            if (!u) continue;
            if (u.type === gl.FLOAT) { if (u.size > 1) gl.uniform1fv(u.at, v); else gl.uniform1f(u.at, v); } else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, v);
            else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, v);
            else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, v);
            else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.at, false, v);
            else gl.uniform1i(u.at, v);
        }
        return this;
    }
}

// Material ids understood by the main shader.
const MAT = { matte: 0, terrain: 1, leaf: 2, evergreen: 3, solar: 4, window: 5, lamp: 6, water: 7, led: 8, metal: 9 };
const STRIDE = 17;

function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

class MeshBuilder {
    constructor() {
        this.data = new Float32Array(STRIDE * 4096);
        this.count = 0;
        this.mat = 0;
        this.id = 0;
        this.pivot = [0, 0, 0, 0];
        this.color = [1, 1, 1];
    }

    paint(hex, mat = MAT.matte, id = 0) {
        this.color = typeof hex === 'string' ? rgb(hex) : hex;
        this.mat = mat;
        this.id = id;
        return this;
    }

    vertex(p, n, u, v) {
        const o = this.count * STRIDE;
        if (o + STRIDE > this.data.length) {
            const bigger = new Float32Array(this.data.length * 2);
            bigger.set(this.data);
            this.data = bigger;
        }
        const d = this.data;
        d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2];
        d[o + 3] = n[0]; d[o + 4] = n[1]; d[o + 5] = n[2];
        d[o + 6] = this.color[0]; d[o + 7] = this.color[1]; d[o + 8] = this.color[2];
        d[o + 9] = u; d[o + 10] = v;
        d[o + 11] = this.mat; d[o + 12] = this.id;
        d[o + 13] = this.pivot[0]; d[o + 14] = this.pivot[1]; d[o + 15] = this.pivot[2]; d[o + 16] = this.pivot[3];
        this.count++;
    }

    tri(a, b, c, uv) {
        const n = Vec.norm(Vec.cross(Vec.sub(b, a), Vec.sub(c, a)));
        this.vertex(a, n, uv ? uv[0] : 0, uv ? uv[1] : 0);
        this.vertex(b, n, uv ? uv[2] : 0, uv ? uv[3] : 0);
        this.vertex(c, n, uv ? uv[4] : 0, uv ? uv[5] : 0);
    }

    // Counter-clockwise seen from outside.
    quad(a, b, c, d, w = 1, h = 1) {
        this.tri(a, b, c, [0, 0, w, 0, w, h]);
        this.tri(a, c, d, [0, 0, w, h, 0, h]);
        return this;
    }

    // Box standing on (x, y, z), turned by yaw.
    box(x, y, z, w, h, d, yaw = 0) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const p = (i, j, k) => { const a = i * w / 2, b = k * d / 2; return [x + a * c + b * s, y + j * h, z - a * s + b * c]; };
        this.quad(p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), w, h);
        this.quad(p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), w, h);
        this.quad(p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), d, h);
        this.quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), d, h);
        this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), w, d);
        return this;
    }

    // Beam between two points with a square section.
    beam(a, b, t) {
        const f = Vec.norm(Vec.sub(b, a));
        const side = Vec.norm(Vec.cross(f, Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
        const up = Vec.cross(side, f);
        const at = (p, i, j) => [p[0] + (side[0] * i + up[0] * j) * t, p[1] + (side[1] * i + up[1] * j) * t, p[2] + (side[2] * i + up[2] * j) * t];
        [[1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1]].forEach(e => {
            this.quad(at(a, e[0], e[1]), at(b, e[0], e[1]), at(b, e[2], e[3]), at(a, e[2], e[3]));
        });
        return this;
    }

    cone(x, y, z, r0, r1, h, seg = 8, twist = 0) {
        for (let i = 0; i < seg; i++) {
            const a = (i / seg) * 2 * Math.PI + twist, b = ((i + 1) / seg) * 2 * Math.PI + twist;
            const p = (t, r, yy) => [x + Math.cos(t) * r, yy, z - Math.sin(t) * r];
            if (r1 > 0.001) {
                this.quad(p(a, r0, y), p(b, r0, y), p(b, r1, y + h), p(a, r1, y + h));
                this.tri([x, y + h, z], p(a, r1, y + h), p(b, r1, y + h));
            } else this.tri(p(a, r0, y), p(b, r0, y), [x, y + h, z]);
        }
        return this;
    }

    // Faceted lump, for tree crowns, bushes and rocks.
    blob(x, y, z, rx, ry, rz, detail, rng, rough = 0.16) {
        const base = MeshBuilder.sphere(detail);
        const pts = base.points.map(p => {
            const k = 1 - rough + rng.next() * rough * 2;
            return [x + p[0] * rx * k, y + p[1] * ry * k, z + p[2] * rz * k];
        });
        base.faces.forEach(f => this.tri(pts[f[0]], pts[f[1]], pts[f[2]]));
        return this;
    }

    static sphere(detail) {
        MeshBuilder.cache = MeshBuilder.cache || {};
        if (MeshBuilder.cache[detail]) return MeshBuilder.cache[detail];
        const t = (1 + Math.sqrt(5)) / 2;
        const points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(Vec.norm);
        let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
            [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
        for (let k = 0; k < detail; k++) {
            const mid = {}, next = [];
            const m = (a, b) => {
                const key = a < b ? a + '_' + b : b + '_' + a;
                if (mid[key] === undefined) {
                    points.push(Vec.norm([(points[a][0] + points[b][0]) / 2, (points[a][1] + points[b][1]) / 2, (points[a][2] + points[b][2]) / 2]));
                    mid[key] = points.length - 1;
                }
                return mid[key];
            };
            faces.forEach(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); });
            faces = next;
        }
        return (MeshBuilder.cache[detail] = { points, faces });
    }

    upload(gl, mesh) {
        const m = mesh || { vao: gl.createVertexArray(), buffer: gl.createBuffer() };
        gl.bindVertexArray(m.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * STRIDE), gl.STATIC_DRAW);
        [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 2, 9], [4, 2, 11], [5, 4, 13]].forEach(([i, n, at]) => {
            gl.enableVertexAttribArray(i);
            gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, at * 4);
        });
        gl.bindVertexArray(null);
        m.count = this.count;
        return m;
    }
}

Object.assign(window, { Mat4, Program, MeshBuilder, MAT, rgb });
