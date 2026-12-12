// 卡牌 3D 网格工厂
import * as THREE from 'three';
import { createFaceTexture, createBackTexture } from './textures.js';

export const CARD_W = 1.08;
export const CARD_H = 1.512;
export const CARD_D = 0.016;

function roundedShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function normalizeUV(geo, w, h) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
  }
  uv.needsUpdate = true;
}

export class CardFactory {
  constructor() {
    const shape = roundedShape(CARD_W, CARD_H, 0.075);
    const body = new THREE.ExtrudeGeometry(shape, {
      depth: CARD_D,
      bevelEnabled: false,
      curveSegments: 6,
    });
    body.translate(0, 0, -CARD_D / 2);
    this.bodyGeo = body;

    const faceW = CARD_W * 0.93;
    const faceH = CARD_H * 0.945;
    const face = new THREE.ShapeGeometry(roundedShape(faceW, faceH, 0.06), 8);
    normalizeUV(face, faceW, faceH);
    this.faceGeo = face;

    // 黑色描边片：比牌身略大，从牌体四周露出一圈黑边（渲染成轮廓线）
    this.outlineGeo = new THREE.ShapeGeometry(
      roundedShape(CARD_W + 0.03, CARD_H + 0.03, 0.088),
      8,
    );
    this.outlineMat = new THREE.MeshBasicMaterial({
      color: 0x8c8c8c,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });

    // 牌身（厚度侧面）：不受光材质，浅灰白卡边
    this.bodyMat = new THREE.MeshBasicMaterial({
      color: 0xd9d5cb,
    });

    this.backMat = new THREE.MeshStandardMaterial({
      map: createBackTexture(),
      roughness: 0.55,
      metalness: 0.12,
      envMapIntensity: 0.7,
    });

    this.cache = new Map();
  }

  createBody() {
    const mesh = new THREE.Mesh(this.bodyGeo, this.bodyMat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    return mesh;
  }

  /** 露出牌体四周的黑描边片（放在牌身中缝，两面都可见） */
  createOutline() {
    const mesh = new THREE.Mesh(this.outlineGeo, this.outlineMat);
    mesh.position.z = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  create(card) {
    const group = new THREE.Group();
    group.add(this.createOutline());
    group.add(this.createBody());

    // 牌面用不受光材质：卡面亮度绝对均匀，不受主光/邻牌阴影影响，叠牌时每张都一样清楚
    const faceMat = new THREE.MeshBasicMaterial({
      map: createFaceTexture(card),
    });
    const face = new THREE.Mesh(this.faceGeo, faceMat);
    face.position.z = CARD_D / 2 + 0.0012;
    face.userData.face = true;
    face.receiveShadow = false;
    group.add(face);

    const backPlane = new THREE.Mesh(this.faceGeo, this.backMat);
    backPlane.rotation.y = Math.PI;
    backPlane.position.z = -CARD_D / 2 - 0.0012;
    group.add(backPlane);

    group.userData.card = card;
    group.userData.faceMat = faceMat;
    return group;
  }

  createBackOnly() {
    const group = new THREE.Group();
    group.add(this.createOutline());
    group.add(this.createBody());
    // 背面朝 +Z（默认面向相机）
    const backPlane = new THREE.Mesh(this.faceGeo, this.backMat);
    backPlane.position.z = CARD_D / 2 + 0.0012;
    group.add(backPlane);
    const front = new THREE.Mesh(this.faceGeo, this.bodyMat);
    front.rotation.y = Math.PI;
    front.position.z = -CARD_D / 2 - 0.0012;
    group.add(front);
    return group;
  }

  get(card) {
    if (!this.cache.has(card.id)) {
      this.cache.set(card.id, this.create(card));
    }
    return this.cache.get(card.id);
  }
}
