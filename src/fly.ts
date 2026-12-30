import * as THREE from "three";
import { solveLinear } from "./vendor/algebra";
import { Rig, type Angles } from "./vendor/rig";

export type Fault = "none" | "shoulder" | "elbow";
export interface ArmAngles { abduction: number; horizontal: number; rotation: number; flexion: number }

export const ROLL = 17;
export const SLUMP = 3;
export const DROP = 0.12;
const UPPER_ARM_END = new THREE.Vector3(-0.172, 1.235, 0.092);
const BREASTBONE_END = new THREE.Vector3(-0.012, 1.22, 0.16);
export const CHEST_LONG = 0.27;
export const CHEST_SHORT = 0.184;
const HANDS_APART = 0.075;
const PALM = new THREE.Vector3(-0.272, 0.735, 0.158);

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const fingers = (side: string): Angles => {
  const out: Angles = {};
  for (const f of ["index", "middle", "ring", "little"]) {
    out[`${f}_01_${side}`] = { flexion: 62 };
    out[`${f}_02_${side}`] = { flexion: 82 };
    out[`${f}_03_${side}`] = { flexion: 45 };
  }
  out[`thumb_01_${side}`] = { flexion: 18, abduction: 38, rotation: 24 };
  out[`thumb_02_${side}`] = { flexion: 28 };
  out[`thumb_03_${side}`] = { flexion: 34 };
  return out;
};

export interface LegAngles { thigh: number; shin: number; foot: number }
export const SEATED: LegAngles = { thigh: 86, shin: 84, foot: 0 };

export const angles = (arm: ArmAngles, roll: number, legs = SEATED): Angles => {
  const out: Angles = { spine_03: { flexion: SLUMP * roll }, spine_04: { flexion: SLUMP * roll }, spine_05: { flexion: SLUMP * roll }, neck_01: { flexion: 4 - 9 * roll }, head: { flexion: 4 - 9 * roll } };
  for (const s of ["r", "l"]) {
    Object.assign(out, fingers(s));
    out[`upper_arm_${s}`] = { ...arm };
    out[`forearm_${s}`] = { flexion: arm.flexion };
    delete out[`upper_arm_${s}`].flexion;
    out[`radius_${s}`] = { supination: -14 };
    out[`scapula_${s}`] = { protraction: mix(-9, ROLL, roll) };
    out[`shoulder_${s}`] = { elevation: mix(-3, -4, roll) };
    out[`thigh_${s}`] = { flexion: legs.thigh, abduction: 13 };
    out[`shin_${s}`] = { flexion: legs.shin };
    out[`foot_${s}`] = { dorsiflexion: legs.foot };
  }
  return out;
};

const settle = <T extends object>(from: T, free: (keyof T)[], miss: (a: T) => number[]): T => {
  const a = { ...from } as T & Record<keyof T, number>;
  for (let k = 0; k < 14; k++) {
    const e = miss(a);
    if (Math.hypot(...e) < 4e-4) break;
    const J = free.map((n) => miss({ ...a, [n]: a[n] + 0.5 }).map((v, i) => (v - e[i]) / 0.5));
    const A = J.map((x, i) => J.map((y, j) => x.reduce((s, v, q) => s + v * y[q], 0) + (i === j ? 1e-8 : 0)));
    const d = solveLinear(A, J.map((x) => -x.reduce((s, v, q) => s + v * e[q], 0)));
    free.forEach((n, i) => ((a as Record<keyof T, number>)[n] += THREE.MathUtils.clamp(d[i], -14, 14)));
  }
  return a;
};

export class Fly {
  readonly #palm: number;
  readonly #elbow: number;
  readonly #offset: THREE.Vector3;
  readonly #table = new Map<Fault, ArmAngles[]>();
  static readonly STEPS = 12;
  constructor(readonly rig: Rig) {
    this.#palm = rig.index.get("hand_r")!;
    this.#elbow = rig.index.get("forearm_r")!;
    this.#offset = PALM.clone().sub(rig.joints[this.#palm].position);
    const right: ArmAngles[] = [];
    const steps = Array.from({ length: Fly.STEPS + 1 }, (_, i) => i / Fly.STEPS);
    let end = this.#fit({ abduction: 73, horizontal: 70, rotation: 0, flexion: 30 }, 0, ["horizontal"], (p) => [p.palm.x + HANDS_APART]);
    for (const t of steps) right.push({ ...end, horizontal: mix(-16, end.horizontal, t) });
    this.#table.set("none", right);
    const like = (roll: number, drop: number) => {
      let last: ArmAngles | undefined;
      return right.map((r) => {
        const goal = this.points(r, 0);
        const start = last ?? { ...r, abduction: r.abduction - drop * 25, rotation: r.rotation + drop * 25 };
        last = drop
          ? this.#fit(start, roll, ["horizontal", "abduction", "flexion", "rotation"], (p) => [...p.palm.clone().sub(goal.palm).toArray(), p.elbow.y - goal.elbow.y + DROP])
          : this.#fit(start, roll, ["horizontal", "abduction", "flexion"], (p) => p.palm.clone().sub(goal.palm).toArray());
        return last;
      });
    };
    this.#table.set("shoulder", like(1, 0));
    this.#table.set("elbow", like(0, 1));
  }
  points(arm: ArmAngles, roll: number) {
    const w = this.rig.world(this.rig.solve(angles(arm, roll)));
    return { palm: this.#offset.clone().applyQuaternion(w.rotation[this.#palm]).add(w.position[this.#palm]), elbow: w.position[this.#elbow], w };
  }
  chest(w: ReturnType<Rig["world"]>): number {
    const on = (joint: string, rest: THREE.Vector3) => {
      const j = this.rig.index.get(joint)!;
      return rest.clone().sub(this.rig.joints[j].position).applyQuaternion(w.rotation[j]).add(w.position[j]);
    };
    return on("upper_arm_r", UPPER_ARM_END).distanceTo(on("spine_05", BREASTBONE_END));
  }
  start(back: number): ArmAngles {
    const shoulder = this.rig.index.get("upper_arm_r")!;
    const from = this.at(0, "none");
    return this.#fit(from, 0, ["horizontal"], (p) => [p.palm.z - p.w.position[shoulder].z + back]);
  }
  reach(hands: THREE.Vector3, lift: number, roll: number, from: ArmAngles): ArmAngles {
    const goal = hands.clone().setY(hands.y - lift);
    return this.#fit(from, roll, ["horizontal", "abduction", "flexion"], (p) => p.palm.clone().sub(goal).toArray());
  }
  legs(lift: number, from: LegAngles): LegAngles {
    const arm = this.at(0, "none");
    const [ankle, toes] = ["foot_r", "toes_r"].map((n) => this.rig.index.get(n)!);
    const at = (l: LegAngles) => {
      const { position } = this.rig.world(this.rig.solve(angles(arm, 0, l)));
      return [position[ankle].y, position[ankle].z, position[toes].y];
    };
    const [y, z, toe] = at(SEATED);
    return settle(from, ["thigh", "shin", "foot"], (l) => at(l).map((v, i) => v - [y - lift, z, toe - lift][i]));
  }
  #fit(from: ArmAngles, roll: number, free: (keyof ArmAngles)[], miss: (p: ReturnType<Fly["points"]>) => number[]): ArmAngles {
    return settle(from, free, (a) => miss(this.points(a, roll)));
  }
  at(t: number, f: Fault): ArmAngles {
    const row = this.#table.get(f)!;
    const x = THREE.MathUtils.clamp(t, 0, 1) * Fly.STEPS, i = Math.min(Fly.STEPS - 1, Math.floor(x)), k = x - i;
    const blend = (n: keyof ArmAngles) => mix(row[i][n], row[i + 1][n], k);
    return { abduction: blend("abduction"), horizontal: blend("horizontal"), rotation: blend("rotation"), flexion: blend("flexion") };
  }
  blend(t: number, roll: number, drop: number): ArmAngles {
    const [r, s, e] = [this.at(t, "none"), this.at(t, "shoulder"), this.at(t, "elbow")];
    const of = (n: keyof ArmAngles) => r[n] + (s[n] - r[n]) * roll + (e[n] - r[n]) * drop;
    return { abduction: of("abduction"), horizontal: of("horizontal"), rotation: of("rotation"), flexion: of("flexion") };
  }
}
