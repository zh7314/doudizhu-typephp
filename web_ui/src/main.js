import * as THREE from 'three';
import { createStage } from './stage.js';
import { CardFactory, CARD_W } from './cards3d.js';
import {
  createDeck, shuffle, sortHand, analyze, beats, removeCards, comboLabel,
  RANK_TEXT, SUITS, handStrength,
} from './rules.js';
import { chooseLead, chooseFollow, aiBid, suggestMoves } from './ai.js';
import { Animator, easeOutCubic, easeOutBack, wait } from './anim.js';
import { UI } from './ui.js';
import { Sfx } from './audio.js';
import { Net } from './net.js';
import { Lobby } from './lobby.js';

const canvas = document.getElementById('scene');
const stage = createStage(canvas);
const { scene, camera } = stage;
const factory = new CardFactory();
const animator = new Animator();
const sfx = new Sfx();

// ---------- 3D 布局常量 ----------
const TILT = -0.22;
const HAND_Y = 0.62;
const HAND_Z = 3.0;
const HAND_SCALE = 0.8;
const SEL_LIFT = 1.15;   // 选中弹起高度（越过整列牌顶，且不顶到按钮）
// disp 1 = 我的下家（右手边），disp 2 = 我的上家（左手边）：逆时针出牌
const SEAT_POS = {
  1: new THREE.Vector3(4.5, 1.16, 1.0),
  2: new THREE.Vector3(-4.5, 1.16, 1.0),
};
const PLAY_POS = [
  new THREE.Vector3(0, 1.22, 0.55),
  new THREE.Vector3(2.85, 1.16, -0.6),
  new THREE.Vector3(-2.85, 1.16, -0.6),
];
const BOTTOM_POS = new THREE.Vector3(0, 1.9, -2.7);
const DECK_POS = new THREE.Vector3(0, 2.0, 0.2);

const cardLayer = new THREE.Group();
scene.add(cardLayer);

// ---------- 游戏状态 ----------
const G = {
  phase: 'menu',
  token: 0,
  awaiting: false,
  seats: [
    { seat: 0, name: '你', avatar: '🀄', role: null, hand: [], isHuman: true },
    { seat: 1, name: '小满', avatar: '🌿', role: null, hand: [], isHuman: false },
    { seat: 2, name: '阿竹', avatar: '🎋', role: null, hand: [], isHuman: false },
  ],
  landlord: -1,
  turn: 0,
  lastCombo: null,
  lastOwner: -1,
  bottom: [],
  multiplier: 1,
  base: 1,
  score: Number(localStorage.getItem('ddz3d_score') || 0),
  selected: new Set(),
  hintIndex: -1,
  played: [[], [], []],
  bottomMeshes: [],
  over: false,
};

let pending = null;
let AUTOPLAY = false; // 调试：让「你」也由 AI 接管，用来自动跑完整局

// ---------- 联机状态（服务端权威；NET 由文末「联机模式」段初始化） ----------
const NET = {
  active: false,
  myTurn: false,
  mySeat: 0,
  seats: [],
  version: 0,
  bidCurrent: 0,
  cdTimer: null,
};

// 服务端牌型名 → 前端 analyze 牌型名
const SERVER_TYPE_TO_CLIENT = {
  triple: 'trio', triple1: 'trio1', triple2: 'trio2',
  pairStraight: 'pairs', four2pair: 'four22',
};
function waitHuman() {
  G.awaiting = true;
  return new Promise((res) => { pending = res; });
}
function resolveHuman(action) {
  if (!G.awaiting) return;
  G.awaiting = false;
  const r = pending;
  pending = null;
  if (r) r(action);
}

const ui = new UI({
  onStart: () => startGame(),
  onAgain: () => {
    if (NET.active) { lobby.readyAgain(); return; }
    startGame();
  },
  onRestart: () => restart(),
  onPlay: () => humanPlay(),
  onPass: () => {
    if (NET.active) { onlinePass(); return; }
    if (!G.awaiting || !G.lastCombo) return;
    resolveHuman({ type: 'pass' });
  },
  onHint: () => humanHint(),
  onBid: (call) => {
    if (NET.active) { onlineBid(call); return; }
    if (!G.awaiting) return;
    ui.showBid(false);
    resolveHuman({ type: 'bid', call });
  },
  onToggleSound: () => {
    sfx.enabled = !sfx.enabled;
    return sfx.enabled;
  },
});

// ---------- 装饰卡牌（开始界面） ----------
const deco = new THREE.Group();
{
  for (let i = 0; i < 5; i++) {
    const m = factory.createBackOnly();
    m.position.set((i - 2) * 0.36, Math.abs(i - 2) * -0.06, i * 0.014);
    m.rotation.z = (i - 2) * -0.055;
    m.scale.setScalar(1.05);
    deco.add(m);
  }
  deco.position.set(0, 1.12, 1.75);
  deco.rotation.x = TILT;
  scene.add(deco);
}

// ---------- AI 手牌堆 ----------
const aiStacks = {};
for (const seat of [1, 2]) {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const m = factory.createBackOnly();
    m.position.set((i - 2) * 0.13, (i - 2) * 0.02, i * 0.012);
    m.rotation.z = (i - 2) * 0.035;
    g.add(m);
  }
  g.position.copy(SEAT_POS[seat]);
  g.rotation.set(TILT, seat === 1 ? 0.45 : -0.45, 0);
  g.scale.setScalar(0.72);
  g.visible = false;
  scene.add(g);
  aiStacks[seat] = g;
}

// ---------- 底牌占位（联机） ----------
// 发牌时还不知道底牌是什么，也不能提前把牌面给客户端，所以这里只摆 3 张背面；
// 叫完地主、底牌下发后再收起，中间区域不再留牌。
const bottomFan = new THREE.Group();
for (let i = 0; i < 3; i++) {
  const m = factory.createBackOnly();
  m.position.set((i - 1) * 0.62, 0, i * 0.015);
  m.rotation.z = (i - 1) * -0.05;
  m.scale.setScalar(0.86);
  bottomFan.add(m);
}
bottomFan.position.set(0, 1.26, -0.35);
bottomFan.rotation.x = TILT;
bottomFan.visible = false;
scene.add(bottomFan);

// ---------- 布局与展示 ----------
function meshOf(card) {
  const m = factory.get(card);
  if (m.parent !== cardLayer) cardLayer.add(m);
  m.visible = true;
  return m;
}

function layoutHand({ duration = 320, stagger = false, arc = 0 } = {}) {
  const hand = G.seats[0].hand;
  const n = hand.length;
  if (!n) return;

  const cw = CARD_W * HAND_SCALE;
  const maxW = 8.1;
  const gap = n > 1 ? Math.min(0.46, (maxW - cw) / (n - 1)) : 0;
  const totalW = cw + gap * (n - 1);

  hand.forEach((card, i) => {
    const mesh = meshOf(card);
    const sel = G.selected.has(card.id);
    const x = -totalW / 2 + cw / 2 + gap * i;
    // 一字排开：不做弧形/扇形偏移，整列水平等高
    const y = HAND_Y + (sel ? SEL_LIFT : 0);
    // 每张按序微退极小深度：视觉仍是直线，但避免共面 z-fighting / 正确的左右压叠
    const z = HAND_Z + i * 0.012;
    const rz = 0;
    const rx = TILT;

    animator.add(mesh, { x, y, z }, {
      duration,
      delay: stagger ? i * 42 : 0,
      rotateTo: { x: rx, y: 0, z: rz },
      scale: HAND_SCALE,
      arc: stagger ? 0.45 : arc,
      ease: easeOutCubic,
    });
    mesh.userData.home = new THREE.Vector3(x, y, z);
    // 未弹起基准位（弹起/落回动画的参照，不含选中偏移）
    mesh.userData.homeBase = new THREE.Vector3(x, HAND_Y, HAND_Z + i * 0.012);
  });
}

function showAIStacks(show) {
  for (const seat of [1, 2]) {
    aiStacks[seat].visible = show;
    if (show) aiStacks[seat].scale.setScalar(0.72);
  }
}

function updateAIStack(seat) {
  const g = aiStacks[seat];
  if (!g) return;
  g.visible = G.seats[seat].hand.length > 0;
}

function clearPlayed(seat, instant = false) {
  for (const m of G.played[seat]) {
    if (instant) {
      m.visible = false;
    } else {
      animator.add(m, { y: m.position.y - 0.4, z: m.position.z - 0.2 }, {
        duration: 240, scale: 0.35,
        onComplete: () => { m.visible = false; },
      });
    }
  }
  G.played[seat] = [];
}

function clearAllPlayed(instant = false) {
  for (let s = 0; s < 3; s++) clearPlayed(s, instant);
}

// ---------- 发牌 ----------
async function dealAnimation() {
  const human = G.seats[0].hand;

  human.forEach((card) => {
    const m = meshOf(card);
    m.position.copy(DECK_POS);
    m.rotation.set(TILT, 0, 0);
    m.scale.setScalar(0.5);
  });
  layoutHand({ duration: 520, stagger: true, arc: 0.55 });

  showAIStacks(true);
  for (const seat of [1, 2]) {
    aiStacks[seat].scale.setScalar(0.2);
    animator.add(aiStacks[seat], { y: aiStacks[seat].position.y }, {
      duration: 480, delay: 260, scale: 0.72,
    });
  }

  await spawnBottom();
  await wait(820);
}

async function spawnBottom() {
  G.bottomMeshes = G.bottom.map((card, i) => {
    // 底牌用独立的展示网格，避免与地主手牌共用网格
    const m = factory.create(card);
    m.userData.bottomCard = true;
    m.userData.displayOnly = true;
    cardLayer.add(m);
    m.position.copy(DECK_POS);
    m.rotation.set(TILT, Math.PI, 0);
    m.scale.setScalar(0.55);
    animator.add(m, {
      x: (i - 1) * 1.0,
      y: BOTTOM_POS.y,
      z: BOTTOM_POS.z,
    }, {
      duration: 520, delay: 620 + i * 70, rotateTo: { x: TILT, y: Math.PI, z: 0 }, scale: 0.82,
      arc: 0.3,
    });
    return m;
  });
  await wait(400);
}

// ---------- 出牌动画 ----------
async function animatePlay(seat, cards) {
  clearPlayed(seat, true);

  const n = cards.length;
  const scale = seat === 0 ? 0.64 : 0.6;
  const slot = PLAY_POS[seat];
  const maxW = seat === 0 ? 4.4 : 3.9;
  const w = CARD_W * scale;
  const gap = n > 1 ? Math.min(w * 0.96, (maxW - w) / (n - 1)) : 0;
  const totalW = w + gap * (n - 1);
  const meshes = [];

  for (let i = 0; i < n; i++) {
    const card = cards[i];
    const mesh = meshOf(card);

    if (seat !== 0) {
      mesh.position.copy(SEAT_POS[seat]);
      mesh.rotation.set(TILT, Math.PI, 0);
      mesh.scale.setScalar(0.7);
    }

    const x = slot.x - totalW / 2 + w / 2 + gap * i;
    const y = slot.y + (i % 2) * 0.004;
    animator.add(mesh, { x, y, z: slot.z + i * 0.006 }, {
      duration: 400 + i * 12,
      delay: i * 32,
      arc: 0.45,
      rotateTo: { x: TILT, y: 0, z: 0 },
      scale,
      ease: easeOutCubic,
    });
    meshes.push(mesh);
  }

  G.played[seat] = meshes;
  await wait(400 + n * 32 + 140);
}

// ---------- 底牌 ----------
async function revealBottom() {
  for (let i = 0; i < 3; i++) {
    const m = G.bottomMeshes[i];
    if (!m) continue;
    animator.add(m, { y: BOTTOM_POS.y + 0.3 }, {
      duration: 520,
      delay: 120 + i * 110,
      arc: 0.35,
      rotateTo: { x: TILT, y: 0, z: 0 },
      scale: 0.95,
    });
  }
  await wait(950);
}

// ---------- 音效 & 提示 ----------
function announceCombo(seat, combo) {
  if (!combo) return;
  if (combo.type === 'bomb' || combo.type === 'rocket') {
    G.multiplier *= 2;
    ui.setStats({ multiplier: G.multiplier });
    ui.flash(combo.type === 'rocket' ? 'rocket' : 'bomb');
    ui.bubble(seat, combo.type === 'rocket' ? '王炸！' : '炸弹！', 'hot');
    sfx.bomb();
    return;
  }
  if (combo.type === 'plane' || combo.type === 'plane1' || combo.type === 'plane2') {
    ui.bubble(seat, comboLabel(combo), 'gold');
    sfx.bigPlay();
    return;
  }
  if (combo.type === 'straight' && combo.len >= 8) {
    ui.bubble(seat, `${combo.len} 连顺`, 'gold');
    sfx.bigPlay();
  }
}

// ---------- 玩家操作 ----------
function selectedCards() {
  return G.seats[0].hand.filter((c) => G.selected.has(c.id));
}

function humanPlay() {
  const isMyTurn = NET.active ? NET.myTurn : G.awaiting;
  if (!isMyTurn) return;
  const cards = selectedCards();
  if (!cards.length) {
    ui.toast('先点选要出的牌');
    sfx.error();
    return;
  }
  const combo = analyze(cards);
  if (!combo) {
    ui.toast('牌型不合法');
    sfx.error();
    return;
  }
  if (G.lastCombo && !beats(combo, G.lastCombo)) {
    ui.toast('管不上上家的牌');
    sfx.error();
    return;
  }
  ui.showActions(false);
  if (NET.active) { onlinePlay(cards); return; }
  resolveHuman({ type: 'play', cards });
}

function humanHint() {
  // 联机模式没有 waitHuman()，G.awaiting 永远是 false，这里必须看 NET.myTurn
  const canAct = NET.active ? NET.myTurn : G.awaiting;
  if (!canAct) return;
  const list = suggestMoves(G.seats[0].hand, G.lastCombo);
  if (!list.length) {
    ui.toast('没有能管上的牌，可以选择不出');
    return;
  }
  G.hintIndex = (G.hintIndex + 1) % list.length;
  const pick = list[G.hintIndex];
  G.selected = new Set(pick.map((c) => c.id));
  layoutHand({ duration: 200 });
  sfx.select();
}

// 射线拾取
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hovered = null;

function pickCard(ev) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const groups = G.seats[0].hand.map((c) => factory.get(c));
  const hit = raycaster.intersectObjects(groups, true)[0];
  if (!hit) return null;
  let o = hit.object;
  while (o && !o.userData.card) o = o.parent;
  return o ? o.userData.card : null;
}

function setHover(card) {
  if (hovered === card) return;
  if (hovered) {
    const m = factory.get(hovered);
    m.userData.faceMat.emissive.setHex(0x000000);
  }
  hovered = card;
  if (card) {
    const m = factory.get(card);
    m.userData.faceMat.emissive.setHex(0x2c1d08);
  }
  canvas.style.cursor = card ? 'pointer' : 'default';
}

canvas.addEventListener('pointermove', (ev) => {
  // 预选阶段（不是自己回合）也要有悬停高亮，否则看起来还是"点不动"
  if (G.phase !== 'playing') return setHover(null);
  setHover(pickCard(ev));
});

canvas.addEventListener('pointerleave', () => setHover(null));

let lastTurnToast = 0;
/** 不是自己回合却去点牌时给一次提示，避免「点了没反应」被误认为卡死 */
function notifyNotMyTurn() {
  if (!NET.active) return;
  const now = performance.now();
  if (now - lastTurnToast < 1600) return;
  lastTurnToast = now;
  ui.toast('还没轮到你出牌，可以先选牌');
}

canvas.addEventListener('pointerdown', (ev) => {
  if (G.phase !== 'playing') return;
  const card = pickCard(ev);
  if (!card) return;
  // 不在自己回合也允许选牌（预选）：只是想先摆好要出的牌时，点了没反应会被当成卡死。
  // 真正能不能出由 #btn-play 的守卫和版本号兜底，这里只负责选中态。
  const nowSelected = !G.selected.has(card.id);
  if (!nowSelected) G.selected.delete(card.id);
  else G.selected.add(card.id);
  G.hintIndex = -1;
  popCard(card, nowSelected);
  sfx.select();
  if (!(NET.active ? NET.myTurn : G.awaiting)) notifyNotMyTurn();
});

/** 选中/取消的单牌弹跳：弹起带过冲，落位回弹 */
function popCard(card, selected) {
  const mesh = meshOf(card);
  const base = mesh.userData.homeBase ?? mesh.userData.home;
  if (!base) { layoutHand({ duration: 180 }); return; }
  animator.add(mesh, {
    x: base.x,
    y: base.y + (selected ? SEL_LIFT : 0),
    z: base.z + (selected ? 0.1 : 0),
  }, {
    duration: selected ? 300 : 260,
    ease: easeOutBack,
    rotateTo: { x: TILT, z: mesh.rotation.z },
    scale: HAND_SCALE,
    arc: selected ? 0.18 : 0.1,
  });
}

// ---------- AI 上下文 ----------
function aiContext(seat) {
  const me = G.seats[seat];
  const enemies = G.seats.filter((s) => s.role !== me.role);
  const sameTeam = G.lastOwner >= 0 && G.seats[G.lastOwner].role === me.role;
  return {
    sameTeam,
    enemyMinCards: Math.min(...enemies.map((s) => s.hand.length)),
    forceBomb: me.hand.length <= 4,
  };
}

// ---------- 回合流程 ----------
async function biddingPhase(token) {
  G.phase = 'bidding';
  const first = Math.floor(Math.random() * 3);

  for (let k = 0; k < 3; k++) {
    if (token !== G.token) return null;
    const seat = (first + k) % 3;
    const s = G.seats[seat];
    G.turn = seat;
    ui.setTurn(seat);
    ui.setTip(seat === 0 ? '轮到你叫地主' : `${s.name} 正在考虑…`);

    let call = false;
    if (seat === 0 && !AUTOPLAY) {
      ui.showBid(true);
      const ans = await waitHuman();
      ui.showBid(false);
      if (token !== G.token) return null;
      if (!ans) return null;
      call = !!ans.call;
    } else {
      await wait(AUTOPLAY ? 120 : 620 + Math.random() * 420);
      if (token !== G.token) return null;
      call = aiBid(s.hand);
    }

    if (call) {
      ui.bubble(seat, '叫地主', 'gold');
      sfx.bid();
      ui.setTip(`${s.name} 叫了地主`);
      await wait(420);
      return seat;
    }
    ui.bubble(seat, '不叫');
    sfx.pass();
    await wait(320);
  }
  return -1;
}

async function becomeLandlord(seat, token) {
  G.landlord = seat;
  for (const s of G.seats) {
    s.role = s.seat === seat ? 'landlord' : 'farmer';
    ui.setSeat(s.seat, { role: s.role, count: s.hand.length });
  }
  ui.setTip(`${G.seats[seat].name} 成为地主，底牌翻开`);
  ui.bubble(seat, '地主', 'gold');
  await revealBottom();
  if (token !== G.token) return;

  G.seats[seat].hand = sortHand([...G.seats[seat].hand, ...G.bottom]);
  ui.setSeat(seat, { count: G.seats[seat].hand.length });

  if (seat === 0) {
    // 让底牌从桌面展示位飞入手中
    G.bottomMeshes.forEach((bm, i) => {
      const hm = factory.get(G.bottom[i]);
      cardLayer.add(hm);
      hm.position.copy(bm.position);
      hm.rotation.copy(bm.rotation);
      hm.scale.copy(bm.scale);
      hm.visible = true;
    });
    layoutHand({ duration: 520, arc: 0.25 });
  } else {
    // 底牌留在桌面中央展示，地主出到这几张牌时从原位置飞入出牌区
    updateAIStack(seat);
  }
  sfx.bid();
  await wait(700);
}

async function playPhase(token) {
  G.phase = 'playing';
  G.turn = G.landlord;
  G.lastCombo = null;
  G.lastOwner = -1;
  G.over = false;

  while (!G.over) {
    if (token !== G.token) return;

    if (G.lastOwner === G.turn) {
      G.lastCombo = null;
      G.lastOwner = -1;
      clearAllPlayed();
      await wait(200);
      if (token !== G.token) return;
    }

    const seat = G.turn;
    const s = G.seats[seat];
    const human = seat === 0;
    ui.setTurn(seat);
    ui.setTip(human
      ? (G.lastCombo ? '轮到你出牌，可以跟牌或不出' : '轮到你领出')
      : `${s.name} 正在出牌…`);

    let action;
    if (human && !AUTOPLAY) {
      G.hintIndex = -1;
      ui.showActions(true, { canPass: !!G.lastCombo, canHint: true });
      action = await waitHuman();
      ui.showActions(false);
      if (token !== G.token || !action) return;
    } else {
      await wait(AUTOPLAY ? 120 : 680 + Math.random() * 520);
      if (token !== G.token) return;
      const ctx = aiContext(seat);
      const cards = G.lastCombo
        ? chooseFollow(s.hand, G.lastCombo, ctx)
        : chooseLead(s.hand, ctx);
      action = cards && cards.length ? { type: 'play', cards } : { type: 'pass' };
    }

    if (action.type === 'pass') {
      ui.bubble(seat, '不出');
      sfx.pass();
      await wait(240);
    } else {
      const combo = analyze(action.cards);
      if (!combo) { G.turn = (G.turn + 1) % 3; continue; }

      s.hand = removeCards(s.hand, action.cards);
      ui.setSeat(seat, { count: s.hand.length });
      if (human) {
        G.selected.clear();
        layoutHand({ duration: 260 });
      } else {
        updateAIStack(seat);
      }

      await animatePlay(seat, action.cards);
      if (token !== G.token) return;
      announceCombo(seat, combo);
      if (combo.type !== 'bomb' && combo.type !== 'rocket') sfx.play();

      G.lastCombo = combo;
      G.lastOwner = seat;
      ui.setTip(`${s.name} 出了 ${comboLabel(combo)}`);

      if (s.hand.length === 0) {
        await endRound(seat, token);
        return;
      }
      if (s.hand.length <= 2 && !human) {
        ui.bubble(seat, s.hand.length === 1 ? '剩一张！' : '剩两张！', 'warn');
      }
    }

    G.turn = (G.turn + 1) % 3;
  }
}

async function endRound(winner, token) {
  if (token !== G.token) return;
  G.over = true;
  G.phase = 'over';
  G.awaiting = false;
  ui.showActions(false);
  ui.showBid(false);
  ui.clearTurn();
  ui.setTip('');

  const landlordWin = winner === G.landlord;
  const humanIsLandlord = G.landlord === 0;
  const humanWin = humanIsLandlord ? landlordWin : !landlordWin;
  const stake = G.base * G.multiplier;

  const rows = G.seats.map((s) => {
    const isLandlord = s.seat === G.landlord;
    let delta;
    if (isLandlord) delta = (landlordWin ? 2 : -2) * stake;
    else delta = (landlordWin ? -1 : 1) * stake;
    return {
      me: s.seat === 0,
      avatar: s.avatar,
      name: s.name,
      role: s.role,
      cards: s.hand.length,
      delta,
    };
  });

  const myDelta = rows[0].delta;
  G.score += myDelta;
  localStorage.setItem('ddz3d_score', String(G.score));
  ui.setStats({ score: G.score });

  ui.bubble(winner, '走完了！', 'gold');
  sfx.play();
  await wait(650);
  if (token !== G.token) return;

  if (humanWin) sfx.win();
  else sfx.lose();

  ui.showResult({ win: humanWin, delta: myDelta, multiplier: G.multiplier, rows });
}

// ---------- 开局 ----------
function resetTable() {
  G.phase = 'dealing';
  G.landlord = -1;
  G.lastCombo = null;
  G.lastOwner = -1;
  G.multiplier = 1;
  G.selected.clear();
  G.hintIndex = -1;
  G.over = false;
  G.bottom = [];
  G.bottomMeshes = [];
  G.played = [[], [], []];
  G.awaiting = false;
  pending = null;

  for (const m of factory.cache.values()) m.visible = false;
  showAIStacks(false);
  clearAllPlayed(true);

  for (const s of G.seats) {
    s.hand = [];
    s.role = null;
    ui.setSeat(s.seat, { count: 17, role: null });
  }
  ui.hideResult();
  ui.showActions(false);
  ui.showBid(false);
  ui.setStats({ base: G.base, multiplier: 1, score: G.score });
}

async function startGame() {
  ui.showStart(false);
  ui.toggleRules(false);
  if (deco.visible) {
    deco.visible = false;
  }
  const token = ++G.token;
  let attempt = 0;

  while (attempt < 3) {
    resetTable();
    if (token !== G.token) return;

    const deck = shuffle(createDeck());
    for (let i = 0; i < 51; i++) G.seats[i % 3].hand.push(deck[i]);
    G.bottom = deck.slice(51);
    for (const s of G.seats) s.hand = sortHand(s.hand);

    await dealAnimation();
    if (token !== G.token) return;

    const seat = await biddingPhase(token);
    if (token !== G.token) return;
    if (seat !== null && seat >= 0) {
      await becomeLandlord(seat, token);
      if (token !== G.token) return;
      await playPhase(token);
      return;
    }

    ui.toast('三家都不叫，重新发牌');
    await wait(900);
    attempt++;
  }

  // 兜底：直接选牌力最强的一家当地主
  let best = 0;
  for (const s of G.seats) if (handStrength(s.hand) > handStrength(G.seats[best].hand)) best = s.seat;
  ui.toast(`${G.seats[best].name} 被指定为地主`);
  await becomeLandlord(best, token);
  if (token !== G.token) return;
  await playPhase(token);
}

function restart() {
  if (NET.active) { ui.toast('联机模式由房主开局'); return; }
  if (G.phase === 'menu' || G.phase === 'dealing') return;
  G.token++;
  G.awaiting = false;
  if (pending) { pending({ type: 'abort' }); pending = null; }
  ui.hideResult();
  sfx.select();
  startGame();
}

// ---------- 渲染循环 ----------
let last = performance.now();
function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  window.__frames = (window.__frames || 0) + 1;
  animator.update(dt);
  stage.update(dt, now);
  stage.renderer.render(stage.scene, stage.camera);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// 初始界面
ui.setStats({ base: G.base, multiplier: 1, score: G.score });
ui.setSeat(0, { count: 17, role: null });
ui.setSeat(1, { count: 17, role: null });
ui.setSeat(2, { count: 17, role: null });
ui.showStart(true);
deco.visible = true;          // 回到开始界面时装饰牌堆再出来
bottomFan.visible = false;
window.addEventListener('resize', () => stage.resize());

// 调试入口（截图 / 预览用）
const params = new URLSearchParams(location.search);
if (params.has('table')) {
  ui.showStart(false);
}
if (params.has('auto')) {
  ui.showStart(false);
  setTimeout(() => startGame(), 200);
}
if (params.has('bot')) {
  AUTOPLAY = true;
  ui.showStart(false);
  setTimeout(() => startGame(), 200);
}
if (params.has('debug') || params.has('fast')) {
  // 无头环境 rAF 很慢，预览时直接把补间快进到终态
  setInterval(() => {
    for (let i = 0; i < 120; i++) animator.update(0.05);
  }, 200);
}
if (params.has('debug')) {
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;left:8px;top:96px;z-index:99;color:#9fe;background:rgba(0,0,0,.75);padding:8px 10px;font:11px/1.5 monospace;border-radius:8px;max-width:640px;white-space:pre-wrap';
  document.body.appendChild(el);
  setInterval(() => {
    const hand = G.seats[0].hand;
    const m = hand[0] ? factory.get(hand[0]) : null;
    let s = `phase=${G.phase} turn=${G.turn} awaiting=${G.awaiting} landlord=${G.landlord}\n`;
    if (m) {
      const p = m.position.clone().project(camera);
      s += `card0 vis=${m.visible} parent=${m.parent ? m.parent.type : 'none'} pos=${m.position.toArray().map(v => v.toFixed(2)).join(',')}\n`;
      s += `screen=${((p.x * 0.5 + 0.5) * innerWidth).toFixed(0)},${((-p.y * 0.5 + 0.5) * innerHeight).toFixed(0)} scale=${m.scale.x.toFixed(2)}\n`;
    }
    s += `cache=${factory.cache.size} anim=${animator.items.length} cam=${camera.position.toArray().map(v => v.toFixed(1)).join(',')}\n`;
    s += `errors=${(window.__errors || []).join(' | ')}`;
    el.textContent = s;
  }, 500);
}

window.__DDZ__ = { G, factory, stage, animator, ui, startGame };

// ==================== 联机模式（three.js 单机 → 服务端权威三人联机） ====================

// 牌 id（0-53）→ 前端牌对象（createDeck 的 id 与服务端编码一致）
const DECK_LOOKUP = createDeck();
const cardById = (id) => DECK_LOOKUP[id];

const AVATARS_ONLINE = ['🀄', '🌿', '🎋'];

const net = new Net();
const lobby = new Lobby(net, {
  onConnected: (name) => ui.toast(`已连接，欢迎 ${name}`),
  onEntering: () => ui.toast('正在连接服务…'),
  onGameStart: (sync) => resumeOnlineGame(sync),
  onRoomClosed: (reason) => { NET.active = false; ui.toast(reason); },
  onDisconnect: () => { NET.active = false; NET.myTurn = false; stopCountdown(); ui.showActions(false); ui.showBid(false); ui.toast('与服务断开，正在自动重连…'); },
  onError: (msg) => ui.toast(msg || '连接失败'),
  onInfo: (msg) => ui.toast(msg),
});

// 座位 → 屏幕位：0 = 自己(下方)，1 = 下家(右手边)，2 = 上家(左手边)。
// 斗地主出牌顺序是「逆时针」：地主先出，然后轮到我右手边的人。
// 所以 disp 1（= 我的下家）必须摆在屏幕右侧，disp 2 摆左侧，见 SEAT_POS / PLAY_POS。
function dispSeat(s) { return (s - NET.mySeat + 3) % 3; }

function seatName(s) { return NET.seats[s]?.name || `玩家${s + 1}`; }

function comboFromPattern(p) {
  if (!p) return null;
  const type = SERVER_TYPE_TO_CLIENT[p.type] || p.type;
  return { type, main: p.type === 'rocket' ? 100 : p.rank + 3, len: p.len || 1, size: 0 };
}

function onlineSetNames(seats) {
  NET.seats = seats;
  for (const s of seats) {
    const d = dispSeat(s.seat);
    const nm = s.name || '空位';
    // G.seats 是本地视角座位，结算/牌桌顶部提示都从它取名，必须一起更新，
    // 否则单机默认名（小满/阿竹）会漏到联机界面里
    if (G.seats[d]) G.seats[d].name = nm;
    ui.setSeat(d, { name: nm, count: s.handCount || 0 });
  }
}

function skewOf(data) { return (data.server_time || 0) - Date.now() / 1000; }

/**
 * 恢复一局进行中的联机对局（刷新页面、断线重连、大厅点「继续」都走这里）。
 *
 * ddz.sync 只给得出「房间公开状态 + 我自己的手牌 + deadline」，
 * 别家的手牌在服务端，所以只能用 handCount 摆牌背数量，
 * 这也正好和正常的 ddz.turn 表现对齐。
 */
function resumeOnlineGame(sync) {
  const room = sync?.room;
  if (!room) return;
  const seats = room.seats || [];
  const me = seats.find((s) => s.uid && s.uid === net.uid);

  NET.active = true;
  NET.code = room.code;
  NET.mySeat = me ? me.seat : 0;
  NET.version = room.version || 0;
  NET.myTurn = false;
  NET.bidCurrent = (room.bid && room.bid.current) || 0;

  lobby.room = room;
  lobby.hide();
  ui.showStart(false);
  ui.hideResult();
  deco.visible = false;
  bottomFan.visible = room.phase === 'bidding';   // 叫分阶段才留 3 张底牌背面
  resetTable();

  onlineSetNames(seats);
  ui.setStats({ base: G.base, multiplier: room.multiplier || 1 });

  G.phase = room.phase === 'bidding' ? 'bidding' : 'playing';
  if (Number(room.landlord) >= 0) {
    G.landlord = dispSeat(room.landlord);
    for (let i = 0; i < 3; i++) {
      G.seats[i].role = i === G.landlord ? 'landlord' : 'farmer';
      ui.setSeat(i, { role: G.seats[i].role });
    }
  }

  G.seats[0].hand = sortHand((sync.hand || []).map(cardById));
  ui.setSeat(0, { count: G.seats[0].hand.length });
  layoutHand({ duration: 260 });

  // 上一手牌还得留在桌面，不然轮到我跟牌时看不出在跟什么
  if (room.last && Array.isArray(room.last.cards) && room.last.cards.length) {
    const owner = dispSeat(room.last.seat);
    G.lastCombo = comboFromPattern(room.last.pattern);
    G.lastOwner = owner;
    animatePlay(owner, room.last.cards.map(cardById));
  }

  const d = dispSeat(room.turn);
  G.turn = d;
  ui.setTurn(d);
  const sk = skewOf(sync);
  if (room.phase === 'bidding') {
    ui.showBid(d === 0);
    ui.showActions(false);
    NET.countdownTip = d === 0 ? '轮到你叫地主' : `${seatName(room.turn)} 正在考虑…`;
    ui.setTip(NET.countdownTip);
    startCountdown(room.deadline, sk, 10);
  } else {
    ui.showBid(false);
    NET.myTurn = d === 0;
    ui.showActions(d === 0, { canPass: !!G.lastCombo, canHint: true });
    NET.countdownTip = d === 0
      ? (G.lastCombo ? '轮到你出牌，可以跟牌或不出' : '轮到你领出')
      : `${seatName(room.turn)} 正在出牌…`;
    ui.setTip(NET.countdownTip);
    startCountdown(room.deadline, sk, 20);
  }
  ui.toast(`已回到房间 ${room.code}`);
}

function startCountdown(deadline, sk, total = 20) {
  stopCountdown();
  if (!deadline) return;
  NET.cdTotal = total;
  const tick = () => {
    const remain = Math.max(0, deadline - (Date.now() / 1000 + sk));
    const sec = Math.ceil(remain);
    if (NET.countdownTip) ui.setTip(`${NET.countdownTip}（${sec}s）`);
    ui.setCountdown(sec, total);
    if (remain <= 0) { clearInterval(NET.cdTimer); NET.cdTimer = null; }
  };
  tick();
  NET.cdTimer = setInterval(tick, 200);
}

function stopCountdown() {
  clearInterval(NET.cdTimer);
  NET.cdTimer = null;
  NET.countdownTip = '';
  ui.hideCountdown();
}

/* ---------------- 服务端广播 → 表现层 ---------------- */

net.on('ddz.room.update', ({ room }) => {
  if (NET.active && room.phase !== 'waiting') onlineSetNames(room.seats);
});

net.on('ddz.game.start', (data) => {
  NET.active = true;
  NET.mySeat = data.seat;
  NET.version = 0;
  NET.myTurn = false;
  NET.bidCurrent = 0;
  NET.code = data.code;
  lobby.hide();
  ui.showStart(false);
  ui.hideResult();
  deco.visible = false;        // 开始界面的装饰牌堆必须收掉，否则会残留在牌桌中间
  bottomFan.visible = true;    // 底牌先摆 3 张背面，叫完地主再收

  resetTable();
  const seats = lobby.room?.seats;
  if (seats) onlineSetNames(seats);
  ui.setStats({ base: G.base, multiplier: 1 });
  G.seats[0].hand = sortHand(data.hand.map(cardById));
  ui.setSeat(0, { count: 17, role: null });
  dealAnimation();
  ui.setTip('发牌完毕，等待叫地主…');
});

net.on('ddz.redeal', () => {
  ui.toast('三家都不叫，重新发牌');
  clearAllPlayed(true);
  for (const m of factory.cache.values()) m.visible = false;
  showAIStacks(false);
  bottomFan.visible = true;   // 重发后又是 3 张底牌待定
});

net.on('ddz.bid.turn', (data) => {
  const d = dispSeat(data.seat);
  ui.setTurn(d);
  NET.bidCurrent = data.current || 0;
  const sk = skewOf(data);
  const label = data.current > 0 ? `已叫 ${data.current} 分` : '无人叫分';
  if (d === 0) {
    ui.showBid(true);
    NET.countdownTip = data.current >= 3 ? '已有人叫 3 分' : `轮到你叫地主（${label}）`;
    ui.setTip(NET.countdownTip);
  } else {
    ui.showBid(false);
    NET.countdownTip = `${seatName(data.seat)} 正在考虑…（${label}）`;
    ui.setTip(NET.countdownTip);
  }
  startCountdown(data.deadline, sk, 10);   // 叫分思考 10s，见 config/Game.php
});

net.on('ddz.bid.played', ({ seat, value }) => {
  const d = dispSeat(seat);
  if (d === 0) { ui.showBid(false); NET.myTurn = false; }
  ui.bubble(d, value > 0 ? `叫 ${value} 分` : '不叫', value > 0 ? 'gold' : '');
  if (value > 0) sfx.bid(); else sfx.pass();
});

net.on('ddz.bid.result', async ({ landlord, bottom, multiplier }) => {
  stopCountdown();
  ui.showBid(false);
  bottomFan.visible = false;   // 底牌已归属地主，中间不再留牌
  G.phase = 'playing';   // 联机不走 playPhase()，这里必须自己切阶段，否则点牌守卫永远拦着
  G.landlord = dispSeat(landlord);
  G.multiplier = multiplier || 1;
  G.bottom = bottom.map(cardById);
  for (const s of G.seats) s.role = s.seat === G.landlord ? 'landlord' : 'farmer';
  for (let i = 0; i < 3; i++) ui.setSeat(i, { role: G.seats[i].role });
  ui.setStats({ multiplier: G.multiplier });
  ui.setTip(`${G.seats[G.landlord].name} 成为地主，底牌翻开`);
  ui.bubble(G.landlord, '地主', 'gold');
  sfx.bid();
  await revealBottom();
  if (G.landlord === 0) {
    G.seats[0].hand = sortHand([...G.seats[0].hand, ...G.bottom]);
    G.bottomMeshes.forEach((bm, i) => {
      const hm = factory.get(G.bottom[i]);
      cardLayer.add(hm);
      hm.position.copy(bm.position);
      hm.rotation.copy(bm.rotation);
      hm.scale.copy(bm.scale);
      hm.visible = true;
    });
    layoutHand({ duration: 520, arc: 0.25 });
  } else {
    updateAIStack(G.landlord);
  }
  // 别家的手牌只存在服务端，本地 G.seats[d].hand 是空的，直接取长度会把地主显示成 0 张
  ui.setSeat(G.landlord, { count: G.landlord === 0 ? G.seats[0].hand.length : 20 });
});

net.on('ddz.turn', (data) => {
  NET.version = data.version;
  const d = dispSeat(data.seat);
  if (data.clear) { clearAllPlayed(); G.lastCombo = null; G.lastOwner = -1; }
  if (data.last) {
    G.lastCombo = comboFromPattern(data.last.pattern);
    G.lastOwner = dispSeat(data.last.seat);
  }
  ui.setTurn(d);
  G.turn = d;   // 本地视角座位：0=我，选牌/提示的守卫都看它
  if (G.phase !== 'playing') G.phase = 'playing';   // 重连进局时补上阶段
  const sk = skewOf(data);
  if (d === 0) {
    NET.myTurn = true;
    G.hintIndex = -1;
    // 不清 G.selected：轮到我之前就可以先选好要出的牌（预选），
    // 这里只重排一次把弹出的位置对齐；能不能出仍由 #btn-play 校验。
    layoutHand({ duration: 160 });
    ui.showActions(true, { canPass: !!G.lastCombo, canHint: true });
    NET.countdownTip = G.lastCombo ? '轮到你出牌，可以跟牌或不出' : '轮到你领出';
    ui.setTip(NET.countdownTip);
    sfx.select();
  } else {
    NET.myTurn = false;
    ui.showActions(false);
    NET.countdownTip = `${seatName(data.seat)} 正在出牌…`;
    ui.setTip(NET.countdownTip);
  }
  startCountdown(data.deadline, sk, 20);   // 出牌思考 20s，超时服务端自动托管
});

net.on('ddz.played', async ({ seat, cards, pattern, remain, version }) => {
  NET.version = version;
  stopCountdown();
  const d = dispSeat(seat);
  const played = cards.map(cardById);
  if (d === 0) {
    G.seats[0].hand = removeCards(G.seats[0].hand, played);
    G.selected.clear();
    layoutHand({ duration: 260 });
  } else {
    updateAIStack(d);
  }
  ui.setSeat(d, { count: remain });
  await animatePlay(d, played);
  const combo = comboFromPattern(pattern);
  announceCombo(d, combo);
  if (combo.type !== 'bomb' && combo.type !== 'rocket') sfx.play();
  ui.setTip(`${seatName(seat)} 出了 ${comboLabel(combo)}`);
});

net.on('ddz.passed', ({ seat }) => {
  stopCountdown();
  const d = dispSeat(seat);
  ui.bubble(d, '不出');
  sfx.pass();
});

net.on('ddz.settle', (data) => {
  stopCountdown();
  NET.myTurn = false;
  G.awaiting = false;
  G.over = true;
  G.phase = 'over';
  ui.showActions(false);
  ui.showBid(false);
  ui.clearTurn();
  ui.setTip('');

  ui.bubble(dispSeat(data.winner), '走完了！', 'gold');
  sfx.play();

  const rows = data.rows.map((r) => ({
    me: dispSeat(r.seat) === 0,
    avatar: AVATARS_ONLINE[dispSeat(r.seat)],
    name: r.name,
    role: r.role,
    cards: r.handCount,
    delta: r.delta,
  }));
  const myRow = rows[0];
  G.multiplier = Math.max(1, data.multiplier || 1) * (2 ** (data.bombCount || 0));
  ui.setStats({ multiplier: G.multiplier });
  const win = myRow.delta > 0;
  setTimeout(() => {
    if (win) sfx.win(); else sfx.lose();
    ui.showResult({ win, delta: myRow.delta, multiplier: G.multiplier, rows });
  }, 650);
});

/* ---------------- 联机动作 ---------------- */

async function onlinePlay(cards) {
  try {
    await net.request('ddz.play', { cards: cards.map((c) => c.id), seq: NET.version });
  } catch (e) {
    ui.toast(e.msg || '出牌失败');
    sfx.error();
    if (NET.myTurn) ui.showActions(true, { canPass: !!G.lastCombo, canHint: true });
  }
}

async function onlinePass() {
  try {
    await net.request('ddz.pass', { seq: NET.version });
  } catch (e) {
    ui.toast(e.msg || '操作失败');
    sfx.error();
    if (NET.myTurn) ui.showActions(true, { canPass: true, canHint: true });
  }
}

async function onlineBid(call) {
  ui.showBid(false);
  try {
    if (!call) {
      await net.request('ddz.bid', { value: 0 });
      return;
    }
    if (NET.bidCurrent >= 3) {
      ui.toast('已有人叫 3 分');
      return;
    }
    await net.request('ddz.bid', { value: Math.min(3, Math.max(1, NET.bidCurrent + 1)) });
  } catch (e) {
    ui.toast(e.msg || '叫分失败');
    sfx.error();
  }
}

/* ---------------- 开始界面加「联机对战」入口 ---------------- */

{
  const startBtn = document.getElementById('btn-start');
  if (startBtn) {
    const btn = document.createElement('button');
    btn.id = 'btn-online';
    btn.className = 'btn ghost big';
    btn.textContent = '联 机 对 战';
    startBtn.after(btn);
    btn.addEventListener('click', () => {
      ui.showStart(false);
      lobby.showRoomPicker();
      lobby.el.name.focus();
    });
  }
}

window.__DDZ_ONLINE__ = { net, lobby, NET, cardById };
// 调试/自动化测试钩子（只读使用）
window.__ddz = { G };






