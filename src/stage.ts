import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { Meta } from "./vendor/meta";
import type { Rig } from "./vendor/rig";
import { CHEST_LONG, CHEST_SHORT, SEATED, angles, mix, type ArmAngles, type Fly, type LegAngles } from "./fly";

type RGB = [number, number, number];
type Kind = "setup" | "machine" | "above";
export interface Look { ground: string; muscle: RGB; bone: RGB; tendon: RGB; relaxed: RGB; tight: RGB; metal: string; pad: string }
export interface Shot { kind: Kind; narrow?: { width: number; height: number; aim: THREE.Vector3 }; fov: number; width: number; height: number; aim: THREE.Vector3; from: THREE.Vector3; lower: number }

export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Palette {
  readonly texture: THREE.DataTexture;
  readonly #data: Uint8Array;
  constructor(readonly p: Meta["palette"], readonly floor: number) {
    this.#data = new Uint8Array(p.width * p.height * 4);
    this.texture = new THREE.DataTexture(this.#data, p.width, p.height, THREE.RGBAFormat);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false;
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
  }
  paint(cell: number, [r, g, b]: RGB, alpha = 255) {
    const { rows, cellPixels, width } = this.p;
    for (let row = 0; row < rows; row++) {
      const f = this.floor + (1 - this.floor) * (row / (rows - 1));
      for (let x = 0; x < cellPixels; x++) this.#data.set([r * f, g * f, b * f, alpha].map(Math.round), (row * width + cell * cellPixels + x) * 4);
    }
    this.texture.needsUpdate = true;
  }
}

export const SEAT = 0.7;
const LEGS = /femur|patella|tibia|fibula|foot|toe|glute|tensor_f|vastus|rectus_femoris|sartorius|adductor_(longus|brevis|magnus|hall)|gracilis|pectineus|femoris|semi(tend|memb)|gastroc|soleus|poplit|tibialis|hallucis|digitorum_longus|fibularis|iliotib|calcaneal|patellar|plant|quadratus_plantae|digitorum_brevis|iliacus|psoas|hip_bone|sacrum|pelvic|deep_hip|piriformis/;
const CHEST = /^pectoralis_major/;
const SHOWN_BONES = /humerus|scapula|clavicle|sternum|ribs|costal|vertebrae|discs|radius|ulna|hand_bones/;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  readonly camera: THREE.PerspectiveCamera;
  readonly bones = new Map<string, THREE.Bone>();
  readonly palette: Palette;
  readonly chest: number[] = [];
  readonly levers: { side: number; beam: THREE.Mesh; lever: THREE.Mesh; grip: THREE.Mesh }[] = [];
  readonly marks: THREE.Mesh[] = [];
  readonly line = new THREE.Group();
  readonly #ink = new THREE.MeshBasicMaterial({ color: "#ffffff", depthTest: false, transparent: true });
  #seat?: THREE.Mesh;
  #post?: THREE.Mesh;
  readonly figure: THREE.Object3D;
  roll = 0;
  drop = 0;
  visible = false;
  #glow = -1;
  #ground = 0;
  constructor(readonly host: HTMLElement, gltf: GLTF, readonly meta: Meta, readonly rig: Rig, readonly fly: Fly, readonly look: Look, readonly shot: Shot) {
    const { renderer, scene } = this;
    const above = shot.kind === "above";
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = !above;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.append(renderer.domElement);
    scene.background = new THREE.Color(look.ground);
    this.camera = new THREE.PerspectiveCamera(shot.fov, 1, 0.1, 30);
    const key = new THREE.DirectionalLight("#fff4e6", above ? 2.2 : 3);
    key.position.set(above ? -0.8 : -1.6, above ? 5 : 2.9, above ? 1.6 : 2.1);
    key.target.position.set(0, 1.05, 0.15);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 4;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.012;
    Object.assign(key.shadow.camera, { left: -1.1, right: 1.1, top: 1.1, bottom: -1.1, near: 0.5, far: 6 });
    const rim = new THREE.DirectionalLight("#ffffff", 1.4);
    rim.position.set(1.8, 2.2, -1.2);
    scene.add(key, key.target, rim, new THREE.HemisphereLight("#ffffff", look.ground, 1.55));

    this.palette = new Palette(meta.palette, above ? 0.78 : 0.45);
    const layerOf = new Map(meta.structures.map((s) => [s.id, s.layer]));
    const colorOf = (id: string): RGB => (CHEST.test(id) ? look.relaxed : { bones: look.bone, connective: look.tendon }[layerOf.get(id)!] ?? look.muscle);
    const solid = (id: string) => !above || CHEST.test(id) || SHOWN_BONES.test(id);
    for (const s of meta.structures) {
      this.palette.paint(s.cell, colorOf(s.id), solid(s.id) ? 255 : 0);
      if (CHEST.test(s.id)) this.chest.push(s.cell);
    }
    for (const p of meta.patches) {
      this.palette.paint(p.cell, colorOf(p.covering), solid(p.covering) ? 255 : 0);
      if (CHEST.test(p.covering)) this.chest.push(p.cell);
    }
    const figure = clone(gltf.scene);
    const material = new THREE.MeshStandardMaterial({ map: this.palette.texture, roughness: 0.68, alphaTest: above ? 0.5 : 0 });
    const meshes: THREE.SkinnedMesh[] = [];
    figure.traverse((o) => {
      if (o instanceof THREE.Bone) this.bones.set(o.name, o);
      if (o instanceof THREE.SkinnedMesh) meshes.push(o);
    });
    const veil = above ? this.#veil() : null;
    for (const m of meshes) {
      m.material = material;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = !above;
      if (!veil) continue;
      for (const [i, mat] of veil.entries()) {
        const twin = new THREE.SkinnedMesh(m.geometry, mat);
        twin.bind(m.skeleton, m.bindMatrix);
        twin.frustumCulled = false;
        twin.renderOrder = 5 + i;
        twin.position.copy(m.position);
        twin.quaternion.copy(m.quaternion);
        twin.scale.copy(m.scale);
        m.parent!.add(twin);
      }
    }
    this.figure = figure;
    scene.add(figure, this.line);
    for (const side of above ? [1, -1] : [1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(above ? 0.06 : 0.075, 0.009, 12, 64), new THREE.MeshBasicMaterial({ color: "#ffd23f", depthTest: false, transparent: true }));
      ring.renderOrder = 20;
      ring.userData.side = side;
      scene.add(ring);
      this.marks.push(ring);
    }
    this.#ground = this.#floor() - 0.03;
    this.#machine();
    new IntersectionObserver((e) => (this.visible = e[0].isIntersecting)).observe(host);
    new ResizeObserver(() => this.fit()).observe(host);
    this.fit();
  }
  #veil() {
    const p = new Palette(this.meta.palette, 0.8);
    for (const s of this.meta.structures) p.paint(s.cell, s.id === "head" ? [245, 248, 255] : this.look.muscle, LEGS.test(s.id) ? 0 : 255);
    for (const s of this.meta.patches) p.paint(s.cell, this.look.muscle, LEGS.test(s.covering) ? 0 : 255);
    const depth = new THREE.MeshBasicMaterial({ map: p.texture, alphaTest: 0.5, colorWrite: false });
    depth.transparent = true;
    const film = new THREE.MeshStandardMaterial({ map: p.texture, transparent: true, opacity: 1, depthWrite: false, roughness: 0.9, alphaTest: 0.05 });
    film.onBeforeCompile = (x) => {
      x.fragmentShader = x.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a *= 0.18 + 0.85 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);\n#include <opaque_fragment>");
    };
    return [depth, film];
  }
  #floor() {
    const { w } = this.fly.points(this.fly.at(0, "none"), 0);
    return w.position[this.rig.index.get("toes_r")!].y - 0.022;
  }
  #machine() {
    const { kind } = this.shot;
    const metal = new THREE.MeshStandardMaterial({ color: this.look.metal, roughness: 0.42, metalness: 0.1 });
    const pad = new THREE.MeshStandardMaterial({ color: this.look.pad, roughness: 0.78 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, at = v(0, 0, 0)) => {
      const x = new THREE.Mesh(g, m);
      x.position.copy(at);
      x.castShadow = x.receiveShadow = kind !== "above";
      x.frustumCulled = false;
      this.scene.add(x);
      return x;
    };
    const box = (w: number, h: number, d: number, r: number, at: THREE.Vector3, m: THREE.Material) => add(new RoundedBoxGeometry(w, h, d, 5, r), m, at);
    box(0.27, 0.62, 0.075, 0.03, v(0, 1.17, -0.085), pad);
    if (kind !== "above") {
      this.#seat = box(0.4, 0.08, 0.44, 0.035, v(0, SEAT, 0.13), pad);
      this.#post = box(0.08, 1, 0.08, 0.012, v(0, 0.5, 0.1), metal);
      box(0.6, 0.05, 0.86, 0.02, v(0, this.#floor() - 0.027, 0.24), metal);
    }
    if (kind !== "above") {
      box(0.08, 1.45, 0.08, 0.012, v(0, 1.08, -0.15), metal);
      box(0.52, 0.07, 0.1, 0.025, v(0, 1.8, -0.14), metal);
    }
    const reach = kind === "above" ? 0.51 : 0.78;
    const thick = kind === "above" ? 0.005 : 0.009;
    for (let x = 0.015 - reach; x < reach; x += 0.03) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.018, thick, thick), this.#ink);
      dash.position.x = x;
      dash.renderOrder = 9;
      this.line.add(dash);
    }
    this.line.visible = kind === "above";
    if (kind === "above") this.line.position.set(0, 1.9, 0.11);
    for (const side of [-1, 1]) {
      const beam = add(new RoundedBoxGeometry(0.042, 0.042, 1, 4, 0.014), metal);
      const lever = add(new THREE.CylinderGeometry(0.015, 0.015, 1, 20), metal);
      const grip = add(new THREE.CapsuleGeometry(0.0175, 0.14, 8, 20), pad);
      beam.visible = lever.visible = kind !== "above";
      this.levers.push({ side, beam, lever, grip });
    }
  }
  fit() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    const { from, lower, fov, narrow } = this.shot;
    const { width, height, aim } = narrow && w < h ? narrow : this.shot;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    this.camera.position.copy(aim).addScaledVector(from, Math.max(width / (2 * half * (w / h)), height / (2 * half)));
    this.camera.setViewOffset(w, h, 0, -h * lower, w, h);
    this.camera.lookAt(aim);
    this.camera.updateProjectionMatrix();
  }
  set(t: number) {
    const arm = this.fly.blend(t, this.roll, this.drop);
    const { elbow, w } = this.pose(arm, this.roll);
    this.mark(Math.max(this.roll, this.drop), this.drop > this.roll ? elbow : w.position[this.rig.index.get("upper_arm_r")!]);
    const tight = THREE.MathUtils.clamp((CHEST_LONG - this.fly.chest(w)) / (CHEST_LONG - CHEST_SHORT), 0, 1);
    if (Math.abs(tight - this.#glow) > 0.004) {
      this.#glow = tight;
      const c = this.look.relaxed.map((x, i) => mix(x, this.look.tight[i], tight)) as RGB;
      for (const cell of this.chest) this.palette.paint(cell, c);
    }
  }
  pose(arm: ArmAngles, roll: number, lift = 0, legs: LegAngles = SEATED) {
    const q = this.rig.solve(angles(arm, roll, legs));
    for (const j of this.rig.joints) this.bones.get(j.name)?.quaternion.copy(q[j.index]);
    this.figure.position.y = lift;
    const seat = SEAT + lift;
    this.#seat?.position.setY(seat);
    this.#post?.position.setY((seat + this.#ground) / 2);
    this.#post?.scale.setY(seat - this.#ground);
    const points = this.fly.points(arm, roll);
    this.#hold(points.palm.clone().setY(points.palm.y + lift));
    return points;
  }
  mark(wrong: number, at: THREE.Vector3) {
    for (const ring of this.marks) {
      ring.visible = wrong > 0.02;
      ring.position.copy(at);
      ring.position.x *= ring.userData.side as number;
      ring.quaternion.copy(this.camera.quaternion);
      ring.scale.setScalar(0.5 + 0.5 * wrong);
      (ring.material as THREE.Material).opacity = wrong;
    }
  }
  #hold(palm: THREE.Vector3) {
    for (const { side, beam, lever, grip } of this.levers) {
      const at = v(palm.x * -side, palm.y, palm.z);
      grip.position.copy(at);
      const pivot = v(side * 0.23, 1.8, -0.1), top = v(at.x, 1.8, at.z);
      beam.position.copy(pivot).lerp(top, 0.5);
      beam.scale.z = pivot.distanceTo(top) + 0.04;
      beam.lookAt(top);
      lever.position.set(at.x, (at.y + 1.8) / 2, at.z);
      lever.scale.y = 1.8 - at.y;
    }
  }
  draw() {
    this.renderer.render(this.scene, this.camera);
  }
}

