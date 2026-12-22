// Общая 3D-сцена для «Техники в 3D» и 3D-режима карты мышц. Модуль грузится только вместе с этими экранами.
// Рендер идёт только пока он нужен: при паузе кадр рисуется по движению камеры, в фоне и вне экрана цикл остановлен.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildAthlete, paint, type Athlete } from "./athlete";
import { L, bindPose, buildRig, type Rig } from "./rig";
import type { Muscle } from "../../domain/catalog";

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Сетка фигуры строится один раз за сессию (≈0,3 с на ПК) и переиспользуется; скелет для каждой сцены свой. */
let cached: Athlete | undefined;
export function athleteReady() {
  return !!cached;
}
export function getAthlete(): Athlete {
  if (!cached) cached = buildAthlete(buildRig());
  return cached;
}

const rgb = (css: string): [number, number, number] => {
  const c = new THREE.Color(css);
  return [c.r, c.g, c.b];
};
export const HIGHLIGHT = { primary: "#c8f53c", secondary: "#f5b544" };

export function paintMuscles(a: Athlete, primary: Muscle[], secondary: Muscle[]) {
  paint(a, primary, secondary, rgb(HIGHLIGHT.primary), rgb(HIGHLIGHT.secondary));
}

/** Фигура: SkinnedMesh на общем скелете. Скелет переводится в позу привязки перед связыванием. */
export function skinnedAthlete(rig: Rig, a: Athlete) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
  const mesh = new THREE.SkinnedMesh(a.geometry, mat);
  bindPose(rig);
  mesh.add(rig.root);
  mesh.updateMatrixWorld(true);
  rig.skeleton.calculateInverses();
  mesh.bind(rig.skeleton, mesh.matrixWorld);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  // Скелет (а на нём манекен и гантели) — дочерний объект сетки, видимость в three.js наследуется:
  // фигуру прячем через материал, иначе вместе с ней пропадает и манекен (D4, 09).
  return { mesh, show: (v: boolean) => void (mat.visible = v), dispose: () => mat.dispose() };
}

/** Запасной манекен: капсулы на тех же костях (на слабых устройствах и по выбору пользователя). */
export function mannequin(rig: Rig, light: boolean) {
  const body = new THREE.MeshStandardMaterial({ color: light ? 0x5b6168 : 0xb9c0c7, roughness: 0.6 });
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(HIGHLIGHT.primary), roughness: 0.5 });
  const parts: THREE.Mesh[] = [];
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    parts.push(m);
    return m;
  };
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 6, 12);
  add(rig.spine, cap(0.12, L.spine), body, 0, L.spine / 2);
  add(rig.chest, cap(0.14, L.chest), accent, 0, L.chest / 2);
  add(rig.neck, cap(0.045, L.neck), body, 0, L.neck / 2);
  add(rig.head, new THREE.SphereGeometry(L.head, 20, 16), body, 0, L.head);
  add(rig.head, new THREE.SphereGeometry(0.025, 8, 8), accent, 0, L.head, L.head);
  add(rig.root, cap(0.1, 0.32), body).rotation.z = Math.PI / 2;
  for (let i = 0; i < 2; i++) {
    add(rig.shoulder[i], cap(0.05, L.upper), body, 0, -L.upper / 2);
    add(rig.elbow[i], cap(0.042, L.fore), body, 0, -L.fore / 2);
    add(rig.hand[i], new THREE.BoxGeometry(0.035, 0.1, 0.08), body, 0, -0.06);
    add(rig.hip[i], cap(0.07, L.thigh), body, 0, -L.thigh / 2);
    add(rig.knee[i], cap(0.055, L.shin), body, 0, -L.shin / 2);
    add(rig.ankle[i], new THREE.BoxGeometry(0.09, 0.06, L.foot + 0.02), body, 0, -0.045, L.foot / 2 - 0.06);
  }
  return {
    set visible(v: boolean) {
      for (const p of parts) p.visible = v;
    },
    dispose: () => {
      for (const p of parts) (p.removeFromParent(), p.geometry.dispose());
      body.dispose();
      accent.dispose();
    },
  };
}

export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: InstanceType<typeof OrbitControls>;
  /** Запросить кадр (при паузе — по движению камеры). */
  invalidate: () => void;
  /** Покадровая функция; true — нужен следующий кадр (анимация идёт). */
  onFrame: (fn: (dt: number) => boolean) => void;
  dispose: () => void;
};

export function createStage(el: HTMLElement): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true;
  el.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.minDistance = 1.2;
  controls.maxDistance = 7;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  scene.add(sun);
  const back = new THREE.DirectionalLight(0xffffff, 0.6);
  back.position.set(-2, 2, -3);
  scene.add(back);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 48), new THREE.MeshStandardMaterial({ color: 0x777777, transparent: true, opacity: 0.18 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  let frameFn: (dt: number) => boolean = () => false;
  let raf = 0, last = 0, dirty = true, onScreen = true, disposed = false;
  const visible = () => document.visibilityState === "visible" && onScreen;
  const setRunning = (v: boolean) => (el.dataset.running = v ? "1" : "0");
  const tick = (now: number) => {
    raf = 0;
    if (disposed || !visible()) return setRunning(false);
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const more = frameFn(dt);
    controls.update();
    renderer.render(scene, camera);
    dirty = false;
    if (more) raf = requestAnimationFrame(tick);
    else setRunning(false);
  };
  const invalidate = () => {
    dirty = true;
    if (raf || disposed || !visible()) return;
    last = 0;
    setRunning(true);
    raf = requestAnimationFrame(tick);
  };
  controls.addEventListener("change", () => {
    if (!raf) invalidate();
  });
  const onVis = () => {
    if (visible()) invalidate();
    else if (raf) (cancelAnimationFrame(raf), (raf = 0), setRunning(false));
  };
  document.addEventListener("visibilitychange", onVis);
  const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(([e]) => ((onScreen = e.isIntersecting), onVis())) : undefined;
  io?.observe(el);
  const resize = () => {
    const w = el.clientWidth, h = el.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    invalidate();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();
  void dirty;
  return {
    renderer,
    scene,
    camera,
    controls,
    invalidate,
    onFrame: (fn) => ((frameFn = fn), invalidate()),
    dispose: () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      setRunning(false);
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
      ro.disconnect();
      controls.dispose();
      scene.traverse((o: THREE.Object3D) => {
        // Общую сетку фигуры не освобождаем: она в кэше на сессию.
        if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
