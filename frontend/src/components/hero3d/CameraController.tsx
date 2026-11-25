"use client";
import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { PerspectiveCamera, Vector3 } from "three";
import { PARKED_X, PLATE_HEIGHT, PLATE_WIDTH, VEHICLE_SCALE, plateLayout } from "./sequence";

/** Project the near front tyre onto the same road pixel at every viewport size. */
export default function CameraController() {
  const { camera, size, invalidate } = useThree();
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const layout = plateLayout(size.width, size.height);
    const planeWidth = PLATE_WIDTH * layout.scale, planeHeight = PLATE_HEIGHT * layout.scale;
    const cropX = (size.width - planeWidth) * layout.crop;
    const cropY = (size.height - planeHeight) * 0.5;
    const desiredWidth = planeWidth * layout.carWidth;
    const anchorX = cropX + planeWidth * layout.anchor;
    const anchorY = cropY + planeHeight * layout.anchorY;
    const target = new Vector3(PARKED_X, 0.7 * VEHICLE_SCALE, 0);
    const direction = new Vector3(-0.67, 0.13, 0.74).normalize();
    let distance = 20;
    camera.clearViewOffset();
    // eslint-disable-next-line react-hooks/immutability -- React Three Fiber: Three.js objects are mutated imperatively by design
    camera.fov = 34;
    camera.updateProjectionMatrix();
    // Fit a fixed physical envelope, not a zoom animation. Scene stays still.
    for (let step = 0; step < 3; step++) {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target); camera.updateMatrixWorld(true);
      const points = [];
      for (const x of [-2.4, 2.4]) for (const y of [0, 1.5]) for (const z of [-1, 1]) {
        points.push(new Vector3(PARKED_X + x * VEHICLE_SCALE, y * VEHICLE_SCALE, z * VEHICLE_SCALE).project(camera).x);
      }
      const width = (Math.max(...points) - Math.min(...points)) * size.width / 2;
      distance *= width / desiredWidth;
    }
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target); camera.updateMatrixWorld(true);
    const foot = new Vector3(PARKED_X - 1.284 * VEHICLE_SCALE, 0, 0.738 * VEHICLE_SCALE).project(camera);
    const projectedX = (foot.x + 1) * size.width / 2;
    const projectedY = (1 - foot.y) * size.height / 2;
    camera.setViewOffset(size.width, size.height, projectedX - anchorX, projectedY - anchorY, size.width, size.height);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, invalidate]);
  return null;
}
