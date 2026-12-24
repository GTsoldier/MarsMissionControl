// A sun shadow map of its own for the rover: points 2 mm wide, against the 2 cm of the one that covers the ground around.
// Without it the mast, the cables and the arm leave no mark on the deck, and the rover looks lit like a drawing.
import * as THREE from 'three/webgpu';
import { Fn, abs, float, max, mix, normalWorld, positionWorld, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { softShadow } from './softShadow.js';

const HALF = 2.35, SIZE = 2048, REACH = 45; // metres around the middle of the rover, points, and metres toward the sun
const MIDDLE = 1.05;

class RoverShadowNode extends THREE.ShadowNode {
  /** position: where to look the shadow up, in the world. */
  at(position) { const n = new RoverShadowNode(this.light); Object.assign(n, { owner: this.owner ?? this, position }); return n; }

  // One map for everybody: made by the first material that asks for it.
  setup(builder) {
    const { owner, light: { shadow }, position } = this;
    if (!builder.renderer.shadowMap.enabled) return float(1);
    if (!owner.shadowMap) {
      const { shadowMap, depthTexture } = this.setupRenderTarget(shadow, builder);
      depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
      shadow.camera.coordinateSystem = builder.camera.coordinateSystem;
      shadow.camera.updateProjectionMatrix();
      owner.shadowMap = shadow.map = shadowMap;
      shadow.needsUpdate = true;
    }
    this.shadowMap = owner.shadowMap;
    const c = owner.matrix.mul(vec4(position, 1)).xyz.toVar();
    const inside = max(abs(c.x.sub(0.5)), abs(c.y.sub(0.5))).lessThan(0.498).and(c.z.lessThan(1));
    const lit = softShadow({ depthTexture: owner.shadowMap.depthTexture, shadowCoord: vec3(c.x, c.y.oneMinus(), c.z.sub(0.00006)), shadow });
    return inside.select(lit, float(1));
  }

}

export function createRoverShadow() {
  const light = new THREE.DirectionalLight(0xffffff, 1), { shadow } = light, camera = shadow.camera;
  Object.assign(camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: 0.5, far: REACH + 6 });
  camera.updateProjectionMatrix();
  shadow.mapSize.set(SIZE, SIZE);
  shadow.autoUpdate = false;
  light.name = 'rover shadow';
  const node = new RoverShadowNode(light), centre = uniform(new THREE.Vector3(0, -1e6, 0));
  node.matrix = uniform(shadow.matrix);

  const middle = new THREE.Vector3();
  return {
    /** The shadow on the rover itself (receivedShadowNode), given its normal in the world: the wide map says nothing it does not say better. */
    onRover: (normal) => node.at(positionWorld.add(normal.mul(0.004))),
    /**
     * On what is around it, in place of the wide map (given to receivedShadowNode): sharp where the rover stands, softer
     * farther along, as the shadow of a sun that is not a point. push: metres off the surface, for what casts shadows too.
     */
    around: (push = 0) => {
      const near = node.at(positionWorld.add(normalWorld.mul(push)));
      return Fn(([wide]) => {
        const c = node.matrix.mul(vec4(positionWorld, 1)).xy.sub(0.5);
        const inside = smoothstep(0.5, 0.46, max(abs(c.x), abs(c.y)));
        const away = positionWorld.sub(centre).xz.length();
        return mix(wide, near, inside.mul(smoothstep(7, 2.2, away)));
      });
    },
    /** Before each picture. fresh: rover or sun have moved. */
    follow(rover, sunDir, fresh) {
      middle.copy(rover.position);
      middle.y += MIDDLE;
      if (!fresh && centre.value.equals(middle)) return;
      centre.value.copy(middle);
      light.target.position.copy(middle);
      light.position.copy(middle).addScaledVector(sunDir, REACH);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      shadow.updateMatrices(light);
      shadow.needsUpdate = true;
    },
  };
}
