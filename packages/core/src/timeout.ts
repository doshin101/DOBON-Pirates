import { playableCards } from './cards';
import type { Card, GameState, PlayerId, Suit, TimeoutKind } from './types';

/** 同じ数字のとき、強制プレイで先に選ばれるマーク:スペード > ハート > ダイヤ > クラブ(turn-flow 5節) */
const FORCED_SUIT_PRIORITY: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };

/**
 * 強制プレイで出すカードを選ぶ(turn-flow 5節)。`playable` は、いま出せるカード。
 * 1. 選択中のカード(出せるカードのときだけ。選べるのは出せるカードだけなので、ふつうは必ず出せる)
 * 2. ジョーカー(ミニマムにはない)
 * 3. 数字が大きいカード
 * 4. 同じ数字なら、スペード > ハート > ダイヤ > クラブ
 * 出せるカードがなければ null。
 */
export function chooseForcedPlayCard(
  playable: readonly Card[],
  selected: Card | null = null,
): Card | null {
  if (playable.length === 0) return null;
  if (selected) {
    const chosen = playable.find((c) => c.suit === selected.suit && c.rank === selected.rank);
    if (chosen) return chosen;
  }
  return playable.reduce((best, card) =>
    card.rank > best.rank ||
    (card.rank === best.rank && FORCED_SUIT_PRIORITY[card.suit] < FORCED_SUIT_PRIORITY[best.suit])
      ? card
      : best,
  );
}

/** 時間切れの自動の操作(turn-flow 5節の表)。②③以外では null */
export type TimeoutPlan =
  | { readonly kind: 'forcedPlay'; readonly card: Card }
  | { readonly kind: 'autoDraw' }
  | { readonly kind: 'autoPass' };

export function planTimeout(
  state: GameState,
  player: PlayerId,
  selected: Card | null = null,
): TimeoutPlan | null {
  if (state.phase !== 'awaitAction' && state.phase !== 'afterDraw') return null;
  if (player !== state.currentPlayer) return null;
  const hand = state.hands[player];
  const playable = playableCards(hand, state.topCard);
  if (state.phase === 'awaitAction') {
    // ②:手札が2枚以上で出せるカードがあれば強制プレイ。なければ(手札1枚のときも)自動でドロー
    const card = hand.length >= 2 ? chooseForcedPlayCard(playable, selected) : null;
    return card ? { kind: 'forcedPlay', card } : { kind: 'autoDraw' };
  }
  // ③:出せるカードがあれば強制プレイ、なければ自動でパス
  const card = chooseForcedPlayCard(playable, selected);
  return card ? { kind: 'forcedPlay', card } : { kind: 'autoPass' };
}

export type { TimeoutKind };
