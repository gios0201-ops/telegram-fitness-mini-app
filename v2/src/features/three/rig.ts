// Общий скелет РОСТ 2.0 для пяти движений и анатомической фигуры: иерархия THREE.Bone без React и без рендера,
// поэтому позы и контакты с опорами проверяются unit-тестами в Node.
import * as THREE from "three";
import type { Anim, Pose } from "./poses";

const D = THREE.MathUtils.degToRad;
export const L = { thigh: 0.45, shin: 0.43, foot: 0.2, pelvisW: 0.1, spine: 0.24, chest: 0.24, neck: 0.08, head: 0.11, shoulderW: 0.19, upper: 0.3, fore: 0.27, hand: 0.18 };
export const BAR_Y = 2.25;
export const BENCH_TOP = 0.45;
/** Поза, в которой построена сетка: руки отведены, чтобы поверхность рук не срасталась с корпусом. */
export const BIND = { abduct: 35, hip: 4 };

export type Rig = {
  root: THREE.Bone;
  spine: THREE.Bone;
  chest: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  shoulder: [THREE.Bone, THREE.Bone];
  elbow: [THREE.Bone, THREE.Bone];
  hand: [THREE.Bone, THREE.Bone];
  /** Точка хвата в ладони: сюда крепится гриф, гантель, перекладина. */
  grip: [THREE.Bone, THREE.Bone];
  hip: [THREE.Bone, THREE.Bone];
  knee: [THREE.Bone, THREE.Bone];
  ankle: [THREE.Bone, THREE.Bone];
  toe: [THREE.Bone, THREE.Bone];
  heel: [THREE.Bone, THREE.Bone];
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
};

function bone(parent: THREE.Object3D | null, x: number, y: number, z = 0, name = "") {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  parent?.add(b);
  return b;
}

export function buildRig(): Rig {
  const root = bone(null, 0, 1, 0, "root");
  const spine = bone(root, 0, 0.02, 0, "spine");
  const chest = bone(spine, 0, L.spine, 0, "chest");
  const neck = bone(chest, 0, L.chest, 0, "neck");
  const head = bone(neck, 0, L.neck, 0, "head");
  const pair = <T,>(f: (s: 1 | -1, i: 0 | 1) => T): [T, T] => [f(1, 0), f(-1, 1)];
  const shoulder = pair((s) => bone(chest, s * L.shoulderW, L.chest - 0.04, 0, `shoulder${s}`));
  // Плечо: сначала вращение вокруг оси руки (Y), затем отведение (Z), затем сгибание (X).
  for (const b of shoulder) b.rotation.order = "XZY";
  const elbow = pair((s, i) => bone(shoulder[i], 0, -L.upper, 0, `elbow${s}`));
  const hand = pair((s, i) => bone(elbow[i], 0, -L.fore, 0, `hand${s}`));
  const grip = pair((s, i) => bone(hand[i], 0, -0.075, 0.0, `grip${s}`));
  const hip = pair((s) => bone(root, s * L.pelvisW, -0.04, 0, `hip${s}`));
  const knee = pair((s, i) => bone(hip[i], 0, -L.thigh, 0, `knee${s}`));
  const ankle = pair((s, i) => bone(knee[i], 0, -L.shin, 0, `ankle${s}`));
  const toe = pair((s, i) => bone(ankle[i], 0, -0.065, L.foot - 0.05, `toe${s}`));
  const heel = pair((s, i) => bone(ankle[i], 0, -0.075, -0.05, `heel${s}`));
  const bones: THREE.Bone[] = [];
  root.traverse((o: THREE.Object3D) => o instanceof THREE.Bone && bones.push(o));
  return { root, spine, chest, neck, head, shoulder, elbow, hand, grip, hip, knee, ankle, toe, heel, bones, skeleton: new THREE.Skeleton(bones) };
}

/** Поза привязки сетки. */
export function bindPose(rig: Rig) {
  for (const b of rig.bones) b.rotation.set(0, 0, 0);
  rig.root.position.set(0, 1, 0);
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    rig.shoulder[i].rotation.set(0, 0, s * D(BIND.abduct));
    rig.hip[i].rotation.z = s * D(BIND.hip);
  }
  rig.root.updateMatrixWorld(true);
}

export const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
export const mid = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().add(b).multiplyScalar(0.5);

/** Бисекция по углу сустава: f(угол) монотонна на отрезке, ищем ноль. */
function solve(set: (v: number) => void, err: () => number, lo: number, hi: number) {
  // Грубый проход шагом 5° находит отрезок со сменой знака; без смены — берём точку с наименьшей ошибкой.
  let best = lo, bestE = Infinity, prev = NaN, bracket: [number, number] | undefined;
  for (let v = lo; v <= hi + 1e-9; v += 5) {
    set(v);
    const e = err();
    if (Math.abs(e) < bestE) (bestE = Math.abs(e)), (best = v);
    if (!bracket && !Number.isNaN(prev) && Math.sign(e) !== Math.sign(prev)) bracket = [v - 5, v];
    prev = e;
  }
  if (!bracket) {
    set(best);
    return false;
  }
  [lo, hi] = bracket;
  set(lo);
  const elo = err();
  for (let n = 0; n < 22; n++) {
    const m = (lo + hi) / 2;
    set(m);
    if (Math.sign(err()) === Math.sign(elo)) lo = m;
    else hi = m;
  }
  set((lo + hi) / 2);
  return true;
}

/** Ширина хвата: отведение плеча подбирается так, чтобы ладонь оставалась на одной точке опоры. */
function fixGrip(rig: Rig, half: number) {
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? 1 : -1;
    const sh = rig.shoulder[i];
    const flex = sh.rotation.x, tw = sh.rotation.y;
    // Ищем рядом с заданным отведением: ширина хвата повторяется и при опущенной руке.
    const a0 = (s * sh.rotation.z * 180) / Math.PI;
    solve(
      (deg) => {
        sh.rotation.set(flex, tw, s * D(deg));
        rig.root.updateMatrixWorld(true);
      },
      () => Math.abs(world(rig.grip[i]).x) - half,
      Math.max(-30, a0 - 50),
      Math.min(180, a0 + 50),
    );
  }
}

/** Кисть в упоре: ладонь ложится на пол (кисть горизонтальна и направлена вперёд по ходу тела). */
function flattenHands(rig: Rig) {
  for (let i = 0; i < 2; i++) {
    const hb = rig.hand[i];
    solve(
      (deg) => {
        hb.rotation.x = D(deg);
        rig.root.updateMatrixWorld(true);
      },
      () => world(rig.grip[i]).y - world(rig.hand[i]).y,
      -120,
      0,
    );
  }
}

/** Применяет позу и ставит тело на опору (пол, перекладина, упор лёжа, скамья). Двигаются суставы, а не фигура целиком. */
export function applyPose(rig: Rig, p: Pose, anchor: Anim["anchor"], grip?: number) {
  const setJoints = (pitch: number) => {
    rig.root.position.set(0, 1, 0);
    rig.root.rotation.set(D(pitch), 0, 0);
    rig.spine.rotation.x = D(p.spine * 0.5);
    rig.chest.rotation.x = D(p.spine * 0.5);
    rig.neck.rotation.x = -D(p.spine * 0.3);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      rig.shoulder[i].rotation.set(-D(p.shoulder), s * D(p.twist), s * D(p.abduct));
      rig.elbow[i].rotation.x = -D(p.elbow);
      rig.hand[i].rotation.x = 0;
      rig.hip[i].rotation.set(-D(p.hip), 0, s * D(BIND.hip));
      rig.knee[i].rotation.x = D(p.knee);
      // Стопа на полу горизонтальна: сумма поворотов по цепочке корпус → бедро → колено → голеностоп равна нулю.
      rig.ankle[i].rotation.x = anchor === "plank" ? D(p.ankle) : D(p.hip - p.knee - pitch);
    }
    rig.root.updateMatrixWorld(true);
  };
  const shiftTo = (from: THREE.Vector3, to: THREE.Vector3) => {
    rig.root.position.add(to.clone().sub(from));
    rig.root.updateMatrixWorld(true);
  };
  if (anchor === "plank") {
    // Упор лёжа: ладони и носки неподвижны. Наклон тела ставит носки на пол на высоте ладоней,
    // сгибание плеча держит постоянное расстояние ладони — носки (PLANK_SPAN), локоть задан позой.
    const level = () => {
      let lo = 30, hi = 100;
      for (let n = 0; n < 20; n++) {
        const m = (lo + hi) / 2;
        setJoints(m);
        const hands = mid(world(rig.hand[0]), world(rig.hand[1]));
        const toes = mid(world(rig.toe[0]), world(rig.toe[1]));
        if (toes.y > hands.y) hi = m;
        else lo = m;
      }
      setJoints((lo + hi) / 2);
    };
    const base = p.shoulder;
    let flex = base;
    solve(
      (deg) => {
        flex = deg;
        p = { ...p, shoulder: deg };
        level();
      },
      () => world(rig.hand[0]).z - world(rig.toe[0]).z - PLANK_SPAN,
      base - 50,
      base + 50,
    );
    void flex;
    if (grip) fixGrip(rig, grip);
    flattenHands(rig);
    const hands = mid(world(rig.grip[0]), world(rig.grip[1]));
    // Ладони стоят в одной точке пола: опорная точка неподвижна во всём цикле.
    shiftTo(hands, new THREE.Vector3(0, HAND_ON_FLOOR, 0.45));
    return;
  }
  setJoints(p.pitch);
  if (grip) fixGrip(rig, grip);
  if (anchor === "feet") {
    // Стопы неподвижны: тело опускается и смещается над ними, а не стопы скользят по полу.
    const f = mid(world(rig.ankle[0]), world(rig.ankle[1]));
    shiftTo(f, new THREE.Vector3(0, ANKLE_H, 0));
  } else if (anchor === "bar") {
    const g = mid(world(rig.grip[0]), world(rig.grip[1]));
    shiftTo(g, new THREE.Vector3(0, BAR_Y, 0));
  } else {
    rig.root.position.set(0, BENCH_TOP + 0.12, 0.35);
    rig.root.updateMatrixWorld(true);
  }
}

/** Высота голеностопа над полом при стоянии (подошва на полу). */
export const ANKLE_H = 0.08;
/** Кисть в упоре: запястье над полом на толщину ладони. */
export const HAND_ON_FLOOR = 0.03;
/** Расстояние по полу от запястий до носков в упоре лёжа (м). */
export const PLANK_SPAN = 1.2;
