import type { Card, Suit } from '@dobon/core';

/** 左から:スペード → クラブ → ハート → ダイヤ。各マークの中は左から数字の昇順(spec 4-5) */
const SUIT_ORDER: Record<Suit, number> = { S: 0, C: 1, H: 2, D: 3 };

export function sortHand(hand: readonly Card[]): Card[] {
  return [...hand].sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || a.rank - b.rank);
}
