// 時間などのパラメータを、ここ1か所にまとめる(docs/mvp/spec.md 8節)。値は試遊で調整する。
// core はこの数字を使って時間を数えない。数えるのは画面側(apps/web)のタイマー。

/** 最小値と最大値(ミリ秒)。この間のランダムな値を使う */
export type Range = readonly [min: number, max: number];

export interface Params {
  /** 張り受付時間の長さ */
  readonly AIM_WINDOW_MS: number;
  /** 初張りのあと、最低限残す時間 */
  readonly FIRST_AIM_GRACE_MS: number;
  /** CPUが初張りするまで */
  readonly CPU_FIRST_AIM_DELAY_MS: Range;
  /** 初期札をめくってから親のターンまで */
  readonly INITIAL_CARD_PAUSE_MS: number;
  /** ①ターン開始の表示 */
  readonly TURN_START_MS: number;
  /** 人間の②の制限時間 */
  readonly ACTION_LIMIT_MS: number;
  /** 人間の③の制限時間 */
  readonly AFTER_DRAW_LIMIT_MS: number;
  /** CPUが操作するまで */
  readonly CPU_THINK_MS: Range;
  /** プレイのあとの④の長さ(ドボン受付の最低時間) */
  readonly ACCEPT_MIN_MS: number;
  /** パスのあとの④の長さ */
  readonly PASS_PAUSE_MS: number;
  /** CPUがドボンを宣言するまで */
  readonly CPU_DOBON_REACTION_MS: Range;
  /** 猶予 */
  readonly GRACE_MS: number;
  /** テロップの表示 */
  readonly TELOP_MS: number;
  /** 操作完了から Still Aiming を出すまで */
  readonly STILL_AIMING_DELAY_MS: number;
  /** 張った直後のドボンボタンが、オレンジから非活性に移るまで */
  readonly DOBON_FADE_MS: number;
  /** 手札の確認の最長時間 */
  readonly PEEK_MAX_MS: number;
  /** CPUの確認の基本の確率(1回あたり) */
  readonly CPU_PEEK_BASE_RATE: number;
  /** 合計が場札の数字と同じときに足す確率 */
  readonly CPU_PEEK_BONUS_RATE: number;
  /** 確率が上がり始める、合計と場札の数字の差 */
  readonly CPU_PEEK_RANGE: number;
  /** CPUが確認している時間 */
  readonly CPU_PEEK_MS: Range;
  /** 押せない理由の表示 */
  readonly REASON_TOAST_MS: number;
  /** 「ドボン!」の表示 */
  readonly RESULT_FLASH_MS: number;
}

export const DEFAULT_PARAMS: Params = {
  AIM_WINDOW_MS: 4000,
  FIRST_AIM_GRACE_MS: 1500,
  CPU_FIRST_AIM_DELAY_MS: [600, 1500],
  INITIAL_CARD_PAUSE_MS: 600,
  TURN_START_MS: 400,
  ACTION_LIMIT_MS: 10000,
  AFTER_DRAW_LIMIT_MS: 5000,
  CPU_THINK_MS: [700, 1200],
  ACCEPT_MIN_MS: 2500,
  PASS_PAUSE_MS: 600,
  CPU_DOBON_REACTION_MS: [400, 1200],
  GRACE_MS: 1000,
  TELOP_MS: 1000,
  STILL_AIMING_DELAY_MS: 500,
  DOBON_FADE_MS: 800,
  PEEK_MAX_MS: 2000,
  CPU_PEEK_BASE_RATE: 0.02,
  CPU_PEEK_BONUS_RATE: 0.15,
  CPU_PEEK_RANGE: 4,
  CPU_PEEK_MS: [800, 1500],
  REASON_TOAST_MS: 1500,
  RESULT_FLASH_MS: 1800,
};
