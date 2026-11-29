import { format, type Messages } from '@dobon/i18n';
import { handTotal, type Card, type GameEvent, type GameResult, type GameState, type PlayerId } from '@dobon/core';
import type { UiReason } from '../game/controls';
import type { Comment, TelopKind } from '../game/GameRunner';

const PLAYER_KEYS = ['you', 'cpu1', 'cpu2', 'cpu3'] as const;

export function playerName(m: Messages, player: PlayerId): string {
  return m.players[PLAYER_KEYS[player]];
}

/** 「♠8」のようなカードの文字 */
export function cardLabel(m: Messages, card: Card): string {
  return `${m.cards.suits[card.suit]}${m.cards.ranks[card.rank]}`;
}

/** 場札の文字。初期札をめくる前(場札がない)は空 */
function topCardLabel(m: Messages, state: GameState): string {
  return state.topCard ? cardLabel(m, state.topCard) : '';
}

export type ButtonKind = 'play' | 'draw' | 'pass' | 'aim';

/** 押せない理由の文字(理由がない・文字がないときは空) */
export function reasonText(m: Messages, code: UiReason | null, button: ButtonKind): string {
  switch (code) {
    case 'notYourTurn':
      return button === 'aim' ? m.reasons.aimOnlyOwnTurn : m.reasons.notYourTurn;
    case 'mustDrawFirst':
    case 'noPlayableCard':
    case 'hasPlayableCard':
    case 'alreadyDrew':
    case 'drawFirst':
    case 'totalTooHigh':
    case 'alreadyAiming':
    case 'resolutionPending':
    case 'selectCard':
    case 'initialCard':
    case 'ownCard':
    case 'dobonClosed':
      return m.reasons[code];
    default:
      return '';
  }
}

/** ログ1行の文字。ログに出さないできごとは null。他の人がドローしたカードは見せない */
export function logText(m: Messages, event: GameEvent): string | null {
  switch (event.type) {
    case 'gameStarted':
      return format(m.log.gameStarted, { name: playerName(m, event.startingPlayer) });
    case 'initialCardRevealed':
      return format(m.log.topCard, { card: cardLabel(m, event.card) });
    case 'played':
      return format(m.log.played, {
        name: playerName(m, event.player),
        card: cardLabel(m, event.card),
      });
    case 'drew':
      return event.player === 0
        ? format(m.log.drewOwn, { name: playerName(m, event.player), card: cardLabel(m, event.card) })
        : format(m.log.drew, { name: playerName(m, event.player) });
    case 'passed':
      return format(m.log.passed, { name: playerName(m, event.player) });
    case 'aimed':
      return format(m.log.aimed, { name: playerName(m, event.player) });
    case 'aimFailed':
      return format(m.log.aimFailed, { name: playerName(m, event.player), total: event.handTotal });
    case 'aimLost':
      return format(m.log.aimLost, { name: playerName(m, event.player) });
    case 'dobonDeclared':
      // 判定までは、誰が宣言したかを他の人に見せない(自分の宣言だけ出す)
      return event.player === 0
        ? format(m.log.dobonDeclaredYou, { name: playerName(m, event.player) })
        : null;
    default:
      return null;
  }
}

/** 終了のログ。盤面(場札・合計)が要るので、状態から作る */
export function endLogText(m: Messages, state: GameState): string | null {
  const result = state.result;
  if (!result) return null;
  switch (result.type) {
    case 'dobon':
      return format(m.log.endedDobon, {
        winner: playerName(m, result.winner),
        loser: playerName(m, result.loser),
        card: topCardLabel(m, state),
        total: handTotal(state.hands[result.winner]),
      });
    case 'foul':
      return format(m.log.endedFoul, { names: joinNames(m, result.losers) });
    case 'noContest':
      return m.log.endedNoContest;
  }
}

export function joinNames(m: Messages, players: readonly PlayerId[]): string {
  return players.map((p) => playerName(m, p)).join(m.result.nameSeparator);
}

/** コメント欄の実況の文字(spec 10節)。自分のことは名前を出さずに言う。自分の手札や合計には触れない */
export function commentText(m: Messages, comment: Comment): string {
  const name = playerName(m, comment.player);
  const you = comment.player === 0;
  const card = comment.card ? cardLabel(m, comment.card) : '';
  switch (comment.kind) {
    case 'initialCard':
      return format(m.live.initialCard, { card });
    case 'played':
      return you ? format(m.live.playedYou, { card }) : format(m.live.played, { name, card });
    case 'drew':
      return you ? m.live.drewYou : format(m.live.drew, { name });
    case 'passed':
      return you ? m.live.passedYou : format(m.live.passed, { name });
    case 'aimed':
      return you ? m.live.aimedYou : format(m.live.aimed, { name });
    case 'aimLost':
      return you ? m.live.aimLostYou : format(m.live.aimLost, { name });
    case 'aimFailed':
      return m.live.aimFailed;
    case 'myTurn':
      return m.live.myTurn;
    case 'stock':
      return format(m.live.stock, { count: comment.count ?? 0 });
    case 'timedOutPlay':
      return format(m.live.timedOutPlay, { card });
    case 'timedOutDraw':
      return m.live.timedOutDraw;
    case 'timedOutPass':
      return m.live.timedOutPass;
  }
}

/** テロップの文字。プレイヤー名は出さない(spec 5-3) */
export function telopText(m: Messages, kind: TelopKind): string {
  return m.telop[kind];
}

export interface ResultTexts {
  readonly title: string;
  readonly detail: string;
}

/** 結果画面(と、「ドボン!」の表示)の文字 */
export function resultTexts(m: Messages, state: GameState, result: GameResult): ResultTexts {
  switch (result.type) {
    case 'dobon':
      return {
        title: m.result.dobon,
        detail: format(m.result.dobonDetail, {
          loser: playerName(m, result.loser),
          card: topCardLabel(m, state),
          winner: playerName(m, result.winner),
          total: handTotal(state.hands[result.winner]),
        }),
      };
    case 'foul':
      return {
        title: m.result.foul,
        detail: format(m.result.foulDetail, { names: joinNames(m, result.losers) }),
      };
    case 'noContest':
      return { title: m.result.noContest, detail: m.result.noContestDetail };
  }
}
