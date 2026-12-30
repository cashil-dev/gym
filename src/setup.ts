import * as THREE from "three";
import { SEATED, mix, type ArmAngles, type LegAngles } from "./fly";
import { SEAT, v, type Stage } from "./stage";

export type Step = "seat" | "handles" | "shoulders";
interface Pose { arm: ArmAngles; legs: LegAngles; lift: number }
interface View { from: THREE.Vector3; aim: THREE.Vector3; width: number; height: number; lower: number }

const LOW = 0.17;
const BACK = 0.2;
const SAMPLES = 12;
const WORDS: Record<Step, [string, string]> = {
  seat: ["Seat too low", "✓ Good height"],
  handles: ["Handles too far back", "✓ In line"],
  shoulders: ["Shoulders rolled forward", "✓ Ready"],
};
const VIEWS: Record<Step, View> = {
  seat: { from: v(0, 0.1, 1).normalize(), aim: v(0, 1.0, 0.15), width: 1.72, height: 2.4, lower: 0.05 },
  handles: { from: v(-0.45, 1.25, 0.5).normalize(), aim: v(0, 1.2, 0.15), width: 1.75, height: 2.5, lower: 0.05 },
  shoulders: { from: v(-1, 0.25, 0.45).normalize(), aim: v(0, 0.98, 0.2), width: 1.2, height: 2.3, lower: 0.05 },
};

const smooth = (x: number) => { const k = THREE.MathUtils.clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const blend = <T extends object>(a: T, b: T, k: number) =>
  Object.fromEntries(Object.entries(a).map(([n, x]) => [n, mix(x as number, (b as Record<string, number>)[n], k)])) as T;

const upArrow = () => {
  const ink = new THREE.MeshBasicMaterial({ color: "#ffd23f", transparent: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.15, 20), ink);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.075, 28), ink);
  head.position.y = 0.11;
  const arrow = new THREE.Group();
  arrow.add(shaft, head);
  return { arrow, ink };
};

export class Setup {
  readonly #up = upArrow();
  step: Step = "seat";
  readonly #seat: Pose[] = [];
  readonly #handles: Pose[] = [];
  readonly #hands: THREE.Vector3;
  readonly #shoulder: THREE.Vector3;
  #time = 0;
  #view = { ...VIEWS.seat, from: VIEWS.seat.from.clone(), aim: VIEWS.seat.aim.clone() };
  constructor(readonly stage: Stage, readonly word: HTMLElement) {
    const { fly } = stage;
    const right = fly.start(0);
    const at = fly.points(right, 0);
    this.#hands = at.palm;
    this.#shoulder = at.w.position[stage.rig.index.get("upper_arm_r")!];
    let arm = right, legs = SEATED;
    for (let i = 0; i <= SAMPLES; i++) {
      const lift = (-LOW * i) / SAMPLES;
      arm = fly.reach(this.#hands, lift, 0, arm);
      legs = fly.legs(lift, legs);
      this.#seat.unshift({ arm, legs, lift });
      this.#handles.unshift({ arm: fly.start((BACK * i) / SAMPLES), legs: SEATED, lift: 0 });
    }
    stage.line.visible = true;
    stage.scene.add(this.#up.arrow);
  }
  go(step: Step) {
    this.step = step;
    this.#time = 0;
  }
  frame(fixed: number | null, dt: number) {
    this.#time += dt;
    const right = fixed ?? smooth((this.#time % 6.5 - 1.5) / 1.6) * (1 - smooth((this.#time % 6.5 - 5.9) / 0.6));
    this.#look(fixed === null ? 1 - Math.exp(-dt * 5) : 1);
    this.#pose(right);
    const said = WORDS[this.step][right > 0.93 ? 1 : 0];
    if (this.word.textContent !== said) {
      this.word.textContent = said;
      this.word.classList.toggle("right", right > 0.93);
    }
    this.stage.draw();
  }
  #pose(right: number) {
    const { stage, step } = this;
    const wrong = 1 - right;
    const seat = step === "seat";
    this.#up.arrow.visible = seat && wrong > 0.02;
    this.#up.ink.opacity = Math.min(1, wrong * 3);
    if (step === "shoulders") {
      const { w } = stage.pose(stage.fly.blend(0, wrong, 0), wrong);
      stage.line.visible = false;
      return stage.mark(wrong, w.position[stage.rig.index.get("upper_arm_r")!]);
    }
    const row = seat ? this.#seat : this.#handles;
    const x = right * SAMPLES, i = Math.min(SAMPLES - 1, Math.floor(x));
    const [a, b] = [row[i], row[i + 1]];
    const lift = mix(a.lift, b.lift, x - i);
    const { palm } = stage.pose(blend(a.arm, b.arm, x - i), 0, lift, blend(a.legs, b.legs, x - i));
    stage.line.visible = true;
    if (seat) stage.line.position.set(0, this.#hands.y, 0.3);
    else stage.line.position.set(0, this.#hands.y, this.#shoulder.z);
    this.#up.arrow.position.set(0.38, SEAT + lift, 0.2);
    stage.mark(seat ? 0 : wrong, palm);
  }
  #look(k: number) {
    const to = VIEWS[this.step], now = this.#view;
    now.from.lerp(to.from, k).normalize();
    now.aim.lerp(to.aim, k);
    for (const n of ["width", "height", "lower"] as const) now[n] = mix(now[n], to[n], k);
    Object.assign(this.stage.shot, now);
    this.stage.fit();
  }
}
