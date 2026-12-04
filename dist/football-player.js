import * as THREE from './vendor/three.module.min.js';
import model from './models/player-mesh.js';

function decode(encoded, Type) {
  return new Type(Uint8Array.from(atob(encoded), character => character.charCodeAt(0)).buffer);
}

function fabricTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  context.fillStyle = '#152747';
  context.fillRect(0, 0, 512, 512);
  context.fillStyle = '#792139';
  for (const x of [117, 226, 335]) context.fillRect(x, 0, 60, 512);
  context.strokeStyle = '#ffffff0f';
  context.lineWidth = 1;
  for (let i = 0; i < 512; i += 4) {
    context.beginPath();
    context.moveTo(i, 0);
    context.lineTo(i, 512);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function jerseyNameplate() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ebe7bc';
  context.textAlign = 'center';
  context.font = 'bold 29px sans-serif';
  context.fillText('LAMINE YAMAL', 128, 43, 228);
  context.font = 'bold 128px sans-serif';
  context.fillText('19', 128, 153);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createFootballer(player) {
  const color = (value, roughness = 0.72) => new THREE.MeshStandardMaterial({color:value, roughness});
  const skin = color('#a8613d', 0.78);
  const shirt = new THREE.MeshStandardMaterial({map:fabricTexture(), roughness:0.95});
  const shorts = color('#14243c', 0.94);
  const socks = color('#1c2f58', 0.89);
  const boot = color('#e6eae0', 0.56);
  const outsole = color('#16251f', 0.74);
  const hair = color('#231812', 0.87);
  const curls = color('#302218', 0.91);
  const eyes = color('#433024', 0.47);

  const geometry = new THREE.BufferGeometry();
  const posAttr = Float32Array.from(decode(model.positions, Int16Array), n => n / 8192);
  const skinIds = decode(model.skinIds, Uint8Array);
  const skinWeights = Float32Array.from(decode(model.weights, Uint8Array), n => n / 255);
  // Rebind mis-weighted fingertip vertices (bound to hips/chest in base mesh) to their hand bone
  for (let i = 0; i < posAttr.length / 3; i++) {
    const x = posAttr[i * 3];
    const y = posAttr[i * 3 + 1];
    if (Math.abs(x) > 0.55 && y > 1.2 && y < 1.8) {
      const base = i * 4;
      let hasTorso = false;
      for (let k = 0; k < 4; k++) {
        if (skinWeights[base + k] > 0 && (skinIds[base + k] < 4 || skinIds[base + k] > 9)) {
          hasTorso = true;
          break;
        }
      }
      if (hasTorso) {
        skinIds[base] = x > 0 ? 6 : 9;
        skinIds[base + 1] = skinIds[base + 2] = skinIds[base + 3] = 0;
        skinWeights[base] = 1;
        skinWeights[base + 1] = skinWeights[base + 2] = skinWeights[base + 3] = 0;
      }
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(posAttr, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(skinIds, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
  geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(decode(model.uvs, Uint16Array), n => n / 65535), 2));
  geometry.setIndex(new THREE.BufferAttribute(decode(model.indices, Uint16Array), 1));
  let start = 0;
  for (const [index, count] of model.counts.entries()) {
    geometry.addGroup(start, count, index);
    start += count;
  }
  geometry.computeVertexNormals();
  const body = new THREE.SkinnedMesh(geometry, [skin, shirt, shorts, socks]);
  body.castShadow = true;
  body.frustumCulled = false;
  const bones = model.bones.map(position => {
    const bone = new THREE.Bone();
    bone.position.fromArray(position);
    return bone;
  });
  for (const [index, parent] of model.parents.entries()) {
    if (parent < 0) body.add(bones[index]);
    else {
      bones[index].position.sub(new THREE.Vector3(...model.bones[parent]));
      bones[parent].add(bones[index]);
    }
  }
  player.add(body);
  body.bind(new THREE.Skeleton(bones));

  const ballShape = new THREE.SphereGeometry(1, 16, 12);
  function shape(parent, material, x, y, z, sx, sy, sz) {
    const mesh = new THREE.Mesh(ballShape, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const head = bones[3];
  shape(head, hair, 0, 0.136, 0.048, 0.117, 0.103, 0.115);
  for (let i = 0; i < 48; i++) {
    const azimuth = i * 2.39996;
    const elevation = 0.12 + i / 48 * 1.43;
    const radius = Math.cos(elevation);
    const size = 0.023 + (i % 4) * 0.002;
    shape(head, i % 5 ? hair : curls, Math.cos(azimuth) * radius * 0.119,
      0.124 + Math.sin(elevation) * 0.091, 0.045 + Math.sin(azimuth) * radius * 0.115,
      size, size * 1.07, size);
  }
  for (const side of [-1, 1]) {
    shape(head, eyes, side * 0.047, 0.049, 0.18, 0.013, 0.007, 0.004);
    const brow = shape(head, hair, side * 0.046, 0.073, 0.18, 0.024, 0.005, 0.006);
    brow.rotation.z = side * -0.08;
  }

  const hips = bones[0];
  const chest = bones[1];
  const shirtBack = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.45),
    new THREE.MeshBasicMaterial({map:jerseyNameplate(), transparent:true, depthWrite:false}));
  shirtBack.position.set(0, 0.27, -0.177);
  shirtBack.rotation.y = Math.PI;
  chest.add(shirtBack);

  const limbs = [[1, 4, 5, 6, 10, 11, 12], [-1, 7, 8, 9, 13, 14, 15]].map(([side,a,e,w,h,k,f]) => {
    const foot = bones[f];
    shape(foot, boot, 0, -0.047, 0.101, 0.076, 0.061, 0.171);
    shape(foot, outsole, 0, -0.083, 0.109, 0.079, 0.014, 0.177);
    for (const z of [0.018, 0.085, 0.209]) {
      for (const edge of [-1, 1]) shape(foot, outsole, edge * 0.042, -0.095, z, 0.015, 0.015, 0.018);
    }
    const upper = bones[k].position;
    const lower = foot.position;
    return {
      side, arm:bones[a], forearm:bones[e], hand:bones[w], thigh:bones[h], shin:bones[k], foot,
      upperLength:Math.hypot(upper.y, upper.z), lowerLength:Math.hypot(lower.y, lower.z),
      upperRest:Math.atan2(upper.z, -upper.y), lowerRest:Math.atan2(lower.z, -lower.y),
      hipHeight:model.bones[h][1], ankleHeight:model.bones[f][1],
    };
  });

  return {hips, chest, head, limbs, restHipHeight: model.bones[0][1]};
}
