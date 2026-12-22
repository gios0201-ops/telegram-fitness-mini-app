// three.js поставляется без типов, а @types/three тянет лишние зависимости (rapier, meshoptimizer и др.).
// Здесь объявлено только подмножество, которое использует features/three/Technique.tsx; типы ослаблены до any.
declare module "three" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Bone = any;
  export const Bone: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Skeleton = any;
  export const Skeleton: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Object3D = any;
  export const Object3D: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Material = any;
  export const Material: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Vector3 = any;
  export const Vector3: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type WebGLRenderer = any;
  export const WebGLRenderer: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Mesh = any;
  export const Mesh: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type CapsuleGeometry = any;
  export const CapsuleGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type SphereGeometry = any;
  export const SphereGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type BoxGeometry = any;
  export const BoxGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type CylinderGeometry = any;
  export const CylinderGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type CircleGeometry = any;
  export const CircleGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type MeshStandardMaterial = any;
  export const MeshStandardMaterial: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Scene = any;
  export const Scene: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type PerspectiveCamera = any;
  export const PerspectiveCamera: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type HemisphereLight = any;
  export const HemisphereLight: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type DirectionalLight = any;
  export const DirectionalLight: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Group = any;
  export const Group: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Color = any;
  export const Color: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type SkeletonHelper = any;
  export const SkeletonHelper: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type BufferGeometry = any;
  export const BufferGeometry: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type BufferAttribute = any;
  export const BufferAttribute: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Uint16BufferAttribute = any;
  export const Uint16BufferAttribute: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type SkinnedMesh = any;
  export const SkinnedMesh: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Raycaster = any;
  export const Raycaster: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type Vector2 = any;
  export const Vector2: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export type MeshBasicMaterial = any;
  export const MeshBasicMaterial: any;
  export const MathUtils: { degToRad(d: number): number };
}
declare module "three/examples/jsm/controls/OrbitControls.js" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const OrbitControls: any;
}
