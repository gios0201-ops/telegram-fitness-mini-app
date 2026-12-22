import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ANKLE_H, BAR_Y, HAND_ON_FLOOR, applyPose, buildRig, world } from "../../src/features/three/rig";
import { anims, animIds, lerpPose, phase } from "../../src/features/three/poses";
import { MUSCLES, buildAthlete } from "../../src/features/three/athlete";

const K = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1];
const rig = buildRig();
const frames = (id: keyof typeof anims) =>
  K.map((k) => {
    const a = anims[id];
    applyPose(rig, lerpPose(a.a, a.b, k), a.anchor, a.grip);
    return {
      k,
      grip: rig.grip.map(world),
      ankle: rig.ankle.map(world),
      toe: rig.toe.map(world),
      heel: rig.heel.map(world),
      chest: world(rig.chest),
    };
  });

describe("3D: общий скелет и контакты", () => {
  it("стык цикла: фаза в начале и в конце периода совпадает, середина — крайнее положение", () => {
    for (const id of animIds) {
      const p = anims[id].period;
      expect(phase(0, p)).toBeCloseTo(phase(p, p), 9);
      expect(phase(p / 2, p)).toBeCloseTo(1, 9);
    }
  });

  it("приседание и сгибание: стопы стоят на полу и не скользят", () => {
    for (const id of ["squat", "curl"] as const) {
      for (const f of frames(id)) {
        for (let i = 0; i < 2; i++) {
          expect(f.ankle[i].y).toBeCloseTo(ANKLE_H, 2);
          expect(Math.abs(f.ankle[i].z)).toBeLessThan(0.01);
          expect(f.toe[i].y).toBeGreaterThan(-0.02);
          expect(f.toe[i].y).toBeLessThan(0.05);
          expect(f.heel[i].y).toBeGreaterThan(-0.02);
        }
      }
    }
  });

  it("подтягивание: ладони на перекладине, ширина хвата постоянна, подъём есть", () => {
    const fs = frames("pullup");
    for (const f of fs)
      for (const g of f.grip) {
        expect(g.y).toBeCloseTo(BAR_Y, 2);
        expect(Math.abs(Math.abs(g.x) - anims.pullup.grip!)).toBeLessThan(0.03);
      }
    // Голова (центр ≈ 0,11 м над основанием, радиус ≈ 0,1 м) проходит за перекладиной, не задевая её.
    for (const k of K) {
      const a = anims.pullup;
      applyPose(rig, lerpPose(a.a, a.b, k), a.anchor, a.grip);
      const hc = rig.head.localToWorld(new THREE.Vector3(0, 0.11, 0));
      expect(Math.hypot(hc.y - BAR_Y, hc.z), `k=${k}`).toBeGreaterThan(0.13);
    }
    const rise = fs[fs.length - 1].chest.y - fs[0].chest.y;
    expect(rise).toBeGreaterThan(0.35);
    expect(fs[fs.length - 1].chest.y).toBeLessThan(BAR_Y); // грудь не проходит сквозь перекладину
  });

  it("жим лёжа: гриф над грудью, хват постоянный, гриф опускается", () => {
    const fs = frames("bench");
    for (const f of fs) {
      expect(Math.abs(f.grip[0].y - f.grip[1].y)).toBeLessThan(0.005);
      expect(Math.abs(Math.abs(f.grip[0].x) - anims.bench.grip!)).toBeLessThan(0.01);
      expect(f.grip[0].y - f.chest.y).toBeGreaterThan(0.3);
    }
    expect(fs[0].grip[0].y - fs[fs.length - 1].grip[0].y).toBeGreaterThan(0.15);
  });

  it("отжимание: ладони и носки на полу и на месте", () => {
    const fs = frames("pushup");
    const g0 = fs[0].grip.map((v) => v.clone());
    const t0 = fs[0].toe.map((v) => v.clone());
    for (const f of fs)
      for (let i = 0; i < 2; i++) {
        expect(f.grip[i].y).toBeCloseTo(HAND_ON_FLOOR, 2);
        expect(f.grip[i].distanceTo(g0[i])).toBeLessThan(0.02);
        expect(f.toe[i].y).toBeGreaterThan(-0.02);
        expect(f.toe[i].y).toBeLessThan(0.08);
        expect(f.toe[i].distanceTo(t0[i])).toBeLessThan(0.05);
        expect(f.chest.y).toBeGreaterThan(0.2);
      }
  });

  it("сгибание рук: гантель не заходит в бедро внизу и в корпус наверху", () => {
    for (const f of frames("curl"))
      for (const g of f.grip) {
        if (g.y < 1.0) expect(Math.abs(g.x) - 0.09).toBeGreaterThan(0.17); // внутренний диск снаружи бедра
        else expect(g.z).toBeGreaterThan(0.18); // перед грудью
      }
  });

  it("фигура: поверхность построена, мышцы размечены, подсвечиваемые мышцы есть на фигуре", () => {
    const a = buildAthlete(buildRig());
    const n = a.geometry.getAttribute("position").count;
    expect(n).toBeGreaterThan(5000);
    expect(a.muscle.length).toBe(n);
    expect(a.base.length).toBe(n * 3);
    const seen = new Set<number>();
    for (const m of a.muscle) if (m >= 0) seen.add(m);
    for (const id of animIds)
      for (const m of [...anims[id].muscles, ...anims[id].secondary]) expect(seen.has(MUSCLES.indexOf(m as never)), `${id}:${m}`).toBe(true);
    const sw = a.geometry.getAttribute("skinWeight");
    for (let v = 0; v < n; v += 97) expect(sw.getX(v) + sw.getY(v) + sw.getZ(v) + sw.getW(v)).toBeCloseTo(1, 3);
  });
});
