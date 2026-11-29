import {
  getTurnOptions,
  isPlayable,
  sameCard,
  type ActionErrorCode,
  type Card,
  type Check,
} from '@dobon/core';
import { HUMAN, type Snapshot } from './GameRunner';

/** 押せない理由。core の理由に、画面だけの理由(カードを選んでいない、ドボン受付の時間外)を足したもの */
export type UiReason = ActionErrorCode | 'selectCard' | 'dobonClosed';

/** ボタン1つの状態。押せないときは、理由を持つ(タップされたときだけ画面に出す。spec 4-3) */
export interface ButtonState {
  readonly enabled: boolean;
  readonly reason: UiReason | null;
}

/**
 * 手札のカード1枚の状態(spec 4-4)
 * - selected:選んでいる(持ち上げる)
 * - selectable:選べる
 * - unplayable:そもそも出せない(暗くする)
 * - blocked:他のカードを選んだので、今は選べない(薄く点線)
 */
export type CardState = 'selected' | 'selectable' | 'unplayable' | 'blocked';

/**
 * メインボタン(張り / ドボン)の状態(wireframe.html の下の表)
 * - aim:「張り」。押せないときは理由つき
 * - aimReserved:「張り(予約中)」。取り消せない
 * - dobon:張っているとき。mode が
 *   ready=受付中で他の人のカード(上フリックで宣言できる)/ closed=受付の時間外(フリックしても無効)/
 *   notTarget=初期札か自分のカード(受け付けない)/ judging=宣言ずみ(判定待ち)
 */
export type MainState =
  | { readonly kind: 'aim'; readonly enabled: boolean; readonly reason: ActionErrorCode | null }
  | { readonly kind: 'aimReserved' }
  | {
      readonly kind: 'dobon';
      readonly mode: 'ready' | 'closed' | 'notTarget' | 'judging';
      /** 押せない理由(ready 以外のとき。タップされたときだけ出す。spec 6-2) */
      readonly reason: UiReason | null;
    };

export interface HumanControls {
  readonly canAct: boolean;
  readonly play: ButtonState;
  readonly draw: ButtonState;
  readonly pass: ButtonState;
  readonly main: MainState;
  readonly cardStates: readonly CardState[];
}

const fromCheck = (check: Check): ButtonState =>
  check.ok ? { enabled: true, reason: null } : { enabled: false, reason: check.reason };

/**
 * 画面のボタンとカードの状態を決める。
 * 人間が操作できるのは、自分のターンの②③(stage が action)のときだけ。
 * `hand` は画面に出している並び順の手札、`selected` は選んでいるカード。
 */
export function getHumanControls(
  snapshot: Snapshot,
  hand: readonly Card[],
  selected: Card | null,
): HumanControls {
  const { state, stage } = snapshot;
  const myTurn = state.currentPlayer === HUMAN && state.phase !== 'finished';
  const canAct = myTurn && stage === 'action';
  // 選んでいるカード(手札にあるものだけ。自分が操作できるときだけ)
  const holding = canAct && selected !== null && hand.some((c) => sameCard(c, selected)) ? selected : null;
  // 張りボタンが押せるかは、選択していないカードの合計で決まる(spec 5-1)
  const options = getTurnOptions(state, HUMAN, holding);

  // 自分のターンでも①(表示中)や④の間は押せないが、理由は出さない(すぐ変わるため)。
  // 自分のターンでないときは、core が返す理由(自分の番ではありません)を出す。
  // 猶予の間(判定待ち)は、理由は「判定中」
  const gate = (check: Check): ButtonState => {
    if (stage === 'grace') {
      return { enabled: false, reason: myTurn ? 'resolutionPending' : check.ok ? null : check.reason };
    }
    if (canAct) return fromCheck(check);
    return { enabled: false, reason: myTurn || check.ok ? null : check.reason };
  };

  const playCheck = options.play;
  // プレイは、出せるカードを1枚選んでいるときだけ押せる(選んでいないときは理由なし)
  const play: ButtonState = gate(playCheck);
  const playNow: ButtonState =
    canAct && play.enabled && !holding ? { enabled: false, reason: 'selectCard' } : play;

  const cardStates = hand.map((card): CardState => {
    if (!canAct || !playCheck.ok || !state.topCard || !isPlayable(card, state.topCard)) return 'unplayable';
    if (holding) return sameCard(card, holding) ? 'selected' : 'blocked';
    return 'selectable';
  });

  return {
    canAct,
    play: playNow,
    draw: gate(options.draw),
    pass: gate(options.pass),
    main: getMainState(snapshot, options.aim, options.dobon, myTurn),
    cardStates,
  };
}

function getMainState(snapshot: Snapshot, aimCheck: Check, dobonCheck: Check, myTurn: boolean): MainState {
  const { state, stage } = snapshot;
  const over = stage === 'flash' || stage === 'ended' || state.phase === 'finished';

  if (state.aiming[HUMAN]) {
    if (state.declarations.includes(HUMAN) && !over) return { kind: 'dobon', mode: 'judging', reason: 'resolutionPending' };
    if (over) return { kind: 'dobon', mode: 'closed', reason: 'dobonClosed' };
    if (!dobonCheck.ok) return { kind: 'dobon', mode: 'notTarget', reason: dobonCheck.reason }; // 初期札 / 自分のカード
    return state.dobonWindowOpen
      ? { kind: 'dobon', mode: 'ready', reason: null }
      : { kind: 'dobon', mode: 'closed', reason: 'dobonClosed' };
  }
  if (state.provisionalAim[HUMAN]) return { kind: 'aimReserved' };

  // 張れるのは、開始時の受付中と、自分のターンの②③④(①は表示だけ)
  const canAimNow = stage === 'aimWindow' || (myTurn && (stage === 'action' || stage === 'accept'));
  if (!canAimNow) {
    return { kind: 'aim', enabled: false, reason: myTurn || over || stage === 'grace' ? null : 'notYourTurn' };
  }
  return aimCheck.ok
    ? { kind: 'aim', enabled: true, reason: null }
    : { kind: 'aim', enabled: false, reason: aimCheck.reason };
}
