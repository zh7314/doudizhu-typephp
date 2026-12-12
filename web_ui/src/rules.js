// 斗地主规则引擎：牌型判定 / 大小比较 / 合法出牌枚举
// 牌值 v：3..10 -> 3..10，J=11，Q=12，K=13，A=14，2=15，小王=16，大王=17

export const SUITS = ['♠', '♥', '♣', '♦'];

export const RANK_TEXT = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

export const TYPE_NAME = {
  single: '单张', pair: '对子', trio: '三张',
  trio1: '三带一', trio2: '三带二',
  straight: '顺子', pairs: '连对',
  plane: '飞机', plane1: '飞机带单', plane2: '飞机带对',
  four2: '四带二', four22: '四带两对',
  bomb: '炸弹', rocket: '王炸',
};

export function createDeck() {
  const deck = [];
  let id = 0;
  for (let v = 3; v <= 15; v++) {
    for (let s = 0; s < 4; s++) deck.push({ id: id++, v, suit: s });
  }
  deck.push({ id: id++, v: 16, suit: null });
  deck.push({ id: id++, v: 17, suit: null });
  return deck;
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sortHand(cards) {
  return cards.slice().sort((a, b) => a.v - b.v || (a.suit ?? -1) - (b.suit ?? -1));
}

export function removeCards(hand, cards) {
  const ids = new Set(cards.map((c) => c.id));
  return hand.filter((c) => !ids.has(c.id));
}

function isConsecutive(vals) {
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] !== vals[i - 1] + 1) return false;
  }
  return true;
}

// 飞机检测：返回 {type, main, len} 或 null
function detectPlane(entries, n) {
  const tripleVals = entries
    .filter(([v, c]) => c >= 3 && v <= 14)
    .map(([v]) => v)
    .sort((a, b) => a - b);

  let i = 0;
  while (i < tripleVals.length) {
    let j = i;
    while (j + 1 < tripleVals.length && tripleVals[j + 1] === tripleVals[j] + 1) j++;
    const run = tripleVals.slice(i, j + 1);

    for (let k = 2; k <= run.length; k++) {
      for (let s = 0; s + k <= run.length; s++) {
        const seq = run.slice(s, s + k);
        const remCount = n - 3 * k;
        if (remCount < 0) continue;

        let ok = true;
        const rem = new Map();
        for (const [v, c] of entries) {
          if (seq.includes(v)) {
            // 不允许拆炸弹当飞机的三张
            if (c > 3) { ok = false; break; }
          } else {
            rem.set(v, c);
          }
        }
        if (!ok) continue;

        const remTotal = [...rem.values()].reduce((a, b) => a + b, 0);
        if (remCount === 0) return { type: 'plane', main: seq[k - 1], len: k };
        if (remTotal !== remCount) continue;

        const remCounts = [...rem.values()];
        if (remCount === k) {
          // 飞机带单：每个点数最多 2 张，且不能同时当双王拆
          if (rem.has(16) && rem.has(17)) continue;
          if (remCounts.some((c) => c > 2)) continue;
          return { type: 'plane1', main: seq[k - 1], len: k };
        }
        if (remCount === 2 * k) {
          if (remCounts.every((c) => c === 2)) return { type: 'plane2', main: seq[k - 1], len: k };
        }
      }
    }
    i = j + 1;
  }
  return null;
}

/**
 * 判定牌型。返回 {type, main, len, size} 或 null
 * main 用于同类型比较（顺子/连对/飞机的 len 也参与比较）
 */
export function analyze(cards) {
  const n = cards.length;
  if (!n) return null;

  const cnt = new Map();
  for (const c of cards) cnt.set(c.v, (cnt.get(c.v) || 0) + 1);

  const entries = [...cnt.entries()].sort((a, b) => a[0] - b[0]);
  const vals = entries.map((e) => e[0]);
  const counts = entries.map((e) => e[1]);
  const uniq = vals.length;
  const maxV = vals[uniq - 1];
  const consec = isConsecutive(vals);
  const mk = (type, main, len) => ({ type, main, len, size: n });

  // 王炸
  if (n === 2 && uniq === 2 && vals[0] === 16 && vals[1] === 17) return mk('rocket', 100, 1);

  if (uniq === 1) {
    if (n === 1) return mk('single', vals[0], 1);
    if (n === 2) return mk('pair', vals[0], 1);
    if (n === 3) return mk('trio', vals[0], 1);
    if (n === 4) return mk('bomb', vals[0], 1);
    return null;
  }

  // 三带一
  if (n === 4 && counts.includes(3)) return mk('trio1', vals[counts.indexOf(3)], 1);
  // 三带二
  if (n === 5 && counts.includes(3) && counts.includes(2)) {
    return mk('trio2', vals[counts.indexOf(3)], 1);
  }
  // 顺子（至少 5 张，不含 2 和王）
  if (n >= 5 && uniq === n && consec && maxV <= 14) return mk('straight', maxV, n);
  // 连对（至少 3 对）
  if (n >= 6 && n % 2 === 0 && counts.every((c) => c === 2) && consec && maxV <= 14) {
    return mk('pairs', maxV, n / 2);
  }
  // 四带二（两张单牌）
  if (n === 6) {
    const four = entries.find((e) => e[1] === 4);
    if (four) return mk('four2', four[0], 1);
  }
  // 四带两对
  if (n === 8) {
    const four = entries.find((e) => e[1] === 4);
    const rest = entries.filter((e) => e[1] !== 4);
    if (four && rest.length === 2 && rest.every((e) => e[1] === 2)) {
      return mk('four22', four[0], 1);
    }
  }

  const plane = detectPlane(entries, n);
  if (plane) return mk(plane.type, plane.main, plane.len);

  return null;
}

// a 能否压过 b（b 为 null 表示自由出牌）
export function beats(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.type === 'rocket') return b.type !== 'rocket';
  if (b.type === 'rocket') return false;

  const aBomb = a.type === 'bomb';
  const bBomb = b.type === 'bomb';
  if (aBomb !== bBomb) return aBomb;
  if (a.type !== b.type || a.len !== b.len) return false;
  return a.main > b.main;
}

export function comboLabel(combo) {
  if (!combo) return '';
  return TYPE_NAME[combo.type] || '';
}

// ---------- 合法出牌枚举（AI 与提示共用） ----------

function groupByValue(hand) {
  const byVal = new Map();
  for (const c of hand) {
    if (!byVal.has(c.v)) byVal.set(c.v, []);
    byVal.get(c.v).push(c);
  }
  return byVal;
}

function pickLowest(vals, byVal, exclude, need, perMax, allowJokers = true) {
  const out = [];
  for (const v of vals) {
    if (exclude.has(v)) continue;
    if (!allowJokers && v >= 16) continue;
    const avail = Math.min(byVal.get(v).length, perMax);
    for (let i = 0; i < avail && out.length < need; i++) out.push(byVal.get(v)[i]);
    if (out.length >= need) break;
  }
  return out.length === need ? out : null;
}

function allPairs(cards) {
  const cnt = new Map();
  for (const c of cards) cnt.set(c.v, (cnt.get(c.v) || 0) + 1);
  return [...cnt.values()].every((n) => n === 2);
}

export function generateMoves(hand) {
  const byVal = groupByValue(hand);
  const vals = [...byVal.keys()].sort((a, b) => a - b);
  const moves = [];
  const seen = new Set();
  const push = (cards) => {
    if (!cards || !cards.length) return;
    if (!analyze(cards)) return;
    const key = cards.map((c) => c.id).sort((a, b) => a - b).join(',');
    if (seen.has(key)) return;
    seen.add(key);
    moves.push(cards);
  };

  // 单张 / 对子 / 三张
  for (const v of vals) {
    const cs = byVal.get(v);
    push([cs[0]]);
    if (cs.length >= 2) push(cs.slice(0, 2));
    if (cs.length >= 3) {
      const trio = cs.slice(0, 3);
      push(trio);

      let wing1 = pickLowest(vals, byVal, new Set([v]), 1, 1);
      if (!wing1) wing1 = pickLowest(vals, byVal, new Set([v]), 1, 2);
      if (wing1) push([...trio, ...wing1]);

      const wing2 = pickLowest(vals, byVal, new Set([v]), 2, 2);
      if (wing2 && allPairs(wing2)) push([...trio, ...wing2]);
    }
  }

  // 顺子
  for (let len = 5; len <= 12; len++) {
    for (let start = 3; start + len - 1 <= 14; start++) {
      const cards = [];
      let ok = true;
      for (let v = start; v < start + len; v++) {
        if (!byVal.has(v)) { ok = false; break; }
        cards.push(byVal.get(v)[0]);
      }
      if (ok) push(cards);
    }
  }

  // 连对
  for (let len = 3; len <= 10; len++) {
    for (let start = 3; start + len - 1 <= 14; start++) {
      const cards = [];
      let ok = true;
      for (let v = start; v < start + len; v++) {
        if (!byVal.has(v) || byVal.get(v).length < 2) { ok = false; break; }
        cards.push(...byVal.get(v).slice(0, 2));
      }
      if (ok) push(cards);
    }
  }

  // 飞机（含带单 / 带对）
  const tripleVals = vals.filter((v) => v <= 14 && byVal.get(v).length >= 3);
  let i = 0;
  while (i < tripleVals.length) {
    let j = i;
    while (j + 1 < tripleVals.length && tripleVals[j + 1] === tripleVals[j] + 1) j++;
    const run = tripleVals.slice(i, j + 1);

    for (let k = 2; k <= run.length; k++) {
      for (let s = 0; s + k <= run.length; s++) {
        const seq = run.slice(s, s + k);
        const base = seq.flatMap((v) => byVal.get(v).slice(0, 3));
        push(base);

        const wing1 = pickLowest(vals, byVal, new Set(seq), k, 1);
        if (wing1) push([...base, ...wing1]);

        const wing2 = pickLowest(vals, byVal, new Set(seq), 2 * k, 2);
        if (wing2 && allPairs(wing2)) push([...base, ...wing2]);
      }
    }
    i = j + 1;
  }

  // 四带二 / 四带两对
  for (const v of vals) {
    if (byVal.get(v).length !== 4) continue;
    const four = byVal.get(v);
    let s2 = pickLowest(vals, byVal, new Set([v]), 2, 1);
    if (!s2) s2 = pickLowest(vals, byVal, new Set([v]), 2, 2);
    if (s2) push([...four, ...s2]);

    const p2 = pickLowest(vals, byVal, new Set([v]), 4, 2);
    if (p2 && allPairs(p2)) push([...four, ...p2]);
  }

  // 炸弹 / 王炸
  for (const v of vals) {
    if (byVal.get(v).length === 4) push(byVal.get(v).slice(0, 4));
  }
  if (byVal.has(16) && byVal.has(17)) push([byVal.get(16)[0], byVal.get(17)[0]]);

  return moves;
}

// 手牌结构评分（用于抢地主 / AI 决策）
export function handStrength(hand) {
  const cnt = new Map();
  for (const c of hand) cnt.set(c.v, (cnt.get(c.v) || 0) + 1);
  let s = 0;
  if (cnt.has(17)) s += 4.2;
  if (cnt.has(16)) s += 2.8;
  s += Math.max(0, (cnt.get(15) || 0) - 0) * 1.5;
  s += (cnt.get(14) || 0) * 0.7;
  s += (cnt.get(13) || 0) * 0.35;
  for (const n of cnt.values()) if (n === 4) s += 4.5;
  // 顺子潜力
  for (let start = 3; start <= 10; start++) {
    let len = 0;
    while (start + len <= 14 && cnt.has(start + len)) len++;
    if (len >= 5) s += 0.8;
  }
  return s;
}
