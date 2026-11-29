// ルールの型。名前は docs/rules/glossary.md の「コードでの名前」に合わせる。

/** マーク:S=スペード H=ハート D=ダイヤ C=クラブ */
export type Suit = 'S' | 'H' | 'D' | 'C';

/** 数字:A=1、2〜10、J=11、Q=12、K=13 */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export interface Card {
  readonly suit: Suit;
  readonly rank: Rank;
}

/** 席の番号。0=自分、1=左、2=上、3=右。時計回りは (番号 + 1) % 4 */
export type PlayerId = 0 | 1 | 2 | 3;

/** 4人ぶんの値(席の番号で取り出せる) */
export type Quad<T> = readonly [T, T, T, T];

export const PLAYER_IDS: readonly PlayerId[] = [0, 1, 2, 3];
export const PLAYER_COUNT = 4;

/** ルールで決まっている数(時間のパラメータではない) */
export const START_HAND_SIZE = 3;
export const AIM_MAX_TOTAL = 13;

/**
 * ゲームの段階。
 * - aimWindow:開始時の受付(初張りができる)
 * - awaitAction:②操作待機(①ターン開始もここに含める)
 * - afterDraw:③操作中(ドローのあと)
 * - accept:④受付中(操作完了の直後。⑤ターン終了の前)
 * - finished:ゲーム終了
 */
export type Phase = 'aimWindow' | 'awaitAction' | 'afterDraw' | 'accept' | 'finished';

export type GameResult =
  | { readonly type: 'dobon'; readonly winner: PlayerId; readonly loser: PlayerId }
  | { readonly type: 'foul'; readonly losers: readonly PlayerId[] }
  | { readonly type: 'noContest' };

export interface GameState {
  /** 山札。次にドローされるカードが先頭(index 0) */
  readonly stock: readonly Card[];
  readonly hands: Quad<readonly Card[]>;
  /** 捨て札(初期札とプレイされたカード全部。最後が場札)。初期札をめくるまでは空 */
  readonly discard: readonly Card[];
  /**
   * 場札。**初期札をめくるまでは null**(張り受付時間の間は、場札がない)。
   * 初期札は「配り終えたあとの山札の一番上」で、めくるまでは山札の先頭にある(T-34)
   */
  readonly topCard: Card | null;
  /** 場札をプレイした人。初期札のとき(と、初期札をめくる前)は null(= isInitialCard) */
  readonly topCardPlayedBy: PlayerId | null;
  readonly startingPlayer: PlayerId;
  readonly currentPlayer: PlayerId;
  readonly phase: Phase;
  /** 張りが確定している人(全員に公開される) */
  readonly aiming: Quad<boolean>;
  /** 仮押し中の人(操作完了の時点で確定か失敗が決まる) */
  readonly provisionalAim: Quad<boolean>;
  /** 手番のプレイヤーが、ターン開始時に張っていたか(継続の判定用) */
  readonly aimingAtTurnStart: boolean;
  /** ドボン受付中か */
  readonly dobonWindowOpen: boolean;
  /** 今の受付でドボンを宣言した人(宣言順)。判定までは本人以外に見せない */
  readonly declarations: readonly PlayerId[];
  /** 始まったターンの数(最初のターンが1) */
  readonly turnCount: number;
  readonly result: GameResult | null;
}

/** 操作(状態を変えるもの)。時間に関わるものも、外から渡す操作にしている */
export type Action =
  /**
   * 張りボタン。selected は、いま選んでいるカード(②③のとき。張りボタンが押せる条件に使う)。
   * 選んでいなければ省く
   */
  | { readonly type: 'aim'; readonly player: PlayerId; readonly selected?: Card | null }
  | { readonly type: 'play'; readonly player: PlayerId; readonly card: Card }
  | { readonly type: 'draw'; readonly player: PlayerId }
  | { readonly type: 'pass'; readonly player: PlayerId }
  | { readonly type: 'dobon'; readonly player: PlayerId }
  /**
   * 時間切れ(turn-flow 5節)。時間そのものは扱わず、外から渡す。
   * ②③で、強制プレイ・自動ドロー・自動パスのどれかを行う。selected は選んでいるカード
   */
  | { readonly type: 'timeout'; readonly player: PlayerId; readonly selected?: Card | null }
  /** 張り受付時間が終わった。初期札をめくって、親のターンが始まる */
  | { readonly type: 'endAimWindow' }
  /** ④(操作完了の直後)が終わった。ターンが終わり、次の人のターンが始まる */
  | { readonly type: 'endTurn' }
  /** 猶予が終わった。ドボンとチョンボを判定する */
  | { readonly type: 'resolve' };

export type AimSource = 'first' | 'immediate' | 'provisional';

/** 時間切れの自動の操作 */
export type TimeoutKind = 'forcedPlay' | 'autoDraw' | 'autoPass';

/** 起きたこと。ログや将来の演出に使う。dobonDeclared は判定まで本人以外に見せないこと */
export type GameEvent =
  /** 配り終わった。初期札はまだめくっていないので、知らせない */
  | { readonly type: 'gameStarted'; readonly startingPlayer: PlayerId }
  | { readonly type: 'aimWindowEnded' }
  /** 初期札をめくった(張り受付時間の終わり) */
  | { readonly type: 'initialCardRevealed'; readonly card: Card }
  /** 時間切れで、自動の操作を行う(そのあとに、プレイ・ドロー・パスのイベントが続く) */
  | { readonly type: 'timedOut'; readonly player: PlayerId; readonly kind: TimeoutKind }
  | { readonly type: 'turnStarted'; readonly player: PlayerId }
  | { readonly type: 'played'; readonly player: PlayerId; readonly card: Card }
  | { readonly type: 'drew'; readonly player: PlayerId; readonly card: Card }
  | { readonly type: 'passed'; readonly player: PlayerId }
  | { readonly type: 'aimPressed'; readonly player: PlayerId }
  | { readonly type: 'aimed'; readonly player: PlayerId; readonly source: AimSource }
  | { readonly type: 'aimFailed'; readonly player: PlayerId; readonly handTotal: number }
  | { readonly type: 'aimLost'; readonly player: PlayerId; readonly handTotal: number }
  | { readonly type: 'stillAiming'; readonly player: PlayerId }
  | { readonly type: 'dobonWindowOpened'; readonly card: Card; readonly playedBy: PlayerId }
  | { readonly type: 'dobonWindowClosed' }
  | { readonly type: 'dobonDeclared'; readonly player: PlayerId }
  | { readonly type: 'dobonVoid'; readonly player: PlayerId }
  | { readonly type: 'gameEnded'; readonly result: GameResult };

/** 操作が受け付けられない理由(画面の文字は i18n 側で、この名前から選ぶ) */
export type ActionErrorCode =
  | 'gameFinished'
  | 'wrongPhase'
  | 'notYourTurn'
  | 'cardNotInHand'
  | 'cardNotPlayable'
  | 'mustDrawFirst' // 手札が1枚のときは先にドロー
  | 'noPlayableCard' // 出せるカードがありません
  | 'hasPlayableCard' // 出せるカードがあります
  | 'alreadyDrew' // ドローは1回だけ
  | 'drawFirst' // パスはドローの後だけ
  | 'totalTooHigh' // 合計が14以上
  | 'alreadyAiming'
  | 'notAiming'
  | 'initialCard' // 初期札にはドボンできない
  | 'ownCard' // 自分がプレイしたカードにはドボンできない
  | 'alreadyDeclared'
  | 'resolutionPending' // 判定中
  | 'nothingToResolve';

export type Check = { readonly ok: true } | { readonly ok: false; readonly reason: ActionErrorCode };

export type ApplyResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly state: GameState; readonly error: ActionErrorCode };

export function nextPlayer(player: PlayerId): PlayerId {
  return ((player + 1) % PLAYER_COUNT) as PlayerId;
}

/** 4人ぶんの値の1か所だけを入れ替えた、新しい組を返す */
export function setQuad<T>(quad: Quad<T>, player: PlayerId, value: T): Quad<T> {
  return quad.map((v, i) => (i === player ? value : v)) as unknown as Quad<T>;
}
