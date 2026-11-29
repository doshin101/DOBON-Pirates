import { describe, expect, it } from 'vitest';
import type { Card, Rank, Suit } from '@dobon/core';
import { sortHand } from './sortHand';

const c = (suit: Suit, rank: Rank): Card => ({ suit, rank });

describe('手札の並び(spec 4-5)', () => {
  it('T-32 左からスペード → クラブ → ハート → ダイヤ、各マークの中は左から昇順', () => {
    const sorted = sortHand([c('S', 2), c('D', 9), c('H', 1), c('D', 3), c('C', 13), c('S', 1), c('H', 12)]);
    expect(sorted).toEqual([
      c('S', 1),
      c('S', 2),
      c('C', 13),
      c('H', 1),
      c('H', 12),
      c('D', 3),
      c('D', 9),
    ]);
  });
  it('spec 4-5 の例:♠A ♠8 ♣3 ♥7 ♦2 ♦J', () => {
    const sorted = sortHand([c('D', 11), c('H', 7), c('S', 8), c('C', 3), c('D', 2), c('S', 1)]);
    expect(sorted).toEqual([c('S', 1), c('S', 8), c('C', 3), c('H', 7), c('D', 2), c('D', 11)]);
  });
  it('同じマークの中は、数字が小さい順(A=1 が先、K=13 が最後)', () => {
    const sorted = sortHand([c('H', 13), c('H', 1), c('H', 10), c('H', 2)]);
    expect(sorted.map((card) => card.rank)).toEqual([1, 2, 10, 13]);
  });
  it('元の配列は変えない', () => {
    const hand = [c('S', 2), c('D', 9)];
    sortHand(hand);
    expect(hand).toEqual([c('S', 2), c('D', 9)]);
  });
});
