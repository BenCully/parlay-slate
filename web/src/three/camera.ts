import * as THREE from 'three';

/**
 * Fixed three-quarter showcase camera. One frame for the whole family.
 *
 * The camera sits farther along the same +x/+y/+z ray and looks at (0, 0.45, 0).
 * Pulling back keeps the resting ball and a short toss inside the card.
 * Measured direction stays about (-0.531, -0.256, -0.808). Subject rests on y = 0.
 * matrixWorld column 0 (screen-right), the normalized up × backward from lookAt,
 * is about (0.836, 0, -0.549): mostly world +x, with a -z component.
 * A ray toward screen-right lands at a larger world x.
 * Do not rebuild that axis with a second yaw sin/cos.
 */
export const SHOWCASE_CAMERA = {
  fov: 28,
  near: 0.08,
  far: 30,
  position: [2.15, 1.4875, 3.275] as const,
  target: [0, 0.45, 0] as const,
};

export function placeShowcaseCamera(camera: THREE.PerspectiveCamera) {
  const { fov, near, far, position, target } = SHOWCASE_CAMERA;
  camera.fov = fov;
  camera.near = near;
  camera.far = far;
  camera.position.set(position[0], position[1], position[2]);
  camera.up.set(0, 1, 0);
  camera.lookAt(target[0], target[1], target[2]);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

/** Screen-right from the camera world matrix. Column 0, not a hand-built yaw. */
export function screenRight(camera: THREE.Camera, out: THREE.Vector3) {
  return out.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
}
