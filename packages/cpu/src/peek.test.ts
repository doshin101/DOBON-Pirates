import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  createRng,
  getPlayerView,
  type Card,
  type GameState,
  type Rank,
  type Rng,
  type Suit,
} from '@dobon/core';
import { cpuPeekProbability, createPeekRng, shouldPeek } from './peek';

const c = (code: string): Card => {
  const named: Record<string, number> = { A: 1, J: 11, Q: 12, K: 13 };
  return { suit: code[0] as Suit, rank: (named[code.slice(1)] ?? Number(code.slice(1))) as Rank };
};
const hand = (...codes: string[]): Card[] => codes.map(c);

/** 場札 H9。0番がプレイして、受付が終わったところ。1番(CPU)は張っていて合計9 */
function state(overrides: Partial<GameState> = {}): GameState {
  return {
    stock: [c('SK'), c('SQ')],
    hands: [hand('C4', 'C5'), hand('C4', 'C5'), hand('C4', 'C5'), hand('C4', 'C5')],
    discard: [c('H9')],
    topCard: c('H9'),
    topCardPlayedBy: 0,
    startingPlayer: 0,
    currentPlayer: 2,
    phase: 'awaitAction',
    aiming: [false, true, false, false],
    provisionalAim: [false, false, false, false],
    aimingAtTurnStart: false,
    dobonWindowOpen: false,
    declarations: [],
    turnCount: 2,
    result: null,
    ...overrides,
  };
}

/** 「次に出す値」が決まっている乱数(確率との比べ方を確かめる用) */
const fixedRng = (value: number): Rng => ({ next: () => value, nextInt: () => 0 });

describe('T-31 CPUの手札の確認の確率', () => {
  const p = DEFAULT_PARAMS;

  it('合計と場札の数字の差が小さいほど、確率が高い', () => {
    const at = (diff: number) => cpuPeekProbability(9 + diff, 9);
    expect(at(0)).toBeGreaterThan(at(1));
    expect(at(1)).toBeGreaterThan(at(2));
    expect(at(2)).toBeGreaterThan(at(3));
    expect(at(3)).toBeGreaterThan(at(4));
  });

  it('式のとおり:基本 + ボーナス × (1 − 差 ÷ 範囲)。同じ数字のとき 0.02 + 0.15 = 0.17', () => {
    expect(cpuPeekProbability(9, 9)).toBeCloseTo(p.CPU_PEEK_BASE_RATE + p.CPU_PEEK_BONUS_RATE, 10);
    expect(cpuPeekProbability(9, 9)).toBeCloseTo(0.17, 10);
    expect(cpuPeekProbability(10, 9)).toBeCloseTo(0.02 + 0.15 * (1 - 1 / 4), 10);
    expect(cpuPeekProbability(7, 9)).toBeCloseTo(0.02 + 0.15 * (1 - 2 / 4), 10);
  });

  it('差が CPU_PEEK_RANGE 以上なら、基本の確率(差が大きくても下がらない)', () => {
    expect(cpuPeekProbability(13, 9)).toBe(p.CPU_PEEK_BASE_RATE); // 差4
    expect(cpuPeekProbability(2, 9)).toBe(p.CPU_PEEK_BASE_RATE); // 差7
    expect(cpuPeekProbability(1, 13)).toBe(p.CPU_PEEK_BASE_RATE); // 差12
  });

  it('パラメータを変えると、確率も変わる(1か所にまとめてある)', () => {
    const custom = { CPU_PEEK_BASE_RATE: 0.1, CPU_PEEK_BONUS_RATE: 0.5, CPU_PEEK_RANGE: 2 };
    expect(cpuPeekProbability(9, 9, custom)).toBeCloseTo(0.6, 10);
    expect(cpuPeekProbability(10, 9, custom)).toBeCloseTo(0.35, 10);
    expect(cpuPeekProbability(11, 9, custom)).toBeCloseTo(0.1, 10);
  });

  it('乱数が確率より小さいときだけ、確認する(確率0.17 のとき 0.16 は確認、0.18 はしない)', () => {
    const view = getPlayerView(state(), 1); // 合計9 = 場札の数字9、受付は終わっている
    expect(shouldPeek(view, fixedRng(0.16))).toBe(true);
    expect(shouldPeek(view, fixedRng(0.18))).toBe(false);
  });

  it('差が大きいときは、基本の確率(0.02)で決まる', () => {
    const far = getPlayerView(state({ hands: [hand('C4'), hand('C1', 'C2'), hand('C4'), hand('C4')] }), 1); // 合計3、差6
    expect(shouldPeek(far, fixedRng(0.019))).toBe(true);
    expect(shouldPeek(far, fixedRng(0.021))).toBe(false);
  });

  it('たくさん試すと、割合が確率に近い(乱数がちゃんと使われている)', () => {
    const near = getPlayerView(state(), 1);
    const rng = createPeekRng(1);
    let hits = 0;
    for (let i = 0; i < 20000; i++) if (shouldPeek(near, rng)) hits++;
    expect(hits / 20000).toBeGreaterThan(0.15);
    expect(hits / 20000).toBeLessThan(0.19);
  });
});

describe('T-31 ドボンできるときは、確認せずにドボンする', () => {
  // 0番が H9 をプレイした直後(受付中)。1番は張っていて合計9 → ドボンできる
  const canDobon = state({ dobonWindowOpen: true, currentPlayer: 1, phase: 'awaitAction' });

  it('受付中で、他の人のカードに合計が一致:確認しない(乱数が必ず確認する値でも)', () => {
    expect(shouldPeek(getPlayerView(canDobon, 1), fixedRng(0))).toBe(false);
    // 手番が別の人でも同じ
    expect(shouldPeek(getPlayerView({ ...canDobon, currentPlayer: 2 }, 1), fixedRng(0))).toBe(false);
  });

  it('その場合は、確認の乱数を使わない(乱数の並びが変わらない)', () => {
    const rng = createPeekRng(5);
    const reference = createPeekRng(5);
    shouldPeek(getPlayerView({ ...canDobon, currentPlayer: 2 }, 1), rng);
    expect(rng.next()).toBe(reference.next());
  });

  it('合計が一致していても、ドボンできない場札なら、確率の式のとおり確認することがある', () => {
    // 受付が終わったカード
    expect(shouldPeek(getPlayerView(state({ currentPlayer: 2 }), 1), fixedRng(0))).toBe(true);
    // 自分がプレイしたカード(受付中でも、自分のカードにはドボンできない)
    const own = state({ dobonWindowOpen: true, topCardPlayedBy: 1, currentPlayer: 2 });
    expect(shouldPeek(getPlayerView(own, 1), fixedRng(0))).toBe(true);
    // 初期札(誰もプレイしていない)
    const initial = state({ topCardPlayedBy: null, currentPlayer: 2 });
    expect(shouldPeek(getPlayerView(initial, 1), fixedRng(0))).toBe(true);
  });

  it('受付中で合計が一致していなければ(ドボンできない)、確率の式のとおり', () => {
    const near = state({
      dobonWindowOpen: true,
      currentPlayer: 2,
      hands: [hand('C4'), hand('C4', 'C6'), hand('C4'), hand('C4')], // 合計10
    });
    expect(shouldPeek(getPlayerView(near, 1), fixedRng(0.01))).toBe(true);
  });
});

describe('確認をしない場面', () => {
  const rng = fixedRng(0); // 確認する値

  it('張っていないCPUは確認しない', () => {
    expect(shouldPeek(getPlayerView(state({ aiming: [false, false, false, false] }), 1), rng)).toBe(false);
  });
  it('自分のターンには確認しない(手札は手元に戻っている)', () => {
    expect(shouldPeek(getPlayerView(state({ currentPlayer: 1 }), 1), rng)).toBe(false);
  });
  it('初期札をめくる前(張り受付時間)と、ゲームが終わったあとは確認しない', () => {
    expect(
      shouldPeek(getPlayerView(state({ phase: 'aimWindow', topCard: null, topCardPlayedBy: null }), 1), rng),
    ).toBe(false);
    expect(shouldPeek(getPlayerView(state({ phase: 'finished' }), 1), rng)).toBe(false);
  });
  it('公開情報(PlayerView)だけで決まる:他の人の手札を変えても、結果は同じ', () => {
    const a = state();
    const b = state({ hands: [hand('SK', 'SQ'), a.hands[1], hand('D1'), hand('D2', 'D3', 'D4')] });
    for (const value of [0.01, 0.1, 0.17, 0.5]) {
      expect(shouldPeek(getPlayerView(a, 1), fixedRng(value))).toBe(shouldPeek(getPlayerView(b, 1), fixedRng(value)));
    }
  });
});

describe('T-33 確認の乱数は、カード選びの乱数とは別', () => {
  it('同じシードなら、同じ並び。ゲームの乱数と同じ並びにはならない', () => {
    const a = createPeekRng(10);
    const b = createPeekRng(10);
    const game = createRng(10);
    const peeks = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(peeks);
    expect(Array.from({ length: 5 }, () => game.next())).not.toEqual(peeks);
  });

  it('確認の判定は、渡した乱数だけを進める(ほかの乱数には触らない)', () => {
    const gameRng = createRng(3);
    const before = createRng(3);
    const peekRng = createPeekRng(3);
    shouldPeek(getPlayerView(state({ currentPlayer: 2 }), 1), peekRng);
    expect(gameRng.next()).toBe(before.next());
  });
});

