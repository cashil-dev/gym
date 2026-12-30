export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export interface Meta {
  joints: { name: string; parent: string | null; position: Vec3; dof: Record<string, Vec3>; limits?: Record<string, { limit: [number, number]; easy: [number, number] }>; ease?: { of: string; share: number }; keeps?: string; driven?: boolean }[];
  drivers?: { shoulder_rhythm?: { arm: string; from: number; share: number; limit: number; split: Record<string, number> }; with?: Record<string, Record<string, number>>; follow?: { joint: string; of: string; point: Vec3 }[] };
  chains?: Record<string, string[]>;
  palette: { cells: number; cellPixels: number; rows: number; width: number; height: number; shadeMin: number };
  layers: { id: string; index: number }[];
  structures: { id: string; cell: number; layer: string }[];
  patches: { cell: number; covering: string }[];
}
