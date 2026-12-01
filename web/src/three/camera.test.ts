import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHOWCASE_CAMERA, placeShowcaseCamera, screenRight } from './camera';

describe('showcase camera frame', () => {
  it('looks from +x/+y/+z toward the subject, with screen-right increasing world x', () => {
    const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.08, 30);
    placeShowcaseCamera(camera);
    camera.aspect = 16 / 9;
    camera.updateProjectionMatrix();

    expect(camera.position.x).toBeGreaterThan(0);
    expect(camera.position.y).toBeGreaterThan(0);
    expect(camera.position.z).toBeGreaterThan(0);
    expect(camera.position.x).toBeCloseTo(SHOWCASE_CAMERA.position[0]);
    expect(camera.position.y).toBeCloseTo(SHOWCASE_CAMERA.position[1]);
    expect(camera.position.z).toBeCloseTo(SHOWCASE_CAMERA.position[2]);

    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    const towardTarget = new THREE.Vector3(
      SHOWCASE_CAMERA.target[0],
      SHOWCASE_CAMERA.target[1],
      SHOWCASE_CAMERA.target[2],
    ).sub(camera.position).normalize();
    expect(direction.dot(towardTarget)).toBeGreaterThan(0.999);
    expect(direction.x).toBeLessThan(-0.25);
    expect(direction.y).toBeLessThan(-0.1);
    expect(direction.z).toBeLessThan(-0.5);

    const right = screenRight(camera, new THREE.Vector3());
    expect(right.x).toBeGreaterThan(0.45);
    expect(right.z).toBeLessThan(-0.25);
    expect(Math.abs(right.y)).toBeLessThan(0.05);

    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -SHOWCASE_CAMERA.target[1]);
    const hit = (ndcX: number) => {
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, 0), camera);
      const point = new THREE.Vector3();
      expect(raycaster.ray.intersectPlane(plane, point)).not.toBeNull();
      return point;
    };
    const center = hit(0);
    const towardRight = hit(0.7);
    expect(towardRight.x).toBeGreaterThan(center.x + 0.05);
    const delta = towardRight.clone().sub(center).normalize();
    expect(delta.dot(right)).toBeGreaterThan(0.9);
  });
});
