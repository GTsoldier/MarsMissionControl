// The NASA model comes as about 260 separate objects, and each one costs the processor a draw call per pass (picture,
// shadows, photos). Everything that never moves becomes one mesh per set of textures, and a single one, with colour
// and finish stored in the vertices, for all the parts without textures. The picture does not change.
import * as THREE from 'three/webgpu';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];

/** Parts with the same key can be drawn together. */
function keyOf(m) {
  const maps = MAPS.map((k) => m[k]?.uuid ?? '-');
  const plain = !m.transparent && maps.every((k) => k === '-') && m.emissive.getHex() === 0;
  if (plain) return `plain:${m.side}`;
  return [...maps, m.color.getHexString(), m.emissive.getHexString(), m.roughness, m.metalness, m.side, m.transparent, m.opacity,
    m.normalScale.x, m.normalScale.y].join('|');
}

/**
 * model: the loaded scene, in its final pose. plainMaterial(side): the one for parts without
 * textures, whose colour ('tint') and roughness and metalness ('finish') are in the vertices.
 * carrier(mesh): the moving joint it belongs to, a group whose origin is its pivot, or null: joints keep meshes of their own.
 * Skinned meshes are left alone. Returns how many objects were merged and into how many.
 */
export function mergeParts(model, plainMaterial, carrier = () => null) {
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert();
  const groups = new Map(), parts = [];
  model.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && !Array.isArray(o.material)) parts.push(o); });
  for (const o of parts) {
    const joint = carrier(o), key = `${keyOf(o.material)}@${joint?.uuid ?? ''}`;
    if (!groups.has(key)) groups.set(key, { joint, list: [] });
    groups.get(key).list.push(o);
  }

  const v = new THREE.Vector3(), m = new THREE.Matrix4(), normals = new THREE.Matrix3();
  for (const [key, { joint, list }] of groups) {
    const home = joint ? joint.matrixWorld.clone().invert() : toModel; // joints are at rest: only moved, not turned
    const plain = key.startsWith('plain');
    const total = list.reduce((n, o) => n + o.geometry.attributes.position.count, 0);
    const corners = list.reduce((n, o) => n + (o.geometry.index?.count ?? o.geometry.attributes.position.count), 0);
    const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), index = new Uint32Array(corners);
    const uv = new Float32Array(total * 2), tint = plain && new Float32Array(total * 3), finish = plain && new Float32Array(total * 2);
    let at = 0, corner = 0;
    for (const o of list) {
      const { attributes: a, index: ix } = o.geometry, n = a.position.count;
      m.multiplyMatrices(home, o.matrixWorld);
      normals.getNormalMatrix(m);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(a.position, i).applyMatrix4(m).toArray(position, (at + i) * 3);
        v.fromBufferAttribute(a.normal, i).applyMatrix3(normals).normalize().toArray(normal, (at + i) * 3);
        if (a.uv) { uv[(at + i) * 2] = a.uv.getX(i); uv[(at + i) * 2 + 1] = a.uv.getY(i); }
        if (plain) {
          o.material.color.toArray(tint, (at + i) * 3);
          finish[(at + i) * 2] = o.material.roughness;
          finish[(at + i) * 2 + 1] = o.material.metalness;
        }
      }
      const count = ix?.count ?? n, mirrored = m.determinant() < 0;
      for (let i = 0; i < count; i++) {
        const k = mirrored ? i - (i % 3) + 2 - (i % 3) : i; // a mirrored part would turn inside out
        index[corner + i] = at + (ix ? ix.getX(k) : k);
      }
      at += n; corner += count;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    if (plain) {
      geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
      geometry.setAttribute('finish', new THREE.BufferAttribute(finish, 2));
    } else geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(geometry, plain ? plainMaterial(list[0].material.side) : list[0].material);
    mesh.name = plain ? 'rover-plain' : `rover-${list[0].material.name}`;
    (joint ?? model).add(mesh);
  }
  for (const o of parts) { o.geometry.dispose(); o.removeFromParent(); }
  return { from: parts.length, to: groups.size };
}
