import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { SportId } from './contract';
import { SOCCER_BALL_RADIUS, SPORT_IDS, createSport } from './sports';

function meshByName(root: THREE.Object3D, name: string) {
  const found = root.getObjectByName(name);
  expect(found, name).toBeTruthy();
  return found as THREE.Mesh;
}

function geometrySize(mesh: THREE.Mesh) {
  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  expect(box).toBeTruthy();
  return box!.getSize(new THREE.Vector3());
}

function counts(root: THREE.Object3D) {
  let triangles = 0;
  let meshes = 0;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    meshes += 1;
    const position = mesh.geometry.getAttribute('position');
    const indexed = mesh.geometry.index ? mesh.geometry.index.count / 3 : (position?.count ?? 0) / 3;
    const copies = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
    triangles += indexed * copies;
  });
  return { triangles, meshes };
}

describe('sport sculptures', () => {
  it('builds a grounded subject for every sport', () => {
    const ids: SportId[] = ['football', 'soccer', 'hockey', 'basketball', 'baseball', 'f1'];
    expect([...SPORT_IDS]).toEqual(ids);
    for (const id of ids) {
      const piece = createSport(id, 'desktop', 1);
      expect(piece.object.name).toBe(id);
      expect(piece.object.userData.sport).toBe(id);
      expect(piece.object.userData.seed).toBe(1);
      const ground = meshByName(piece.object, 'ground');
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(ground.getWorldQuaternion(new THREE.Quaternion()));
      expect(normal.y).toBeGreaterThan(0.9);
      const budget = counts(piece.object);
      expect(budget.meshes).toBeLessThanOrEqual(16);
      expect(budget.triangles).toBeGreaterThan(20);
      expect(budget.triangles).toBeLessThan(20000);
      piece.settle();
      expect(piece.tickIntro(10)).toBe(false);
      piece.dispose();
    }
  });

  it('keeps football, puck, tire, and panels distinct when frozen', () => {
    const football = createSport('football', 'desktop', 1);
    const body = geometrySize(meshByName(football.object, 'body'));
    expect(body.x).toBeGreaterThan(body.y * 1.2);
    expect(football.object.getObjectByName('laces')).toBeTruthy();
    football.dispose();

    const soccer = createSport('soccer', 'desktop', 1);
    const panels = meshByName(soccer.object, 'panels') as THREE.InstancedMesh;
    expect(panels.isInstancedMesh).toBe(true);
    expect(panels.count).toBe(12);
    soccer.dispose();

    const hockey = createSport('hockey', 'desktop', 1);
    const side = meshByName(hockey.object, 'puck-side');
    const top = meshByName(hockey.object, 'puck-top');
    const sideSize = geometrySize(side);
    expect(sideSize.y).toBeLessThan(sideSize.x * 0.5);
    const sideMat = side.material as THREE.MeshStandardMaterial;
    const topMat = top.material as THREE.MeshStandardMaterial;
    expect(sideMat.color.getHex()).not.toBe(topMat.color.getHex());
    expect(hockey.object.getObjectByName('highlight')).toBeTruthy();
    hockey.dispose();

    const basketball = createSport('basketball', 'desktop', 1);
    expect(basketball.object.getObjectByName('seams')).toBeTruthy();
    basketball.dispose();

    const baseball = createSport('baseball', 'desktop', 1);
    expect(baseball.object.getObjectByName('stitches')).toBeTruthy();
    expect(baseball.object.getObjectByName('seams')).toBeTruthy();
    baseball.dispose();

    const formula = createSport('f1', 'desktop', 1);
    const tire = meshByName(formula.object, 'tire').material as THREE.MeshStandardMaterial;
    const hub = meshByName(formula.object, 'hub').material as THREE.MeshStandardMaterial;
    expect(tire.roughness).toBeGreaterThan(hub.roughness);
    expect(tire.color.getHex()).not.toBe(hub.color.getHex());
    expect(formula.object.getObjectByName('curb')).toBeTruthy();
    formula.dispose();
  });

  it('plays one intro and then holds the rest pose', () => {
    const football = createSport('football', 'desktop', 1);
    const spin = football.object.getObjectByName('spin') as THREE.Group;
    expect(football.tickIntro(0)).toBe(true);
    expect(Math.abs(spin.rotation.z)).toBeGreaterThan(1);
    expect(football.tickIntro(5)).toBe(false);
    expect(spin.rotation.z).toBeCloseTo(0);
    football.dispose();

    const soccer = createSport('soccer', 'desktop', 1);
    const rig = soccer.object.getObjectByName('rig') as THREE.Group;
    const ballSpin = soccer.object.getObjectByName('spin') as THREE.Group;
    soccer.tickIntro(0);
    const x0 = rig.position.x;
    const z0 = ballSpin.rotation.z;
    soccer.tickIntro(0.35);
    const x1 = rig.position.x;
    const z1 = ballSpin.rotation.z;
    expect(x1).toBeGreaterThan(x0);
    expect(z1).toBeLessThan(z0);
    expect((z0 - z1) / (x1 - x0)).toBeCloseTo(1 / SOCCER_BALL_RADIUS, 5);
    expect(soccer.tickIntro(5)).toBe(false);
    expect(rig.position.x).toBeCloseTo(0);
    expect(ballSpin.rotation.z).toBeCloseTo(0);
    soccer.dispose();

    const hockey = createSport('hockey', 'desktop', 1);
    const slide = hockey.object.getObjectByName('rig') as THREE.Group;
    hockey.tickIntro(0);
    expect(slide.position.x).toBeLessThan(0);
    expect(hockey.tickIntro(5)).toBe(false);
    expect(slide.position.x).toBeCloseTo(0);
    hockey.dispose();

    const formula = createSport('f1', 'desktop', 1);
    const wheel = formula.object.getObjectByName('rig') as THREE.Group;
    formula.tickIntro(0);
    expect(Math.abs(wheel.rotation.x)).toBeGreaterThan(0.4);
    expect(formula.tickIntro(5)).toBe(false);
    expect(wheel.rotation.x).toBeCloseTo(0);
    formula.dispose();
  });

  it('does not randomize geometry when the seed changes', () => {
    const first = createSport('basketball', 'desktop', 1);
    const second = createSport('basketball', 'desktop', 9);
    const a = meshByName(first.object, 'body').geometry.getAttribute('position').getX(0);
    const b = meshByName(second.object, 'body').geometry.getAttribute('position').getX(0);
    expect(a).toBe(b);
    expect(second.object.userData.seed).toBe(9);
    first.dispose();
    second.dispose();
  });
});
