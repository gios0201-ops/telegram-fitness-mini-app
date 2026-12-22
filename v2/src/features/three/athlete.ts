// Процедурная спортивная фигура РОСТ 2.0 — собственная генерация, без сторонних моделей.
// Тело задаётся полем расстояний (SDF) из гладко сращённых примитивов по костям скелета в позе привязки,
// поверхность извлекается методом surface nets (одна цельная замкнутая сетка с кистями и стопами),
// веса вершин считаются по расстоянию до сегментов костей (до 4 костей на вершину).
// Одежда (футболка, шорты, кроссовки) — непрозрачные цвета вершин; зоны мышц — метки вершин для подсветки и выбора.
import * as THREE from "three";
import type { Muscle } from "../../domain/catalog";
import { bindPose, L, type Rig } from "./rig";

type V = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ——— SDF-примитивы ———
type Sdf = (x: number, y: number, z: number) => number;
type Prim = { f: Sdf; k: number; box: [number, number, number, number, number, number] };

/** Конус со скруглёнными концами между a и b с радиусами ra → rb (приближение, достаточное для сетки). */
function roundCone(a: V, b: V, ra: number, rb: number, k = 0.04): Prim {
  const ab = b.clone().sub(a), l2 = ab.lengthSq();
  const r = Math.max(ra, rb);
  return {
    k,
    box: [Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.min(a.z, b.z) - r, Math.max(a.x, b.x) + r, Math.max(a.y, b.y) + r, Math.max(a.z, b.z) + r],
    f: (x, y, z) => {
      const px = x - a.x, py = y - a.y, pz = z - a.z;
      const t = Math.min(1, Math.max(0, (px * ab.x + py * ab.y + pz * ab.z) / l2));
      const dx = px - ab.x * t, dy = py - ab.y * t, dz = pz - ab.z * t;
      return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
    },
  };
}

/** Эллипсоид в произвольной ориентации (оси u, v, w — ортонормированы). */
function ellipsoid(c: V, r: [number, number, number], u = v3(1, 0, 0), v = v3(0, 1, 0), w = v3(0, 0, 1), k = 0.04): Prim {
  const m = Math.max(...r);
  return {
    k,
    box: [c.x - m, c.y - m, c.z - m, c.x + m, c.y + m, c.z + m],
    f: (x, y, z) => {
      const px = x - c.x, py = y - c.y, pz = z - c.z;
      const a = (px * u.x + py * u.y + pz * u.z) / r[0], b = (px * v.x + py * v.y + pz * v.z) / r[1], cc = (px * w.x + py * w.y + pz * w.z) / r[2];
      const k0 = Math.sqrt(a * a + b * b + cc * cc);
      const k1 = Math.sqrt((a / r[0]) ** 2 + (b / r[1]) ** 2 + (cc / r[2]) ** 2);
      return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
    },
  };
}

/** Скруглённый параллелепипед в ориентации u, v, w с полуразмерами h и радиусом скругления rr. */
function roundBox(c: V, h: [number, number, number], rr: number, u: V, v: V, w: V, k = 0.02): Prim {
  const m = Math.hypot(...h) + rr;
  return {
    k,
    box: [c.x - m, c.y - m, c.z - m, c.x + m, c.y + m, c.z + m],
    f: (x, y, z) => {
      const px = x - c.x, py = y - c.y, pz = z - c.z;
      const qa = Math.abs(px * u.x + py * u.y + pz * u.z) - h[0] + rr;
      const qb = Math.abs(px * v.x + py * v.y + pz * v.z) - h[1] + rr;
      const qc = Math.abs(px * w.x + py * w.y + pz * w.z) - h[2] + rr;
      const ox = Math.max(qa, 0), oy = Math.max(qb, 0), oz = Math.max(qc, 0);
      return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qa, qb, qc), 0) - rr;
    },
  };
}

/** Гладкое объединение (polynomial smooth min). */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

const P = (b: THREE.Object3D) => b.getWorldPosition(v3());

/** Примитивы тела в позе привязки. */
function primitives(rig: Rig): Prim[] {
  const out: Prim[] = [];
  const root = P(rig.root), spine = P(rig.spine), chest = P(rig.chest), neck = P(rig.neck), head = P(rig.head);
  const X = v3(1, 0, 0), Y = v3(0, 1, 0), Z = v3(0, 0, 1);
  // Корпус: таз, живот, грудная клетка, плечевой пояс, грудные и ягодичные.
  out.push(ellipsoid(root.clone().add(v3(0, -0.02, 0)), [0.16, 0.12, 0.11]));
  out.push(ellipsoid(spine.clone().add(v3(0, 0.13, 0.005)), [0.14, 0.14, 0.1]));
  out.push(ellipsoid(chest.clone().add(v3(0, 0.1, -0.005)), [0.165, 0.165, 0.112]));
  out.push(roundCone(P(rig.shoulder[0]), P(rig.shoulder[1]), 0.06, 0.06, 0.06));
  for (const s of [1, -1]) {
    out.push(ellipsoid(chest.clone().add(v3(s * 0.075, 0.15, 0.065)), [0.08, 0.06, 0.045], X, Y, Z, 0.05));
    out.push(ellipsoid(root.clone().add(v3(s * 0.075, -0.07, -0.055)), [0.085, 0.09, 0.07], X, Y, Z, 0.05));
    // Трапеция от шеи к плечу.
    out.push(roundCone(neck.clone().add(v3(0, 0.03, -0.01)), P(rig.shoulder[s === 1 ? 0 : 1]).add(v3(-s * 0.03, 0.02, -0.01)), 0.045, 0.04, 0.05));
  }
  // Шея и голова (стилизованная, без лица).
  out.push(roundCone(neck.clone().add(v3(0, -0.02, 0)), head.clone().add(v3(0, 0.04, 0.005)), 0.055, 0.05, 0.03));
  const hc = head.clone().add(v3(0, L.head - 0.005, 0.01));
  out.push(ellipsoid(hc, [0.083, 0.108, 0.098], X, Y, Z, 0.03));
  out.push(ellipsoid(hc.clone().add(v3(0, -0.06, 0.03)), [0.064, 0.055, 0.07], X, Y, Z, 0.04));
  for (const s of [1, -1]) out.push(ellipsoid(hc.clone().add(v3(s * 0.083, -0.005, -0.005)), [0.012, 0.028, 0.018], X, Y, Z, 0.012));

  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const sh = P(rig.shoulder[i]), el = P(rig.elbow[i]), wr = P(rig.hand[i]);
    const up = el.clone().sub(sh).normalize(), fo = wr.clone().sub(el).normalize();
    // Рука: дельта, плечо, предплечье.
    const out1 = v3(s, 0, 0).sub(up.clone().multiplyScalar(up.x * s)).normalize();
    out.push(ellipsoid(sh.clone().add(up.clone().multiplyScalar(0.05)).add(out1.clone().multiplyScalar(0.012)), [0.062, 0.085, 0.064], out1, up, Z, 0.04));
    out.push(roundCone(sh, el, 0.056, 0.043, 0.04));
    out.push(ellipsoid(sh.clone().add(up.clone().multiplyScalar(0.17)).add(v3(0, 0, 0.012)), [0.045, 0.09, 0.045], out1, up, Z, 0.03));
    out.push(roundCone(el, el.clone().add(fo.clone().multiplyScalar(0.09)), 0.044, 0.046, 0.03));
    out.push(roundCone(el.clone().add(fo.clone().multiplyScalar(0.09)), wr, 0.046, 0.03, 0.03));
    // Кисть: ладонь, сомкнутые пальцы, большой палец. Ладонь обращена к бедру (толщина — по боковой оси).
    const side = v3(fo.y, -fo.x, 0).normalize(); // перпендикуляр к руке в плоскости XY
    const palm = wr.clone().add(fo.clone().multiplyScalar(0.05));
    out.push(roundBox(palm, [0.017, 0.048, 0.04], 0.014, side, fo, Z, 0.02));
    out.push(roundBox(wr.clone().add(fo.clone().multiplyScalar(0.125)), [0.012, 0.04, 0.036], 0.011, side, fo, Z, 0.012));
    out.push(roundCone(wr.clone().add(fo.clone().multiplyScalar(0.03)).add(v3(0, 0, 0.035)), wr.clone().add(fo.clone().multiplyScalar(0.095)).add(v3(0, 0, 0.055)).add(side.clone().multiplyScalar(-0.008)), 0.013, 0.01, 0.012));

    // Нога: бедро, квадрицепс, голень, икра, стопа (кроссовок).
    const hp = P(rig.hip[i]), kn = P(rig.knee[i]), an = P(rig.ankle[i]);
    const th = kn.clone().sub(hp).normalize();
    out.push(roundCone(hp.clone().add(v3(0, 0.03, 0)), kn, 0.088, 0.056, 0.06));
    out.push(ellipsoid(hp.clone().add(th.clone().multiplyScalar(0.21)).add(v3(0, 0, 0.022)), [0.068, 0.15, 0.066], X, th, Z, 0.05));
    out.push(roundCone(kn, an, 0.052, 0.034, 0.04));
    out.push(ellipsoid(kn.clone().add(v3(0, -0.14, -0.024)), [0.046, 0.1, 0.048], X, Y, Z, 0.04));
    const hl = P(rig.heel[i]), tp = P(rig.toe[i]);
    const fwd = tp.clone().sub(hl).setY(0).normalize();
    const fc = hl.clone().add(tp).multiplyScalar(0.5).add(v3(0, 0.012, 0.01));
    out.push(roundBox(fc, [0.045, 0.036, 0.135], 0.03, X, Y, fwd, 0.04));
  }
  return out;
}

export function bodySdf(prims: Prim[]): Sdf {
  return (x, y, z) => {
    let d = 1e9;
    for (const p of prims) d = smin(d, p.f(x, y, z), p.k);
    return d;
  };
}

/**
 * Поле только из примитивов рядом с кубом [c ± r]. Примитивы дальше запаса m не меняют знак и значения вблизи поверхности:
 * минимум по подмножеству не меньше полного, а вне запаса точка заведомо снаружи.
 */
export function nearSdf(prims: Prim[], cx: number, cy: number, cz: number, r: number, m = 0.06): Sdf {
  const list = prims.filter((p) => {
    const b = p.box, e = r + m + p.k;
    return cx + e > b[0] && cx - e < b[3] && cy + e > b[1] && cy - e < b[4] && cz + e > b[2] && cz - e < b[5];
  });
  return bodySdf(list);
}

// ——— Извлечение поверхности: naive surface nets с пропуском пустых блоков ———
export function surfaceNets(near: (cx: number, cy: number, cz: number, r: number) => Sdf, min: V, max: V, h: number) {
  const nx = Math.ceil((max.x - min.x) / h) + 1, ny = Math.ceil((max.y - min.y) / h) + 1, nz = Math.ceil((max.z - min.z) / h) + 1;
  const idx = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  const B = 4;
  const half = (Math.sqrt(3) * B * h) / 2;
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const bx = min.x + (i0 + B / 2) * h, by = min.y + (j0 + B / 2) * h, bz = min.z + (k0 + B / 2) * h;
        const f = near(bx, by, bz, (B / 2 + 1) * h);
        const c = f(bx, by, bz);
        const far = Math.abs(c) > half + h;
        for (let k = k0; k < Math.min(nz, k0 + B + 1); k++)
          for (let j = j0; j < Math.min(ny, j0 + B + 1); j++)
            for (let i = i0; i < Math.min(nx, i0 + B + 1); i++) val[idx(i, j, k)] = far ? c : f(min.x + i * h, min.y + j * h, min.z + k * h);
      }
  const cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos: number[] = [];
  const corners = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let n = 0; n < 8; n++) {
          cv[n] = val[idx(i + corners[n][0], j + corners[n][1], k + corners[n][2])];
          if (cv[n] < 0) mask |= 1 << n;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, cnt = 0;
        for (const [a, b] of edges) {
          if (cv[a] < 0 === cv[b] < 0) continue;
          const t = cv[a] / (cv[a] - cv[b]);
          sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
          sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
          sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
          cnt++;
        }
        cell[cid(i, j, k)] = pos.length / 3;
        pos.push(min.x + (i + sx / cnt) * h, min.y + (j + sy / cnt) * h, min.z + (k + sz / cnt) * h);
      }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = val[idx(i, j, k)] < 0, b = val[idx(i + 1, j, k)] < 0;
        if (a !== b) quad(cell[cid(i, j - 1, k - 1)], cell[cid(i, j, k - 1)], cell[cid(i, j, k)], cell[cid(i, j - 1, k)], b);
      }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const a = val[idx(i, j, k)] < 0, b = val[idx(i, j + 1, k)] < 0;
        if (a !== b) quad(cell[cid(i - 1, j, k - 1)], cell[cid(i - 1, j, k)], cell[cid(i, j, k)], cell[cid(i, j, k - 1)], b);
      }
  for (let k = 0; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const a = val[idx(i, j, k)] < 0, b = val[idx(i, j, k + 1)] < 0;
        if (a !== b) quad(cell[cid(i - 1, j - 1, k)], cell[cid(i, j - 1, k)], cell[cid(i, j, k)], cell[cid(i - 1, j, k)], b);
      }
  return { pos: new Float32Array(pos), index: pos.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index) };
}

// ——— Веса, одежда и зоны мышц ———
export const MUSCLES: Muscle[] = ["chest", "lats", "traps", "shoulders", "rearDelts", "biceps", "triceps", "forearms", "abs", "obliques", "lowerBack", "glutes", "quads", "hamstrings", "calves", "adductors"];

type Seg = { bone: number; a: V; b: V; part: string; side: 0 | 1 | -1 };

function segments(rig: Rig): Seg[] {
  const bi = (b: THREE.Bone) => rig.bones.indexOf(b);
  const s: Seg[] = [];
  s.push({ bone: bi(rig.root), a: P(rig.root).add(v3(0, -0.1, 0)), b: P(rig.root).add(v3(0, 0.04, 0)), part: "pelvis", side: 0 });
  s.push({ bone: bi(rig.spine), a: P(rig.spine), b: P(rig.chest), part: "spine", side: 0 });
  s.push({ bone: bi(rig.chest), a: P(rig.chest), b: P(rig.neck), part: "chest", side: 0 });
  s.push({ bone: bi(rig.neck), a: P(rig.neck), b: P(rig.head), part: "neck", side: 0 });
  s.push({ bone: bi(rig.head), a: P(rig.head), b: P(rig.head).add(v3(0, 0.2, 0)), part: "head", side: 0 });
  for (let i = 0; i < 2; i++) {
    const sd = i === 0 ? 1 : -1;
    const wr = P(rig.hand[i]), dir = wr.clone().sub(P(rig.elbow[i])).normalize();
    s.push({ bone: bi(rig.shoulder[i]), a: P(rig.shoulder[i]), b: P(rig.elbow[i]), part: "upper", side: sd });
    s.push({ bone: bi(rig.elbow[i]), a: P(rig.elbow[i]), b: wr, part: "fore", side: sd });
    s.push({ bone: bi(rig.hand[i]), a: wr, b: wr.clone().add(dir.multiplyScalar(L.hand)), part: "hand", side: sd });
    s.push({ bone: bi(rig.hip[i]), a: P(rig.hip[i]), b: P(rig.knee[i]), part: "thigh", side: sd });
    s.push({ bone: bi(rig.knee[i]), a: P(rig.knee[i]), b: P(rig.ankle[i]), part: "shin", side: sd });
    s.push({ bone: bi(rig.ankle[i]), a: P(rig.heel[i]), b: P(rig.toe[i]), part: "foot", side: sd });
  }
  return s;
}

export type Athlete = {
  geometry: THREE.BufferGeometry;
  /** Мышца для каждой вершины (индекс в MUSCLES, −1 — нет). */
  muscle: Int8Array;
  /** Базовые цвета (одежда и кожа) для сброса подсветки. */
  base: Float32Array;
  ms: number;
};

const COL = { shirt: [0.17, 0.19, 0.22], shorts: [0.1, 0.11, 0.13], skin: [0.8, 0.64, 0.53], shoe: [0.9, 0.91, 0.9], sole: [0.25, 0.26, 0.27] } as const;

/** Генерация фигуры под скелет rig (скелет переводится в позу привязки). h — шаг сетки, м. */
export function buildAthlete(rig: Rig, h = 0.014): Athlete {
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  bindPose(rig);
  const prims = primitives(rig);
  const { pos, index } = surfaceNets((x, y, z, r) => nearSdf(prims, x, y, z, r), v3(-0.72, -0.02, -0.22), v3(0.72, 1.86, 0.32), h);
  const n = pos.length / 3;
  const normal = new Float32Array(n * 3);
  const e = h * 0.5;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const f = nearSdf(prims, x, y, z, e);
    const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    normal[i * 3] = gx / l;
    normal[i * 3 + 1] = gy / l;
    normal[i * 3 + 2] = gz / l;
  }
  const segs = segments(rig);
  const S = segs.length;
  const sa = new Float64Array(S * 3), sab = new Float64Array(S * 3), sl2 = new Float64Array(S);
  segs.forEach((s, k) => {
    sa.set([s.a.x, s.a.y, s.a.z], k * 3);
    const ab = s.b.clone().sub(s.a);
    sab.set([ab.x, ab.y, ab.z], k * 3);
    sl2[k] = ab.lengthSq();
  });
  const skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4), color = new Float32Array(n * 3), muscle = new Int8Array(n).fill(-1);
  const root = P(rig.root), chest = P(rig.chest), spine = P(rig.spine);
  const p = v3();
  const dist = new Float64Array(S), tpar = new Float64Array(S), order = new Int32Array(S);
  for (let i = 0; i < n; i++) {
    p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    for (let k = 0; k < S; k++) {
      const px = p.x - sa[k * 3], py = p.y - sa[k * 3 + 1], pz = p.z - sa[k * 3 + 2];
      const t = Math.min(1, Math.max(0, (px * sab[k * 3] + py * sab[k * 3 + 1] + pz * sab[k * 3 + 2]) / sl2[k]));
      const dx = px - sab[k * 3] * t, dy = py - sab[k * 3 + 1] * t, dz = pz - sab[k * 3 + 2] * t;
      dist[k] = Math.sqrt(dx * dx + dy * dy + dz * dz);
      tpar[k] = t;
      order[k] = k;
    }
    // Четыре ближайших сегмента (частичная сортировка вставками).
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < S; b++) if (dist[order[b]] < dist[order[a]]) [order[a], order[b]] = [order[b], order[a]];
    let sum = 0;
    const w = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) sum += w[k] = 1 / Math.pow(Math.max(dist[order[k]], 0.01), 6);
    for (let k = 0; k < 4; k++) {
      skinIndex[i * 4 + k] = segs[order[k]].bone;
      skinWeight[i * 4 + k] = w[k] / sum;
    }
    const ds = [{ s: segs[order[0]], t: tpar[order[0]] }];
    const dom = ds[0];
    const part = dom.s.part, t = dom.t;
    // Одежда: футболка с коротким рукавом, шорты до середины бедра, кроссовки.
    let c: readonly number[] = COL.skin;
    if (part === "spine" || part === "chest" || (part === "upper" && t < 0.42)) c = COL.shirt;
    if (part === "pelvis") c = p.y > root.y + 0.03 ? COL.shirt : COL.shorts;
    if (part === "thigh" && t < 0.5) c = COL.shorts;
    if (part === "foot" || (part === "shin" && t > 0.93)) c = p.y < 0.025 ? COL.sole : COL.shoe;
    color.set(c, i * 3);
    // Зоны мышц (вид спереди: +Z).
    const ax = Math.abs(p.x), front = p.z > 0.0;
    let m: Muscle | undefined;
    if (part === "chest" || part === "spine") {
      const yc = p.y - chest.y;
      if (yc > 0.18 && p.z < 0.03) m = "traps";
      else if (yc > 0.05 && yc <= 0.24 && p.z > 0.035 && ax < 0.17) m = "chest";
      else if (yc > -0.08 && yc <= 0.18 && p.z < -0.01 && ax > 0.05) m = "lats";
      else if (p.y > spine.y + 0.02 && yc <= 0.06 && p.z > 0.04 && ax < 0.07) m = "abs";
      else if (p.y > root.y && yc <= 0.06 && ax >= 0.07 && p.z > -0.03) m = "obliques";
      else if (p.y > root.y + 0.02 && yc <= -0.02 && p.z < -0.03 && ax < 0.08) m = "lowerBack";
    } else if (part === "neck") {
      if (p.z < 0.0) m = "traps";
    } else if (part === "pelvis") {
      if (p.z < -0.03 && p.y < root.y + 0.02) m = "glutes";
      else if (p.z > 0.04 && p.y > root.y - 0.02 && ax < 0.08) m = "abs";
    } else if (part === "upper") {
      const fz = p.z;
      if (t < 0.28) m = fz < -0.02 ? "rearDelts" : "shoulders";
      else m = fz > 0 ? "biceps" : "triceps";
    } else if (part === "fore") {
      if (t < 0.85) m = "forearms";
    } else if (part === "thigh") {
      const hipX = P(rig.hip[dom.s.side === 1 ? 0 : 1]).x;
      const medial = Math.abs(p.x) < Math.abs(hipX) * 0.75 + (1 - t) * 0;
      if (t > 0.04 && t < 0.93) m = front ? (medial && p.z < 0.04 ? "adductors" : "quads") : medial && p.z > -0.03 ? "adductors" : "hamstrings";
    } else if (part === "shin") {
      if (t < 0.8 && p.z < 0.015) m = "calves";
    }
    if (m) muscle[i] = MUSCLES.indexOf(m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return { geometry: g, muscle, base: color.slice(), ms: (typeof performance !== "undefined" ? performance.now() : 0) - t0 };
}

/** Подсветка: основные мышцы — цвет primary, вспомогательные — secondary, остальное — одежда и кожа. */
export function paint(a: Athlete, primary: Muscle[], secondary: Muscle[], cPrimary: [number, number, number], cSecondary: [number, number, number]) {
  const col = a.geometry.getAttribute("color") as THREE.BufferAttribute;
  const arr = col.array as Float32Array;
  const pi = new Set(primary.map((m) => MUSCLES.indexOf(m))), si = new Set(secondary.map((m) => MUSCLES.indexOf(m)));
  for (let i = 0; i < a.muscle.length; i++) {
    const m = a.muscle[i];
    if (pi.has(m)) arr.set(cPrimary, i * 3);
    else if (si.has(m)) arr.set(cSecondary, i * 3);
    else arr.set(a.base.subarray(i * 3, i * 3 + 3), i * 3);
  }
  col.needsUpdate = true;
}

/** Мышца треугольника (большинство вершин). */
export function muscleOfFace(a: Athlete, face: { a: number; b: number; c: number }): Muscle | undefined {
  const ids = [a.muscle[face.a], a.muscle[face.b], a.muscle[face.c]].filter((x) => x >= 0);
  if (!ids.length) return undefined;
  const best = ids.sort((x, y) => ids.filter((v) => v === y).length - ids.filter((v) => v === x).length)[0];
  return MUSCLES[best];
}
