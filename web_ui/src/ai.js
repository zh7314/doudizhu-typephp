// 简易但够用的斗地主 AI：按“剩余手数”评估出牌收益
import { analyze, beats, generateMoves, removeCards, handStrength } from './rules.js';

function toCounts(cards) {
  const m = new Map();
  for (const c of cards) m.set(c.v, (m.get(c.v) || 0) + 1);
  return m;
}

function dec(m, v, n = 1) {
  const left = (m.get(v) || 0) - n;
  if (left <= 0) m.delete(v);
  else m.set(v, left);
}

function totalCount(m) {
  let t = 0;
  for (const n of m.values()) t += n;
  return t;
}

// 粗略估算“还需要几手才能走完”
function estimateTurns(counts) {
  const c = new Map(counts);
  let turns = 0;
  let guard = 0;

  while (totalCount(c) > 0 && guard++ < 30) {
    // 王炸
    if (c.has(16) && c.has(17)) {
      c.delete(16); c.delete(17);
      turns++;
      continue;
    }
    // 炸弹
    let bomb = null;
    for (const [v, n] of c) if (n === 4) { bomb = v; break; }
    if (bomb !== null) { c.delete(bomb); turns++; continue; }

    // 最长顺子
    let best = null;
    for (let start = 3; start <= 10; start++) {
      let len = 0;
      while (start + len <= 14 && c.has(start + len)) len++;
      if (len >= 5 && (!best || len > best.len)) best = { start, len };
    }
    if (best) {
      for (let v = best.start; v < best.start + best.len; v++) dec(c, v);
      turns++;
      continue;
    }

    // 最长连对
    best = null;
    for (let start = 3; start <= 12; start++) {
      let len = 0;
      while (start + len <= 14 && (c.get(start + len) || 0) >= 2) len++;
      if (len >= 3 && (!best || len > best.len)) best = { start, len };
    }
    if (best) {
      for (let v = best.start; v < best.start + best.len; v++) dec(c, v, 2);
      turns++;
      continue;
    }

    // 飞机
    best = null;
    for (let start = 3; start <= 13; start++) {
      let len = 0;
      while (start + len <= 14 && (c.get(start + len) || 0) >= 3) len++;
      if (len >= 2 && (!best || len > best.len)) best = { start, len };
    }
    if (best) {
      for (let v = best.start; v < best.start + best.len; v++) dec(c, v, 3);
      turns++;
      continue;
    }

    // 三张（尽量带一张）
    let trio = null;
    for (const [v, n] of c) if (n >= 3) { trio = v; break; }
    if (trio !== null) {
      dec(c, trio, 3);
      for (const [v, n] of c) {
        if (v === trio || n === 4) continue;
        dec(c, v, 1);
        break;
      }
      turns++;
      continue;
    }

    // 对子
    let pair = null;
    for (const [v, n] of c) if (n === 2) { pair = v; break; }
    if (pair !== null) { c.delete(pair); turns++; continue; }

    // 单张
    for (const [v] of c) { dec(c, v, 1); break; }
    turns++;
  }
  return Math.max(turns, 1);
}

// 拆牌惩罚：把炸弹/三张/对子拆了要扣分
function breakPenalty(hand, move) {
  const hc = toCounts(hand);
  const mc = toCounts(move);
  let p = 0;
  for (const [v, n] of mc) {
    const orig = hc.get(v) || 0;
    if (orig === 4 && n < 4) p += 5;
    else if (orig === 3 && n < 3) p += 2;
    else if (orig === 2 && n === 1) p += 1;
    else if (orig === 1 && n === 1 && v >= 15) p += 0.4;
  }
  return p;
}

function avgValue(cards) {
  return cards.reduce((a, c) => a + c.v, 0) / cards.length;
}

/** 自由出牌（自己领出） */
export function chooseLead(hand, { enemyMinCards = 17 } = {}) {
  const moves = generateMoves(hand);
  if (!moves.length) return null;

  // 能一次走完直接走
  const win = moves.filter((m) => m.length === hand.length)
    .sort((a, b) => analyze(a).main - analyze(b).main)[0];
  if (win) return win;

  let best = null;
  let bestScore = Infinity;

  for (const m of moves) {
    const combo = analyze(m);
    if (!combo) continue;
    if (combo.type === 'bomb' || combo.type === 'rocket') continue;

    const rest = removeCards(hand, m);
    const turns = estimateTurns(toCounts(rest));
    let score = turns * 10
      + breakPenalty(hand, m) * 2.6
      + avgValue(m) * 0.35
      - m.length * 0.9;

    // 对手只剩一两张时，尽量别送单张
    if (enemyMinCards <= 2) {
      if (combo.type === 'single') score += 8;
      if (combo.type === 'pair') score += 2;
    }
    // 大牌留着控场
    if (avgValue(m) >= 15) score += (avgValue(m) - 14) * 1.2;

    if (score < bestScore) { bestScore = score; best = m; }
  }

  if (best) return best;
  return moves.find((m) => {
    const t = analyze(m).type;
    return t !== 'bomb' && t !== 'rocket';
  }) || moves[0];
}

/** 跟牌 */
export function chooseFollow(hand, lastCombo, { sameTeam = false, enemyMinCards = 17, forceBomb = false } = {}) {
  const moves = generateMoves(hand);
  const cands = moves.filter((m) => beats(analyze(m), lastCombo));
  if (!cands.length) return null;

  // 能走完就走，哪怕是炸弹
  const winNow = cands.find((m) => m.length === hand.length);
  if (winNow) return winNow;

  // 队友出的牌，不抢
  if (sameTeam) return null;

  const enemyDanger = enemyMinCards <= 2;
  const scored = [];

  for (const m of cands) {
    const combo = analyze(m);
    const isBomb = combo.type === 'bomb' || combo.type === 'rocket';
    if (isBomb && !enemyDanger && !forceBomb && hand.length > 5) continue;

    const rest = removeCards(hand, m);
    const score = combo.main * 0.55
      + breakPenalty(hand, m) * 2.2
      + estimateTurns(toCounts(rest)) * 3
      + (isBomb ? 16 : 0);
    scored.push({ m, score });
  }

  if (!scored.length) {
    if (enemyDanger && (forceBomb || hand.length <= 6)) {
      return cands.sort((a, b) => analyze(a).main - analyze(b).main)[0];
    }
    return null;
  }

  scored.sort((a, b) => a.score - b.score);
  return scored[0].m;
}

/** 抢地主判断 */
export function aiBid(hand) {
  return handStrength(hand) >= 5.2;
}

/** 给玩家的提示：返回升序排列的候选 */
export function suggestMoves(hand, lastCombo) {
  const moves = generateMoves(hand).filter((m) => {
    const combo = analyze(m);
    if (!combo) return false;
    return lastCombo ? beats(combo, lastCombo) : true;
  });

  const weight = (m) => {
    const combo = analyze(m);
    const bomb = combo.type === 'bomb' || combo.type === 'rocket';
    return (bomb ? 1000 : 0) + combo.main * 10 - m.length;
  };
  return moves.sort((a, b) => weight(a) - weight(b));
}
