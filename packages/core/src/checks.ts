import { aimButtonTotal, playableCards } from './cards';
import {
  AIM_MAX_TOTAL,
  type Card,
  type Check,
  type GameState,
  type PlayerId,
} from './types';

const OK: Check = { ok: true };
const no = (reason: Extract<Check, { ok: false }>['reason']): Check => ({ ok: false, reason });

/** 次のプレイヤーの最初の操作が、判定待ちで止められている状態か(spec 6-3) */
export function isResolutionPending(state: GameState): boolean {
  return state.phase === 'awaitAction' && state.dobonWindowOpen && state.declarations.length > 0;
}

/** プレイボタンを押せるか(spec 4-3)。カードの中身は見ない */
export function checkPlay(state: GameState, player: PlayerId): Check {
  if (state.phase === 'finished') return no('gameFinished');
  if (state.phase === 'aimWindow') return no('wrongPhase');
  if (player !== state.currentPlayer) return no('notYourTurn');
  if (state.phase === 'accept') return no('wrongPhase');
  if (isResolutionPending(state)) return no('resolutionPending');
  const hand = state.hands[player];
  if (state.phase === 'awaitAction' && hand.length < 2) return no('mustDrawFirst');
  if (playableCards(hand, state.topCard).length === 0) return no('noPlayableCard');
  return OK;
}

/** ドローボタンを押せるか。山札が0枚のときの扱いは applyAction 側(引き分け) */
export function checkDraw(state: GameState, player: PlayerId): Check {
  if (state.phase === 'finished') return no('gameFinished');
  if (state.phase === 'aimWindow') return no('wrongPhase');
  if (player !== state.currentPlayer) return no('notYourTurn');
  if (state.phase === 'afterDraw') return no('alreadyDrew');
  if (state.phase === 'accept') return no('wrongPhase');
  const hand = state.hands[player];
  if (hand.length >= 2 && playableCards(hand, state.topCard).length > 0) {
    return no('hasPlayableCard');
  }
  // 山札が0枚のときは、先に判定してから引き分け(M-6)。ここでは止めない
  if (isResolutionPending(state) && state.stock.length > 0) return no('resolutionPending');
  return OK;
}

/** パスボタンを押せるか。パスはドローの後で、出せるカードがないときだけ */
export function checkPass(state: GameState, player: PlayerId): Check {
  if (state.phase === 'finished') return no('gameFinished');
  if (state.phase === 'aimWindow') return no('wrongPhase');
  if (player !== state.currentPlayer) return no('notYourTurn');
  if (state.phase === 'awaitAction') return no('drawFirst');
  if (state.phase === 'accept') return no('wrongPhase');
  if (playableCards(state.hands[player], state.topCard).length > 0) return no('hasPlayableCard');
  return OK;
}

/**
 * 張りボタンを押せるか(spec 5-1、turn-flow 6節)。
 * 張り受付時間か自分のターンで、**選択していないカードの合計が13以下**のとき。
 * 何も選んでいなければ手札全体の合計。選択は②③のときだけ見る(張り受付時間と④には選択がない)。
 * 仮押しのあとに選択を変えても、仮押しは取り消されない(applyAction 側。ここは「押せるか」だけ)。
 */
export function checkAim(
  state: GameState,
  player: PlayerId,
  selected: Card | null = null,
): Check {
  if (state.phase === 'finished') return no('gameFinished');
  if (state.aiming[player] || state.provisionalAim[player]) return no('alreadyAiming');
  if (state.phase !== 'aimWindow' && player !== state.currentPlayer) return no('notYourTurn');
  const choosing = state.phase === 'awaitAction' || state.phase === 'afterDraw';
  const total = aimButtonTotal(state.hands[player], choosing ? selected : null);
  if (total > AIM_MAX_TOTAL) return no('totalTooHigh');
  return OK;
}

/**
 * ドボンの操作を受け付けるか(M-4)。
 * ここが ok でも、受付の時間外なら「無効」になる(チョンボにはならない)。
 */
export function checkDobon(state: GameState, player: PlayerId): Check {
  if (state.phase === 'finished') return no('gameFinished');
  if (!state.aiming[player]) return no('notAiming');
  if (state.topCardPlayedBy === null) return no('initialCard');
  if (state.topCardPlayedBy === player) return no('ownCard');
  if (state.declarations.includes(player)) return no('alreadyDeclared');
  return OK;
}

export interface TurnOptions {
  readonly play: Check;
  readonly draw: Check;
  readonly pass: Check;
  readonly aim: Check;
  readonly dobon: Check;
  /** いま出せるカード(場札と同じ数字か同じマーク) */
  readonly playableCards: readonly Card[];
}

/** 画面のボタンを、押せるか・押せない理由つきで出すための一覧 */
export function getTurnOptions(
  state: GameState,
  player: PlayerId,
  selected: Card | null = null,
): TurnOptions {
  return {
    play: checkPlay(state, player),
    draw: checkDraw(state, player),
    pass: checkPass(state, player),
    aim: checkAim(state, player, selected),
    dobon: checkDobon(state, player),
    playableCards: playableCards(state.hands[player], state.topCard),
  };
}
