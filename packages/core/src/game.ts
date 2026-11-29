import { createDeck, handTotal, isPlayable, sameCard } from './cards';
import { planTimeout } from './timeout';
import {
  checkAim,
  checkDobon,
  checkDraw,
  checkPass,
  checkPlay,
} from './checks';
import { shuffle, type Rng } from './rng';
import {
  AIM_MAX_TOTAL,
  PLAYER_COUNT,
  START_HAND_SIZE,
  nextPlayer,
  setQuad,
  type Action,
  type ActionErrorCode,
  type ApplyResult,
  type Card,
  type GameEvent,
  type GameResult,
  type GameState,
  type PlayerId,
  type Quad,
} from './types';

/**
 * ゲームを始める(配る)。
 * 親を決めて、シャッフルし、親から時計回りに3枚ずつ配る。**初期札はまだめくらない**(山札は40枚)。
 * 初期札になるのは、配り終えたあとの山札の一番上(① ミニマム版と同じカード。T-34)。
 * めくるのは、張り受付時間が終わったとき(endAimWindow)。
 * 乱数は外から渡す(同じシードの乱数なら、同じ配りになる。使い方は ① と同じ)。
 */
export function createGame(rng: Rng): { state: GameState; events: GameEvent[] } {
  const deck = shuffle(createDeck(), rng);
  const startingPlayer = rng.nextInt(PLAYER_COUNT) as PlayerId;

  const dealt: Card[][] = [[], [], [], []];
  let position = 0;
  for (let k = 0; k < PLAYER_COUNT; k++) {
    const player = (startingPlayer + k) % PLAYER_COUNT;
    dealt[player] = deck.slice(position, position + START_HAND_SIZE);
    position += START_HAND_SIZE;
  }

  const state: GameState = {
    stock: deck.slice(position),
    hands: dealt as unknown as Quad<readonly Card[]>,
    discard: [],
    topCard: null,
    topCardPlayedBy: null,
    startingPlayer,
    currentPlayer: startingPlayer,
    phase: 'aimWindow',
    aiming: [false, false, false, false],
    provisionalAim: [false, false, false, false],
    aimingAtTurnStart: false,
    dobonWindowOpen: false,
    declarations: [],
    turnCount: 0,
    result: null,
  };
  return { state, events: [{ type: 'gameStarted', startingPlayer }] };
}

/**
 * 今の状態 + 操作 → 新しい状態 + 起きたこと。
 * 元の状態は書き換えない。受け付けられない操作は、状態をそのままにして理由を返す。
 */
export function applyAction(state: GameState, action: Action): ApplyResult {
  switch (action.type) {
    case 'aim':
      return applyAim(state, action.player, action.selected ?? null);
    case 'play':
      return applyPlay(state, action.player, action.card);
    case 'draw':
      return applyDraw(state, action.player);
    case 'pass':
      return applyPass(state, action.player);
    case 'timeout':
      return applyTimeout(state, action.player, action.selected ?? null);
    case 'dobon':
      return applyDobon(state, action.player);
    case 'endAimWindow':
      return applyEndAimWindow(state);
    case 'endTurn':
      return applyEndTurn(state);
    case 'resolve':
      return applyResolve(state);
  }
}

// ---- 結果の作り方 ----

function fail(state: GameState, error: ActionErrorCode): ApplyResult {
  return { ok: false, state, error };
}

function succeed(state: GameState, events: readonly GameEvent[]): ApplyResult {
  return { ok: true, state, events };
}

function removeCard(hand: readonly Card[], card: Card): Card[] {
  const index = hand.findIndex((c) => sameCard(c, card));
  return [...hand.slice(0, index), ...hand.slice(index + 1)];
}

/** ゲームを終わらせる */
function finish(state: GameState, result: GameResult, events: GameEvent[]): GameState {
  events.push({ type: 'gameEnded', result });
  return { ...state, phase: 'finished', dobonWindowOpen: false, result };
}

/** ドボン受付を閉じる(次のプレイヤーの最初の操作が実行されたとき) */
function closeWindow(state: GameState, events: GameEvent[]): GameState {
  if (!state.dobonWindowOpen) return state;
  events.push({ type: 'dobonWindowClosed' });
  return { ...state, dobonWindowOpen: false };
}

/**
 * 操作完了(プレイまたはパス)の時点の、張りの決着(M-3)。
 * - 仮押しがあれば、合計13以下で確定、14以上で失敗
 * - 張っていて、合計14以上なら、自動解除
 */
function completeAction(state: GameState, player: PlayerId, events: GameEvent[]): GameState {
  const total = handTotal(state.hands[player]);
  if (state.provisionalAim[player]) {
    const provisionalAim = setQuad(state.provisionalAim, player, false);
    if (total <= AIM_MAX_TOTAL) {
      events.push({ type: 'aimed', player, source: 'provisional' });
      return { ...state, provisionalAim, aiming: setQuad(state.aiming, player, true) };
    }
    events.push({ type: 'aimFailed', player, handTotal: total });
    return { ...state, provisionalAim };
  }
  if (state.aiming[player] && total > AIM_MAX_TOTAL) {
    events.push({ type: 'aimLost', player, handTotal: total });
    return { ...state, aiming: setQuad(state.aiming, player, false) };
  }
  return state;
}

/**
 * ドボン・チョンボの判定(M-4・M-5)。
 * 有効なドボン(張っていて、合計 = 場札の数字)があれば、プレイした人から時計回りで
 * 次のターンに近い人が勝者、プレイした人が敗者。なければ、宣言した全員がチョンボで敗者。
 */
function judge(state: GameState): GameResult | null {
  const playedBy = state.topCardPlayedBy;
  const top = state.topCard;
  if (playedBy === null || top === null || state.declarations.length === 0) return null;
  const valid = state.declarations.filter(
    (p) => state.aiming[p] && handTotal(state.hands[p]) === top.rank,
  );
  if (valid.length > 0) {
    const distance = (p: PlayerId): number => (p - playedBy + PLAYER_COUNT) % PLAYER_COUNT;
    const winner = valid.reduce((best, p) => (distance(p) < distance(best) ? p : best));
    return { type: 'dobon', winner, loser: playedBy };
  }
  return { type: 'foul', losers: [...state.declarations] };
}

// ---- 操作ごとの処理 ----

function applyAim(state: GameState, player: PlayerId, selected: Card | null): ApplyResult {
  const check = checkAim(state, player, selected);
  if (!check.ok) return fail(state, check.reason);

  if (state.phase === 'aimWindow') {
    // 初張り:押した時点の合計で確定
    return succeed({ ...state, aiming: setQuad(state.aiming, player, true) }, [
      { type: 'aimed', player, source: 'first' },
    ]);
  }
  if (state.phase === 'accept') {
    // ④:押した時点の合計で確定
    return succeed({ ...state, aiming: setQuad(state.aiming, player, true) }, [
      { type: 'aimed', player, source: 'immediate' },
    ]);
  }
  // ②③:仮押し(確定は操作完了の時点)。押したあとは取り消せない:選択を変えても、ここで決めた
  // 仮押しは残り、確定か失敗かは操作完了の時点の合計で決まる(completeAction)
  return succeed({ ...state, provisionalAim: setQuad(state.provisionalAim, player, true) }, [
    { type: 'aimPressed', player },
  ]);
}

function applyPlay(state: GameState, player: PlayerId, card: Card): ApplyResult {
  const check = checkPlay(state, player);
  if (!check.ok) return fail(state, check.reason);
  const hand = state.hands[player];
  if (!hand.some((c) => sameCard(c, card))) return fail(state, 'cardNotInHand');
  if (state.topCard === null || !isPlayable(card, state.topCard)) return fail(state, 'cardNotPlayable');

  const events: GameEvent[] = [];
  // 前のカードの受付は、この最初の操作で閉じる
  let next = closeWindow(state, events);
  next = {
    ...next,
    hands: setQuad(next.hands, player, removeCard(hand, card)),
    discard: [...next.discard, card],
    topCard: card,
    topCardPlayedBy: player,
    phase: 'accept',
    // 新しい場札の受付が始まる(場札1枚につき1回)
    dobonWindowOpen: true,
    declarations: [],
  };
  events.push({ type: 'played', player, card });
  next = completeAction(next, player, events);
  events.push({ type: 'dobonWindowOpened', card, playedBy: player });
  return succeed(next, events);
}

function applyDraw(state: GameState, player: PlayerId): ApplyResult {
  const check = checkDraw(state, player);
  if (!check.ok) return fail(state, check.reason);

  const events: GameEvent[] = [];

  // 山札が0枚:ドローが必要なのにできない。先に判定し、成立しなければ引き分け(M-6)
  if (state.stock.length === 0) {
    const resolved = judge(state);
    if (resolved) {
      return succeed(finish(closeWindow(state, events), resolved, events), events);
    }
    return succeed(finish(closeWindow(state, events), { type: 'noContest' }, events), events);
  }

  const drawn = state.stock[0] as Card;
  let next = closeWindow(state, events);
  next = {
    ...next,
    stock: next.stock.slice(1),
    hands: setQuad(next.hands, player, [...next.hands[player], drawn]),
    phase: 'afterDraw',
  };
  events.push({ type: 'drew', player, card: drawn });
  return succeed(next, events);
}

function applyPass(state: GameState, player: PlayerId): ApplyResult {
  const check = checkPass(state, player);
  if (!check.ok) return fail(state, check.reason);

  const events: GameEvent[] = [{ type: 'passed', player }];
  // パスでは場札が変わらないので、受付は始まらない(ドロー時に閉じ済み)
  let next: GameState = { ...state, phase: 'accept' };
  next = completeAction(next, player, events);
  return succeed(next, events);
}

/**
 * 時間切れ(turn-flow 5節)。自動の操作は、人間が操作したときと同じ扱い
 * (受付が閉じる、仮押しは操作完了の時点で決まる、など)。
 * 自動ドローで山札がないときは、applyDraw が引き分けの処理(先に判定)を行う。
 */
function applyTimeout(state: GameState, player: PlayerId, selected: Card | null): ApplyResult {
  if (state.phase === 'finished') return fail(state, 'gameFinished');
  if (state.phase === 'aimWindow' || state.phase === 'accept') return fail(state, 'wrongPhase');
  if (player !== state.currentPlayer) return fail(state, 'notYourTurn');
  const plan = planTimeout(state, player, selected);
  if (!plan) return fail(state, 'wrongPhase');

  const inner =
    plan.kind === 'forcedPlay'
      ? applyPlay(state, player, plan.card)
      : plan.kind === 'autoDraw'
        ? applyDraw(state, player)
        : applyPass(state, player);
  if (!inner.ok) return inner;
  return succeed(inner.state, [{ type: 'timedOut', player, kind: plan.kind }, ...inner.events]);
}

function applyDobon(state: GameState, player: PlayerId): ApplyResult {
  const check = checkDobon(state, player);
  if (!check.ok) return fail(state, check.reason);

  // 受付の時間外:操作はできるが無効(ノーカウント。チョンボにもならない)
  if (!state.dobonWindowOpen) return succeed(state, [{ type: 'dobonVoid', player }]);

  return succeed({ ...state, declarations: [...state.declarations, player] }, [
    { type: 'dobonDeclared', player },
  ]);
}

/**
 * 張り受付時間が終わった。山札の一番上をめくって初期札にして(山札は39枚になる)、
 * 親のターンを始める。以後、初張りはできない(phase が aimWindow でなくなる)。
 * 初期札をめくってから親のターンが始まるまでの間(INITIAL_CARD_PAUSE_MS)は、画面側の時間の扱い。
 */
function applyEndAimWindow(state: GameState): ApplyResult {
  if (state.phase !== 'aimWindow') return fail(state, 'wrongPhase');
  const initialCard = state.stock[0] as Card;
  const player = state.currentPlayer;
  return succeed(
    {
      ...state,
      stock: state.stock.slice(1),
      discard: [initialCard],
      topCard: initialCard,
      topCardPlayedBy: null,
      phase: 'awaitAction',
      aimingAtTurnStart: state.aiming[player],
      turnCount: 1,
    },
    [
      { type: 'aimWindowEnded' },
      { type: 'initialCardRevealed', card: initialCard },
      { type: 'turnStarted', player },
    ],
  );
}

function applyEndTurn(state: GameState): ApplyResult {
  if (state.phase !== 'accept') return fail(state, 'wrongPhase');
  const events: GameEvent[] = [];
  const ended = state.currentPlayer;
  // 継続:張った状態でターンを始め、ターンの終了でも張っている
  if (state.aimingAtTurnStart && state.aiming[ended]) {
    events.push({ type: 'stillAiming', player: ended });
  }
  const player = nextPlayer(ended);
  events.push({ type: 'turnStarted', player });
  return succeed(
    {
      ...state,
      currentPlayer: player,
      phase: 'awaitAction',
      aimingAtTurnStart: state.aiming[player],
      turnCount: state.turnCount + 1,
    },
    events,
  );
}

function applyResolve(state: GameState): ApplyResult {
  if (state.phase === 'finished') return fail(state, 'gameFinished');
  const result = judge(state);
  if (!result) return fail(state, 'nothingToResolve');
  const events: GameEvent[] = [];
  return succeed(finish(closeWindow(state, events), result, events), events);
}
