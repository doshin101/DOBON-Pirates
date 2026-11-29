import type { Card, Rank, Suit } from './types';

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

/** 52枚のトランプ(ジョーカーなし)を、決まった順で作る */
export function createDeck(): Card[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })));
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

/** 手札の合計(handTotal) */
export function handTotal(hand: readonly Card[]): number {
  return hand.reduce((sum, card) => sum + card.rank, 0);
}

/** 出せるカード = 場札と同じ数字か同じマーク */
export function isPlayable(card: Card, topCard: Card): boolean {
  return card.rank === topCard.rank || card.suit === topCard.suit;
}

/** 場札がまだないとき(初期札をめくる前)は、出せるカードもない */
export function playableCards(hand: readonly Card[], topCard: Card | null): Card[] {
  if (topCard === null) return [];
  return hand.filter((card) => isPlayable(card, topCard));
}

/**
 * 張りボタンが押せるかを決める合計(spec 5-1):**選択していないカードの合計**。
 * 何も選んでいなければ、手札全体の合計。選んでいるカードが手札にないときも、全体の合計。
 */
export function aimButtonTotal(hand: readonly Card[], selected: Card | null | undefined): number {
  if (!selected) return handTotal(hand);
  const index = hand.findIndex((card) => sameCard(card, selected));
  if (index < 0) return handTotal(hand);
  return handTotal(hand) - (hand[index] as Card).rank;
}
