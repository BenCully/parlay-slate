import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { placeStageCamera, pointerOnPlane } from './stage-scene';

describe('stage camera frame', () => {
  it('looks down -z with screen-right at world +x, and a rightward pointer lands on +x', () => {
    const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 80);
    placeStageCamera(camera);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    expect(forward.z).toBeLessThan(0);
    expect(forward.y).toBeLessThan(0);
    expect(right.x).toBeGreaterThan(0.8);
    const center = pointerOnPlane(camera, 0, 0);
    const towardRight = pointerOnPlane(camera, 0.8, 0);
    expect(center).not.toBeNull();
    expect(towardRight).not.toBeNull();
    expect((towardRight?.x ?? 0) > (center?.x ?? 0)).toBe(true);
  });
});
