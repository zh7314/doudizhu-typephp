import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDeck, shuffle, analyze, beats, generateMoves, removeCards, handStrength,
} from '../src/rules.js';
import { chooseLead, chooseFollow, aiBid } from '../src/ai.js';

let uid = 1000;
const C = (v, suit = 0) => ({ id: uid++, v, suit: v >= 16 ? null : suit % 4 });
// 用牌值构建一组牌（自动分配不同花色）
function cards(spec) {
  const out = [];
  const used = new Map();
  for (const v of spec) {
    const k = used.get(v) || 0;
    used.set(v, k + 1);
    out.push(C(v, k));
  }
  return out;
}

test('牌堆：54 张且唯一', () => {
  const deck = createDeck();
  assert.equal(deck.length, 54);
  assert.equal(new Set(deck.map((c) => c.id)).size, 54);
  assert.equal(deck.filter((c) => c.v >= 16).length, 2);
});

test('基础牌型', () => {
  assert.equal(analyze(cards([3])).type, 'single');
  assert.equal(analyze(cards([4, 4])).type, 'pair');
  assert.equal(analyze(cards([5, 5, 5])).type, 'trio');
  assert.equal(analyze(cards([6, 6, 6, 6])).type, 'bomb');
  assert.equal(analyze(cards([16, 17])).type, 'rocket');
  assert.equal(analyze(cards([7, 7, 7, 9])).type, 'trio1');
  assert.equal(analyze(cards([7, 7, 7, 9, 9])).type, 'trio2');
});

test('顺子 / 连对', () => {
  assert.equal(analyze(cards([3, 4, 5, 6, 7])).type, 'straight');
  assert.equal(analyze(cards([3, 4, 5, 6])), null);
  assert.equal(analyze(cards([11, 12, 13, 14, 15])), null); // 不能带 2
  assert.equal(analyze(cards([3, 3, 4, 4, 5, 5])).type, 'pairs');
  assert.equal(analyze(cards([3, 3, 4, 4])), null);
});

test('飞机 / 四带二', () => {
  assert.equal(analyze(cards([3, 3, 3, 4, 4, 4])).type, 'plane');
  assert.equal(analyze(cards([3, 3, 3, 4, 4, 4, 9, 10])).type, 'plane1');
  assert.equal(analyze(cards([3, 3, 3, 4, 4, 4, 9, 9, 10, 10])).type, 'plane2');
  assert.equal(analyze(cards([3, 3, 3, 5, 5, 5])), null);
  assert.equal(analyze(cards([8, 8, 8, 8, 3, 4])).type, 'four2');
  assert.equal(analyze(cards([8, 8, 8, 8, 3, 3, 4, 4])).type, 'four22');
  assert.equal(analyze(cards([3, 3, 3, 3, 4, 4, 4, 4])), null);
});

test('大小比较', () => {
  const p1 = analyze(cards([5, 5]));
  const p2 = analyze(cards([6, 6]));
  assert.equal(beats(p2, p1), true);
  assert.equal(beats(p1, p2), false);
  assert.equal(beats(p1, null), true);

  const bomb = analyze(cards([9, 9, 9, 9]));
  assert.equal(beats(bomb, p2), true);
  assert.equal(beats(analyze(cards([3, 4, 5, 6, 7])), bomb), false);

  const rocket = analyze(cards([16, 17]));
  assert.equal(beats(rocket, bomb), true);
  assert.equal(beats(bomb, rocket), false);

  // 不同长度顺子不能比
  assert.equal(beats(analyze(cards([4, 5, 6, 7, 8, 9])), analyze(cards([3, 4, 5, 6, 7]))), false);
});

test('生成的走法全部合法', () => {
  for (let round = 0; round < 60; round++) {
    const deck = shuffle(createDeck());
    const hand = deck.slice(0, 17);
    const moves = generateMoves(hand);
    assert.ok(moves.length > 0);
    for (const m of moves) {
      assert.ok(analyze(m), `非法走法: ${m.map((c) => c.v).join(',')}`);
      const ids = new Set(hand.map((c) => c.id));
      for (const c of m) assert.ok(ids.has(c.id));
    }
  }
});

test('AI 能正常应对', () => {
  const deck = shuffle(createDeck());
  const hand = deck.slice(0, 17);
  const lead = chooseLead(hand, { enemyMinCards: 17 });
  assert.ok(lead && analyze(lead));

  const rest = removeCards(hand, lead);
  const target = analyze(cards([3]));
  const follow = chooseFollow(rest, target, { sameTeam: false, enemyMinCards: 10 });
  if (follow) {
    assert.ok(beats(analyze(follow), target));
    for (const c of follow) assert.ok(rest.some((h) => h.id === c.id));
  }

  // 队友出牌，应尽量不抢
  assert.equal(chooseFollow(rest, target, { sameTeam: true, enemyMinCards: 10 }), null);
});

test('叫地主评分不报错', () => {
  for (const s of [[17, 16, 15, 15], [3, 4, 5, 6, 7, 8]]) {
    const hand = cards(s);
    assert.equal(typeof aiBid(hand), 'boolean');
    assert.ok(handStrength(hand) >= 0);
  }
});
