// 3D-режим карты мышц (08.1). Грузится лениво по кнопке «3D-фигура»; без WebGL остаётся 2D-карта с тем же выбором.
// Нажатие на фигуру определяет мышцу по разметке вершин сетки и ведёт к тому же списку упражнений, что и 2D-карта.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { muscleNames, type Muscle } from "../../domain/catalog";
import { Choice } from "../../shared/ui/kit";
import { muscleOfFace } from "./athlete";
import { HIGHLIGHT, athleteReady, createStage, getAthlete, paintMuscles, webglAvailable } from "./stage";

const regions = { all: { y: 0.95, d: 3.2 }, upper: { y: 1.4, d: 1.7 }, core: { y: 1.1, d: 1.6 }, legs: { y: 0.55, d: 2.0 } } as const;
type Region = keyof typeof regions;
type Side = "front" | "back";
// Фигура показана в позе привязки (руки разведены, корпус виден) без скиннинга: сетка статична, выбор точен.

export default function Anatomy3D({ selected, onSelect, onFail }: { selected?: Muscle; onSelect: (m: Muscle) => void; onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [region, setRegion] = useState<Region>("all");
  const [side, setSide] = useState<Side>("front");
  const [preparing, setPreparing] = useState(!athleteReady());
  const ctl = useRef({ view: (_r: Region, _s: Side) => {}, paint: (_m?: Muscle) => {}, onSelect, onFail, selected });
  Object.assign(ctl.current, { onSelect, onFail, selected });

  useEffect(() => {
    if (!host.current) return;
    const fail = () => ctl.current.onFail();
    if (!webglAvailable()) return fail();
    const el = host.current;
    let stage: ReturnType<typeof createStage>;
    try {
      stage = createStage(el);
    } catch {
      return fail();
    }
    const { scene, camera, controls, renderer } = stage;
    let figure: { mesh: THREE.Mesh; dispose: () => void } | undefined;
    ctl.current.view = (r, s) => {
      const { y, d } = regions[r];
      camera.position.set(0, y + 0.1, s === "front" ? d : -d);
      controls.target.set(0, y, 0);
      controls.update();
      stage.invalidate();
    };
    ctl.current.paint = (m) => {
      if (!figure) return;
      paintMuscles(getAthlete(), m ? [m] : [], []);
      stage.invalidate();
    };
    ctl.current.view("all", "front");

    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | undefined;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      // Короткое нажатие без перетаскивания — выбор; перетаскивание вращает камеру.
      if (!down || !figure || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObject(figure.mesh, false)[0];
      const m = hit?.face ? muscleOfFace(getAthlete(), hit.face) : undefined;
      if (m) ctl.current.onSelect(m);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    const timer = window.setTimeout(() => {
      try {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
        const mesh = new THREE.Mesh(getAthlete().geometry, mat);
        scene.add(mesh);
        figure = { mesh, dispose: () => (mesh.removeFromParent(), mat.dispose()) };
      } catch {
        return fail();
      }
      setPreparing(false);
      ctl.current.paint(ctl.current.selected);
    }, 30);
    stage.onFrame(() => false);
    return () => {
      window.clearTimeout(timer);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      figure?.dispose();
      stage.dispose();
    };
  }, []);

  useEffect(() => ctl.current.paint(selected), [selected]);

  const go = (r: Region, s: Side) => (setRegion(r), setSide(s), ctl.current.view(r, s));
  return (
    <div className="anatomy3d">
      <div ref={host} className="stage3d" data-testid="anatomy3d" role="img" aria-label="3D-фигура: нажмите на мышцу, чтобы увидеть упражнения. Перетаскивайте, чтобы повернуть.">
        {preparing && <p className="stage3d__note">Готовим фигуру…</p>}
      </div>
      <p className="legend3d small">
        <span className="legend3d__dot" style={{ background: HIGHLIGHT.primary }} /> {selected ? `выбрано: ${muscleNames[selected]}` : "нажмите на мышцу на фигуре или выберите её в списке"}
      </p>
      <div className="chips" role="radiogroup" aria-label="Область тела">
        {(
          [
            ["all", "Всё тело"],
            ["upper", "Верх"],
            ["core", "Корпус"],
            ["legs", "Ноги"],
          ] as const
        ).map(([r, t]) => (
          <Choice key={r} compact selected={region === r} onToggle={() => go(r, side)} title={t} />
        ))}
      </div>
      <div className="chips" role="radiogroup" aria-label="Сторона">
        <Choice compact selected={side === "front"} onToggle={() => go(region, "front")} title="Спереди" />
        <Choice compact selected={side === "back"} onToggle={() => go(region, "back")} title="Сзади" />
      </div>
    </div>
  );
}
