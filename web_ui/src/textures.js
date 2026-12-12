// 程序化生成卡面 / 牌背 / 牌桌贴图（Canvas -> THREE.CanvasTexture）
import * as THREE from 'three';
import { SUITS, RANK_TEXT } from './rules.js';

const FACE_W = 384;
const FACE_H = 538;

const RED = '#b5344a';
const BLACK = '#22262f';
const GOLD = '#c9a35c';
const GOLD_LIGHT = '#f0d9a4';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function noise(ctx, w, h, count, alpha) {
  for (let i = 0; i < count; i++) {
    const shade = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
    const s = Math.random() * 1.6 + 0.4;
    ctx.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

function drawStar(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const b = a + Math.PI / 5;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(b) * r * 0.42, cy + Math.sin(b) * r * 0.42);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCorner(ctx, card, x, y, rotate) {
  const isJoker = card.v >= 16;
  const color = isJoker
    ? (card.v === 17 ? RED : '#2b3a52')
    : (card.suit === 1 || card.suit === 3 ? RED : BLACK);

  ctx.save();
  ctx.translate(x, y);
  if (rotate) ctx.rotate(Math.PI);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;

  if (isJoker) {
    drawStar(ctx, 0, -26, 15, GOLD);
    ctx.font = 'bold 46px Georgia, "Times New Roman", serif';
    ctx.fillText(card.v === 17 ? '大' : '小', 0, 18);
  } else {
    const rank = RANK_TEXT[card.v];
    ctx.font = `bold ${rank.length > 1 ? 58 : 66}px Georgia, "Times New Roman", serif`;
    ctx.fillText(rank, 0, -18);
    ctx.font = '38px "Segoe UI Symbol", "Arial Unicode MS", serif';
    ctx.fillStyle = color;
    ctx.fillText(SUITS[card.suit], 0, 40);
  }
  ctx.restore();
}

export function createFaceTexture(card) {
  const cv = document.createElement('canvas');
  cv.width = FACE_W;
  cv.height = FACE_H;
  const ctx = cv.getContext('2d');

  const isJoker = card.v >= 16;
  const red = card.suit === 1 || card.suit === 3 || card.v === 17;

  // 底：白卡面（不受光材质，纯白也不会过曝）
  const bg = ctx.createLinearGradient(0, 0, FACE_W * 0.5, FACE_H);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.6, '#fdfbf7');
  bg.addColorStop(1, '#f7f3ea');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  // 极细浅边框：只在叠牌时提供分界，不抢戏
  ctx.strokeStyle = 'rgba(20, 16, 10, 0.22)';
  ctx.lineWidth = 3;
  roundRect(ctx, 5, 5, FACE_W - 10, FACE_H - 10, 20);
  ctx.stroke();

  if (isJoker) {
    // 小丑牌专用版式
    const tint = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
    if (card.v === 17) {
      tint.addColorStop(0, 'rgba(200, 60, 80, 0.07)');
      tint.addColorStop(1, 'rgba(201, 163, 92, 0.10)');
    } else {
      tint.addColorStop(0, 'rgba(44, 66, 102, 0.07)');
      tint.addColorStop(1, 'rgba(201, 163, 92, 0.08)');
    }
    ctx.fillStyle = tint;
    roundRect(ctx, 8, 8, FACE_W - 16, FACE_H - 16, 20);
    ctx.fill();

    const ink = card.v === 17 ? RED : '#2b3a52';
    drawStar(ctx, FACE_W / 2, 96, 22, GOLD);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const letters = ['J', 'O', 'K', 'E', 'R'];
    letters.forEach((ch, i) => {
      ctx.font = 'bold 62px Georgia, "Times New Roman", serif';
      ctx.fillStyle = ink;
      ctx.fillText(ch, FACE_W / 2, 168 + i * 66);
    });

    // 印章
    ctx.beginPath();
    ctx.arc(FACE_W / 2, FACE_H - 74, 26, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.fillStyle = '#f6ead2';
    ctx.font = 'bold 26px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(card.v === 17 ? '大' : '小', FACE_W / 2, FACE_H - 71);

    drawCorner(ctx, card, 44, 54, false);
    drawCorner(ctx, card, FACE_W - 44, FACE_H - 54, true);
  } else {
    const color = red ? '#c8102e' : '#141821';
    const rank = RANK_TEXT[card.v];
    const suitGlyph = SUITS[card.suit];

    // 左上角标：大号数字 + 花色（叠牌时左侧露出的这一条就能读出牌面）
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.font = `bold ${rank.length > 1 ? 108 : 132}px Georgia, "Times New Roman", serif`;
    ctx.fillText(rank, 28, 132);
    ctx.font = '96px "Segoe UI Symbol", "Arial Unicode MS", serif';
    ctx.fillText(suitGlyph, 30, 232);

    // 中央大花色（唯一的主视觉，不再放巨大数字避免被邻牌切断）
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = '236px "Segoe UI Symbol", "Arial Unicode MS", serif';
    ctx.fillText(suitGlyph, FACE_W * 0.60, FACE_H * 0.60);
    ctx.restore();

    // 右下角标（倒置）
    ctx.save();
    ctx.translate(FACE_W - 28, FACE_H - 24);
    ctx.rotate(Math.PI);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.font = `bold ${rank.length > 1 ? 82 : 98}px Georgia, "Times New Roman", serif`;
    ctx.fillText(rank, 0, 92);
    ctx.font = '72px "Segoe UI Symbol", "Arial Unicode MS", serif';
    ctx.fillText(suitGlyph, 2, 168);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

let backTexture = null;

export function createBackTexture() {
  if (backTexture) return backTexture;

  const cv = document.createElement('canvas');
  cv.width = FACE_W;
  cv.height = FACE_H;
  const ctx = cv.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  bg.addColorStop(0, '#8d2334');
  bg.addColorStop(0.5, '#6a1524');
  bg.addColorStop(1, '#420c17');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, FACE_W, FACE_H);

  // 金色菱形暗纹
  ctx.save();
  ctx.strokeStyle = 'rgba(214, 174, 105, 0.16)';
  ctx.lineWidth = 1;
  const step = 34;
  for (let y = -FACE_H; y < FACE_H * 2; y += step) {
    for (let x = -FACE_W; x < FACE_W * 2; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + step / 2, y - step / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + step / 2, y + step / 2);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 外框
  ctx.strokeStyle = 'rgba(233, 199, 138, 0.85)';
  ctx.lineWidth = 5;
  roundRect(ctx, 16, 16, FACE_W - 32, FACE_H - 32, 22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(233, 199, 138, 0.35)';
  ctx.lineWidth = 1.4;
  roundRect(ctx, 28, 28, FACE_W - 56, FACE_H - 56, 16);
  ctx.stroke();

  // 中央徽记
  const cx = FACE_W / 2;
  const cy = FACE_H / 2;
  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, 10, cx, cy, 120);
  halo.addColorStop(0, 'rgba(255, 220, 160, 0.22)');
  halo.addColorStop(1, 'rgba(255, 220, 160, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, 92, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(58, 8, 18, 0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240, 217, 164, 0.9)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(240, 217, 164, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const goldGrad = ctx.createLinearGradient(cx - 40, cy - 50, cx + 40, cy + 50);
  goldGrad.addColorStop(0, GOLD_LIGHT);
  goldGrad.addColorStop(0.5, GOLD);
  goldGrad.addColorStop(1, '#a97f3c');

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = goldGrad;
  ctx.font = 'bold 96px "STKaiti", "KaiTi", "Songti SC", serif';
  ctx.fillText('斗', cx, cy + 4);
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(240, 217, 164, 0.55)';
  ctx.font = '13px Georgia, serif';
  ctx.letterSpacing = '4px';
  ctx.fillText('DOU DIZHU', cx, cy + 122);
  ctx.restore();

  // 四角小菱形
  for (const [x, y] of [[52, 52], [FACE_W - 52, 52], [52, FACE_H - 52], [FACE_W - 52, FACE_H - 52]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(240, 217, 164, 0.75)';
    ctx.fillRect(-6, -6, 12, 12);
    ctx.restore();
  }

  backTexture = new THREE.CanvasTexture(cv);
  backTexture.colorSpace = THREE.SRGBColorSpace;
  backTexture.anisotropy = 8;
  backTexture.needsUpdate = true;
  return backTexture;
}

export function createTableTexture() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d');

  const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.08, S / 2, S / 2, S * 0.55);
  g.addColorStop(0, '#2f7f5c');
  g.addColorStop(0.55, '#20634a');
  g.addColorStop(1, '#124234');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // 绒布噪点
  noise(ctx, S, S, 9000, 0.022);

  // 织物细纹
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.018)';
  ctx.lineWidth = 1;
  for (let i = -S; i < S * 2; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, S);
    ctx.lineTo(i + S, 0);
    ctx.stroke();
  }
  ctx.restore();

  // 外侧暗角
  const vg = ctx.createRadialGradient(S / 2, S / 2, S * 0.30, S / 2, S / 2, S * 0.52);
  vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vg.addColorStop(0.72, 'rgba(0, 0, 0, 0.10)');
  vg.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// 桌面贴花：金环 + 中央徽记（独立透明平面，避免圆柱 UV 旋转）
export function createTableDecalTexture() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d');

  const cx = S / 2;
  const cy = S / 2;

  // 金色同心环
  for (const [r, a, w] of [[0.468, 0.5, 2], [0.44, 0.24, 1], [0.318, 0.16, 1]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, S * r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(232, 201, 141, ${a})`;
    ctx.lineWidth = w;
    ctx.stroke();
  }

  // 中央徽记
  ctx.beginPath();
  ctx.arc(cx, cy, 112, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(232, 201, 141, 0.24)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 101, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(232, 201, 141, 0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 40, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(232, 201, 141, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

let glowTexture = null;
export function createGlowTexture() {
  if (glowTexture) return glowTexture;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255, 244, 214, 1)');
  g.addColorStop(0.35, 'rgba(255, 224, 160, 0.55)');
  g.addColorStop(1, 'rgba(255, 210, 130, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  glowTexture = new THREE.CanvasTexture(cv);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}


