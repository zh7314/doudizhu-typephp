// 3D 舞台：渲染器 / 相机 / 牌桌 / 灯光 / 环境粒子
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createTableTexture, createTableDecalTexture, createGlowTexture } from './textures.js';

export const TABLE_RADIUS = 7.4;

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b3a63);
  scene.fog = new THREE.FogExp2(0x1b3a63, 0.013);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  const lookAt = new THREE.Vector3(0, 1.35, 0.05);
  camera.position.set(0, 7.2, 10.2);
  camera.lookAt(lookAt);

  // 环境反射（让卡牌、金边有质感）
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;

  // ---------- 牌桌 ----------
  const tableGroup = new THREE.Group();
  scene.add(tableGroup);

  const tableTex = createTableTexture();
  tableTex.wrapS = tableTex.wrapT = THREE.ClampToEdgeWrapping;

  const topMat = new THREE.MeshStandardMaterial({
    map: tableTex,
    roughness: 0.92,
    metalness: 0.05,
    color: 0xffffff,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    color: 0x2a2318,
    roughness: 0.55,
    metalness: 0.25,
  });
  const table = new THREE.Mesh(
    new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS + 0.25, 0.55, 96, 1, false),
    [sideMat, topMat, sideMat]
  );
  table.position.y = -0.275;
  table.receiveShadow = true;
  tableGroup.add(table);

  // 桌面贴花（金环 + 徽记）
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(TABLE_RADIUS * 2.06, TABLE_RADIUS * 2.06),
    new THREE.MeshBasicMaterial({
      map: createTableDecalTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
      toneMapped: false,
    })
  );
  decal.rotation.x = -Math.PI / 2;
  decal.position.y = 0.004;
  decal.renderOrder = 1;
  tableGroup.add(decal);

  // 桌沿金线
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(TABLE_RADIUS + 0.02, 0.055, 12, 160),
    new THREE.MeshStandardMaterial({
      color: 0xd9b878,
      metalness: 1,
      roughness: 0.3,
      envMapIntensity: 1.4,
      emissive: 0x2a1c08,
      emissiveIntensity: 0.4,
    })
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.01;
  tableGroup.add(rim);

  // 桌下裙边
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(TABLE_RADIUS - 0.35, TABLE_RADIUS - 0.9, 1.6, 64, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x120d09, roughness: 0.75, metalness: 0.2, side: THREE.DoubleSide })
  );
  skirt.position.y = -1.35;
  tableGroup.add(skirt);

  // 桌心柔光
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createGlowTexture(),
      color: 0xffdf9f,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  glow.scale.set(9, 9, 1);
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(0, 0.06, 0);
  tableGroup.add(glow);

  // ---------- 灯光 ----------
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x2a4a3a, 1.05));

  const key = new THREE.DirectionalLight(0xffeed6, 2.1);
  key.position.set(6, 13, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -10;
  key.shadow.camera.right = 10;
  key.shadow.camera.top = 10;
  key.shadow.camera.bottom = -10;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 2
  key.shadow.intensity = 0.75;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0x82d8ff, 0.75);
  fill.position.set(-8, 7, -5);
  scene.add(fill);

  const backLight = new THREE.PointLight(0xffc978, 30, 24, 2);
  backLight.position.set(0, 6.5, -6);
  scene.add(backLight);

  const frontLight = new THREE.PointLight(0x9fe7ff, 16, 20, 2);
  frontLight.position.set(-4, 5, 8);
  scene.add(frontLight);

  // ---------- 环境粒子（散景光点） ----------
  const pCount = 140;
  const positions = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 9 + Math.random() * 11;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = 1 + Math.random() * 8.5;
    positions[i * 3 + 2] = Math.sin(a) * r;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.16,
    map: createGlowTexture(),
    color: 0xffd9a4,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const dust = new THREE.Points(pGeo, pMat);
  scene.add(dust);

  // ---------- 尺寸适配 ----------
  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;

    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const needW = 16.6;   // 视野宽度（越大越远/整体越小，给手牌与弹起留空间）
    const needH = needW / camera.aspect;
    const dist = Math.max(11.4, needH / (2 * Math.tan(vFov / 2)));
    const pitch = THREE.MathUtils.degToRad(31);
    camera.position.set(0, lookAt.y + dist * Math.sin(pitch), lookAt.z + dist * Math.cos(pitch));
    camera.lookAt(lookAt);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const clock = new THREE.Clock();
  function update(dt, t) {
    dust.rotation.y += dt * 0.02;
    pMat.opacity = 0.42 + Math.sin(t * 0.0006) * 0.08;
  }

  function render(t) {
    const dt = Math.min(clock.getDelta(), 0.05);
    update(dt, t);
    renderer.render(scene, camera);
    return dt;
  }

  return { renderer, scene, camera, tableGroup, resize, render, update, lookAt };
}


