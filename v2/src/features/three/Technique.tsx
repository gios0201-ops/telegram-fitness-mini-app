// 3D-техника (этап 08, доработка 08.1). Модуль грузится лениво только с этого экрана: three.js не попадает в основной бандл.
// Основной режим — собственная стилизованная фигура (процедурная сетка с весами на общем скелете, см. athlete.ts и rig.ts);
// запасной — манекен из капсул на тех же костях. Это наглядная схема движения, а не проверка техники специалистом.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useApp } from "../../app/ctx";
import { muscleNames } from "../../domain/catalog";
import { Button, Choice } from "../../shared/ui/kit";
import { reducedMotion } from "../../shared/ui/kit";
import { anims, lerpPose, phase, type AnimId } from "./poses";
import { BAR_Y, BENCH_TOP, applyPose, buildRig, mid, world } from "./rig";
import { HIGHLIGHT, athleteReady, createStage, getAthlete, mannequin, paintMuscles, skinnedAthlete, webglAvailable } from "./stage";

const views = { side: [3.1, 0.3, 0.8], front: [0, 0.3, 3.4], back: [0, 0.3, -3.4], angle: [2.4, 0.7, 2.4] } as const;
type View = keyof typeof views;
type Mode = "figure" | "mannequin";

export default function Technique({ anim }: { anim: string }) {
  const app = useApp();
  const [id, setId] = useState<AnimId>(anim in anims ? (anim as AnimId) : "squat");
  const [playing, setPlaying] = useState(!reducedMotion());
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<View>("angle");
  const [mode, setMode] = useState<Mode>("figure");
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState(() => !webglAvailable());
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef({ playing, speed, id, mode, t: 0, setView: (_v: View) => {}, update: () => {} });
  Object.assign(ctl.current, { playing, speed, id, mode });

  useEffect(() => {
    if (failed || !host.current) return;
    const el = host.current;
    let stage: ReturnType<typeof createStage>;
    try {
      stage = createStage(el);
    } catch {
      setFailed(true);
      return;
    }
    const { scene, camera, controls } = stage;
    const prop = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.4, metalness: 0.6 });
    const rig = buildRig();
    const doll = mannequin(rig, document.documentElement.dataset.theme === "light");
    let figure: ReturnType<typeof skinnedAthlete> | undefined;
    const holder = new THREE.Group();
    holder.add(rig.root);
    scene.add(holder);

    // Инвентарь: гриф и перекладина диаметром 28–36 мм, гантель с коротким грифом (диски снаружи кисти).
    const cyl = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 16).rotateZ(Math.PI / 2);
    const barbell = new THREE.Group();
    barbell.add(new THREE.Mesh(cyl(0.014, 1.8), prop));
    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(cyl(0.2, 0.05), prop);
      plate.position.x = s * 0.72;
      barbell.add(plate);
    }
    const dumbbells = rig.grip.map((g) => {
      const d = new THREE.Group();
      d.add(new THREE.Mesh(cyl(0.015, 0.22), prop));
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(cyl(0.06, 0.05), prop);
        p.position.x = s * 0.09;
        d.add(p);
      }
      g.add(d);
      return d;
    });
    const bar = new THREE.Mesh(cyl(0.018, 1.4), prop);
    bar.position.y = BAR_Y;
    const posts = [-1, 1].map((s) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.05, BAR_Y + 0.05, 0.05), prop);
      p.position.set(s * 0.72, (BAR_Y + 0.05) / 2, 0);
      return p;
    });
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 1.2), prop);
    bench.position.set(0, BENCH_TOP - 0.03, -0.15);
    const benchLegs = new THREE.Mesh(new THREE.BoxGeometry(0.08, BENCH_TOP - 0.06, 0.9), prop);
    benchLegs.position.set(0, (BENCH_TOP - 0.06) / 2, -0.15);
    scene.add(barbell, bar, ...posts, bench, benchLegs);

    // 09.1 O-13: на турнике фигура занимает высоту от стоп в висе (~0,1 м) до кистей (~2,4 м) — центр ниже и камера дальше,
    // чтобы стопы не обрезались ни в одной фазе.
    const centerY = () => ({ bar: 1.25, plank: 0.35, bench: 0.75, feet: 0.95 })[anims[ctl.current.id].anchor];
    const zoom = () => (anims[ctl.current.id].anchor === "bar" ? 1.3 : 1);
    const setCam = (v: View) => {
      const [x, y, z] = views[v];
      const cy = centerY(), k = zoom();
      camera.position.set(x * k, y + cy, z * k);
      controls.target.set(0, cy, 0);
      controls.update();
      stage.invalidate();
    };
    ctl.current.setView = setCam;
    setCam("angle");

    const update = () => {
      const s = ctl.current, a = anims[s.id];
      doll.visible = s.mode === "mannequin" || !figure;
      if (figure) {
        figure.show(s.mode === "figure");
        paintMuscles(getAthlete(), a.muscles, a.secondary);
      }
      stage.invalidate();
    };
    ctl.current.update = update;

    // Фигура строится после первого кадра, чтобы экран не замирал; на это время виден манекен и подпись.
    let timer = 0;
    const attach = () => {
      try {
        figure = skinnedAthlete(rig, getAthlete());
        holder.add(figure.mesh);
      } catch {
        figure = undefined;
        setMode("mannequin");
      }
      setPreparing(false);
      update();
    };
    if (athleteReady()) attach();
    else {
      setPreparing(true);
      timer = window.setTimeout(attach, 60);
    }

    stage.onFrame((dt) => {
      const s = ctl.current;
      if (s.playing) s.t += dt * s.speed;
      const a = anims[s.id];
      applyPose(rig, lerpPose(a.a, a.b, phase(s.t, a.period)), a.anchor, a.grip);
      const g0 = world(rig.grip[0]), g1 = world(rig.grip[1]);
      barbell.visible = a.prop === "barbell";
      if (barbell.visible) barbell.position.copy(mid(g0, g1));
      dumbbells.forEach((d) => (d.visible = a.prop === "dumbbells"));
      bar.visible = a.prop === "bar";
      // Ближняя стойка перекрывает корпус, когда камера смотрит почти сбоку, — её не рисуем (перекладина и дальняя стойка видны).
      const c = camera.position, sideOn = Math.abs(c.x) > Math.abs(c.z) * 1.2;
      posts.forEach((p, i) => (p.visible = a.prop === "bar" && !(sideOn && Math.sign(c.x) === (i === 0 ? -1 : 1))));
      bench.visible = benchLegs.visible = a.anchor === "bench";
      return s.playing;
    });
    update();
    return () => {
      window.clearTimeout(timer);
      figure?.dispose();
      doll.dispose();
      stage.dispose();
    };
  }, [failed]);

  useEffect(() => ctl.current.update(), [id, mode, playing]);

  const a = anims[id];
  const pick = (x: AnimId) => {
    ctl.current.t = 0;
    ctl.current.id = x;
    setId(x);
    ctl.current.setView(view);
  };
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Техника в 3D</h1>
        <span />
      </header>
      <div className="chips" role="radiogroup" aria-label="Упражнение">
        {Object.values(anims).map((x) => (
          <Choice key={x.id} compact selected={id === x.id} onToggle={() => pick(x.id)} title={x.title} />
        ))}
      </div>
      {failed ? (
        <section className="card">
          <p>
            <b>3D недоступно на этом устройстве</b> (нет WebGL). Ниже — те же ключевые моменты техники, а мышцы можно посмотреть на 2D-карте.
          </p>
          <Button variant="secondary" icon="target" onClick={() => app.go({ k: "anatomy" })}>
            Карта мышц
          </Button>
        </section>
      ) : (
        <>
          <div ref={host} className="stage3d" data-testid="stage3d" aria-label={`Анимация: ${a.title}. Перетаскивайте, чтобы повернуть камеру.`} role="img">
            {preparing && <p className="stage3d__note">Готовим фигуру…</p>}
          </div>
          {mode === "figure" && (
            <p className="legend3d small">
              <span className="legend3d__dot" style={{ background: HIGHLIGHT.primary }} /> основная нагрузка: {a.muscles.map((m) => muscleNames[m]).join(", ")}
              <br />
              <span className="legend3d__dot" style={{ background: HIGHLIGHT.secondary }} /> помогают: {a.secondary.map((m) => muscleNames[m]).join(", ")}
            </p>
          )}
          <div className="controls3d">
            <div className="controls3d__row">
              <Button variant="secondary" icon={playing ? "minus" : "play"} onClick={() => setPlaying(!playing)}>
                {playing ? "Пауза" : "Продолжить"}
              </Button>
              <Button variant="ghost" icon="undo" onClick={() => ctl.current.setView(view)}>
                Сбросить ракурс
              </Button>
            </div>
            <div className="chips" role="radiogroup" aria-label="Скорость">
              {[0.5, 1, 1.5].map((s) => (
                <Choice key={s} compact selected={speed === s} onToggle={() => setSpeed(s)} title={`${String(s).replace(".", ",")}×`} />
              ))}
            </div>
            <div className="chips" role="radiogroup" aria-label="Камера">
              {(
                [
                  ["side", "Сбоку"],
                  ["front", "Спереди"],
                  ["back", "Сзади"],
                  ["angle", "Под углом"],
                ] as const
              ).map(([v, t]) => (
                <Choice key={v} compact selected={view === v} onToggle={() => (setView(v), ctl.current.setView(v))} title={t} />
              ))}
            </div>
            <div className="chips" role="radiogroup" aria-label="Модель">
              <Choice compact selected={mode === "figure"} onToggle={() => setMode("figure")} title="Фигура" />
              <Choice compact selected={mode === "mannequin"} onToggle={() => setMode("mannequin")} title="Манекен" />
            </div>
          </div>
          <p className="muted small">Стилизованная фигура показывает траекторию и углы суставов. Это наглядная схема, а не профессиональная проверка техники.</p>
        </>
      )}
      <ol className="guide">
        {a.cues.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
    </div>
  );
}
