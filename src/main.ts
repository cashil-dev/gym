import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { Meta } from "./vendor/meta";
import { Rig } from "./vendor/rig";
import { Fly, mix, type Fault } from "./fly";
import { Setup, type Step } from "./setup";
import { Stage, v, type Look, type Shot } from "./stage";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;

const load = async () => {
  const [meta, gltf] = await Promise.all([
    fetch("rig.json").then((r) => r.json() as Promise<Meta>),
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync("muscle-rig.glb"),
  ]);
  return { meta, gltf };
};

const cycle = (s: number) => {
  const T = 5.2, x = (s % T) / T;
  const k = x < 0.36 ? x / 0.36 : x < 0.46 ? 1 : x < 0.92 ? 1 - (x - 0.46) / 0.46 : 0;
  return k * k * (3 - 2 * k);
};
const approach = (a: number, b: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt * 7));

const { meta, gltf } = await load().catch((e: unknown) => {
  document.querySelectorAll(".say.none").forEach((p) => (p.textContent = "The 3D figure didn't load. Reload the page to try again."));
  throw e;
});
const rig = new Rig(meta);
const fly = new Fly(rig);
const make = (host: string, look: Look, shot: Shot) => new Stage($(host), gltf, meta, rig, fly, look, shot);

const machine = make("#machine .view", { ground: "#1f4d8f", muscle: [232, 222, 206], bone: [250, 244, 228], tendon: [250, 244, 230], relaxed: [240, 150, 130], tight: [232, 32, 14], metal: "#f1eee6", pad: "#13264a" },
  { kind: "machine", fov: 24, width: 1.2, height: 2.42, aim: v(0, 0.98, 0.2), from: v(-1.5, 0.3, 1).normalize(), lower: 0.05 });
const setup = new Setup(make("#setup .view", { ...machine.look, ground: "#1f4d8f" }, { kind: "setup", fov: 24, width: 1.3, height: 2.1, aim: v(0, 1.1, 0.1), from: v(0, 0, 1), lower: 0.05 }), $("#setup .state"));

const orbit = new OrbitControls(machine.camera, machine.renderer.domElement);
orbit.target.copy(machine.shot.aim);
orbit.enableZoom = orbit.enablePan = false;
orbit.enableDamping = true;
orbit.minPolarAngle = 0.6;
orbit.maxPolarAngle = 1.7;
machine.renderer.domElement.style.touchAction = "pan-y";

const above = make("#above .view", { ground: "#101a30", muscle: [126, 160, 220], bone: [255, 246, 222], tendon: [126, 160, 220], relaxed: [250, 158, 136], tight: [255, 44, 22], metal: "#8fa6d6", pad: "#4468b4" },
  { kind: "above", narrow: { width: 1.08, height: 1.1, aim: v(0, 1.3, 0.27) }, fov: 14, width: 1.2, height: 1.05, aim: v(0, 1.3, 0.27), from: v(0, 1, 0.0001).normalize(), lower: 0.04 });

document.querySelectorAll<HTMLButtonElement>("button[data-step]").forEach((b) =>
  b.addEventListener("click", () => {
    const at = b.closest("section")!;
    at.dataset.step = b.dataset.step;
    setup.go(b.dataset.step as Step);
    at.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  }));

const faults: Record<string, Fault> = { machine: "none", above: "none" };
document.querySelectorAll<HTMLButtonElement>("button[data-fault]").forEach((b) =>
  b.addEventListener("click", () => {
    const at = b.closest("section")!;
    faults[at.id] = b.dataset.fault as Fault;
    at.dataset.fault = b.dataset.fault;
    at.querySelectorAll("button[data-fault]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  }));

const frame = (now: number, dt: number) => {
  const s = now / 1000, fixed = (window as unknown as { __t?: number }).__t;
  if (setup.stage.visible) setup.frame(fixed ?? (still ? 1 : null), dt);
  for (const [st, id] of [[machine, "machine"], [above, "above"]] as const) {
    if (!st.visible) continue;
    st.roll = approach(st.roll, faults[id] === "shoulder" ? 1 : 0, dt);
    st.drop = approach(st.drop, faults[id] === "elbow" ? 1 : 0, dt);
    const t = fixed ?? (still ? 0.8 : cycle(s));
    st.set(st === above ? mix(0.5, 1, t) : t);
    if (st === machine) {
      orbit.update();
    }
    st.draw();
  }
};
let last = performance.now();
const loop = (now: number) => {
  frame(now, Math.min(0.05, (now - last) / 1000));
  last = now;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
document.documentElement.dataset.ready = "yes";
