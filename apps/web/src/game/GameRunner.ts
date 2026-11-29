import {
  DEFAULT_PARAMS,
  PLAYER_IDS,
  applyAction,
  createGame,
  createRng,
  getPlayerView,
  type Action,
  type Card,
  type GameEvent,
  type GameState,
  type Params,
  type PlayerId,
  type PlayerView,
  type Range,
  type Rng,
} from '@dobon/core';
import { createPeekRng, decide, shouldPeek, toAction } from '@dobon/cpu';

/** 時計の役。テストでは偽物に差し替えて、時間を早送りする */
export interface Scheduler {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** いまの時刻(ミリ秒) */
  now(): number;
}

export const browserScheduler: Scheduler = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => globalThis.performance.now(),
};

/**
 * 画面から見た進み具合(spec 4-1、4-2、6-3)。
 * - aimWindow:張り受付時間(カウントダウン。初張りができる。初期札はまだない)
 * - initialCard:初期札をめくった直後(INITIAL_CARD_PAUSE_MS。操作はできない。初張りも終わり)
 * - turnStart:①「○○の番」の表示中(操作はできない)
 * - action:②③ 操作待機・操作中(人間は時間無制限。CPUは少し待って操作する)
 * - accept:④ 操作完了の直後(プレイなら ACCEPT_MIN_MS、パスなら PASS_PAUSE_MS)
 * - grace:ドボンの宣言があって、判定を待っている(猶予)。ターンは止まる
 * - flash:「ドボン!」「チョンボ!」の表示中
 * - ended:結果画面
 */
export type Stage =
  | 'aimWindow'
  | 'initialCard'
  | 'turnStart'
  | 'action'
  | 'accept'
  | 'grace'
  | 'flash'
  | 'ended';

export interface LogEntry {
  readonly id: number;
  readonly event: GameEvent;
}

/** 画面に少しだけ出す知らせ(「○○が張った!」「張れませんでした」)。継続・解除・パスはテロップ(Telop)で出す */
export interface Toast {
  readonly id: number;
  readonly kind: 'aimed' | 'aimFailed';
  readonly player: PlayerId;
  /** 張れなかったときの合計 */
  readonly total?: number;
}

/** テロップの種類(spec 5-3)。プレイヤー名は出さない */
export type TelopKind = 'pass' | 'stillAiming' | 'aimLost' | 'passAimLost';

/** 画面中央の帯のテロップ。TELOP_MS の間だけ出る */
export interface Telop {
  readonly id: number;
  readonly kind: TelopKind;
}

export interface Snapshot {
  readonly state: GameState;
  /**
   * 人間に見せてよい公開情報(M-8)。場札、場札をプレイした人(受付中だけ)など、
   * 画面に出す場札まわりの表示は、state ではなくこちらを使う
   */
  readonly view: PlayerView;
  readonly stage: Stage;
  readonly log: readonly LogEntry[];
  readonly toasts: readonly Toast[];
  /** いま出ているテロップ(なければ null)。重なりそうなときは、順番に出す(Pass → Still Aiming) */
  readonly telop: Telop | null;
  /**
   * 自分の手札を、裏向きにして場の近くに伏せているか(spec 5-5)。
   * 張っていて、手元に戻す場面(自分のターンの①〜操作完了のあとしばらく)以外のとき true。
   * 手札の確認(タップしている間)は画面側の動きなので、ここには含まない
   */
  readonly humanHandHidden: boolean;
  /** 席ごとの、手札の確認の動き(見た目だけ。spec 7節)。true の間は、伏せた手札をそのエリアに戻す。自分(0)は常に false */
  readonly cpuPeeking: readonly [boolean, boolean, boolean, boolean];
  /** 自分が張った直後。ドボンボタンが、オレンジから非活性に移っている最中(DOBON_FADE_MS。spec 6-2) */
  readonly dobonFading: boolean;
  /** 張り受付時間のカウントダウン(4・3・2・1)。受付中でなければ null */
  readonly countdown: number | null;
  /** 張り受付時間のゲージ(残り ÷ AIM_WINDOW_MS。0〜1)。受付中でなければ null */
  readonly aimGauge: number | null;
  readonly seed: number;
  readonly speed: number;
}

export interface RunnerOptions {
  readonly seed: number;
  /** 進行の速さ。2 なら、すべての時間を半分にする */
  readonly speed?: number;
  readonly params?: Params;
  readonly scheduler?: Scheduler;
}

/** 人間の席 */
export const HUMAN: PlayerId = 0;

/** タイマーのグループ。flow=ゲームの進行、cpu=CPUの張り・ドボン、toast=知らせの表示 */
type Group = 'flow' | 'cpu' | 'toast';

const TICK_MS = 100;
const MAX_TOASTS = 3;

/**
 * ゲームの進行役。core に「操作」を渡して新しい状態を受け取り、時間(タイマー)を管理する。
 * - 開始時の受付 → 親のターン → ターンの繰り返し(spec 4節)
 * - CPUの初張り・張り・ドボン(spec 7節)
 * - ドボンの宣言から猶予 → 判定 → 「ドボン!」の表示 → 結果(spec 6節)
 */
export class GameRunner {
  private readonly params: Params;
  private readonly scheduler: Scheduler;
  private readonly seed: number;
  private readonly rng: Rng;
  /** 待ち時間用の乱数。CPUの選択に使う乱数とは分けて、展開が時間に左右されないようにする */
  private readonly timingRng: Rng;
  /** CPUの手札の確認に使う乱数。カード選びの乱数とは別(確認があってもなくても、展開が変わらない。T-33) */
  private readonly peekRng: Rng;

  private state: GameState;
  private stage: Stage = 'aimWindow';
  private log: LogEntry[] = [];
  private toasts: Toast[] = [];
  private telop: Telop | null = null;
  /** 次のテロップを出せるようになる時刻(scheduler.now() の値)。順番に出すために使う */
  private telopFreeAt = 0;
  /** 張っている自分の手札を、手元に戻している間 true(自分のターンの①から、操作完了のあと少しまで) */
  private humanHandUp = false;
  private cpuPeeking: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  private dobonFading = false;
  private dobonFadeToken = 0;
  private countdown: number | null;
  private speed: number;
  private running = false;
  private readonly timers: Record<Group, Set<unknown>> = {
    flow: new Set(),
    cpu: new Set(),
    toast: new Set(),
  };
  /** 開始時の受付が終わる時刻(scheduler.now() の値) */
  private deadline: number | null = null;
  private acceptMs = 0;
  private nextId = 1;
  private snapshot: Snapshot;
  private readonly listeners = new Set<() => void>();

  constructor(options: RunnerOptions) {
    this.seed = options.seed;
    this.speed = options.speed ?? 1;
    this.params = options.params ?? DEFAULT_PARAMS;
    this.scheduler = options.scheduler ?? browserScheduler;
    this.rng = createRng(options.seed);
    this.timingRng = createRng(options.seed ^ 0x9e3779b9);
    this.peekRng = createPeekRng(options.seed);
    const created = createGame(this.rng);
    this.state = created.state;
    this.countdown = Math.ceil(this.params.AIM_WINDOW_MS / 1000);
    this.record(created.events);
    this.snapshot = this.makeSnapshot();
  }

  // ---- 画面から使うところ ----

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): Snapshot => this.snapshot;

  /** 始める(止めたあとに呼ぶと、続きから再開する) */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.resume();
  }

  /** 止める(タイマーを全部消す) */
  stop(): void {
    this.running = false;
    this.clearAll();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.emit();
    if (this.running) this.resume();
  }

  /** 人間の操作。受け付けたら true */
  humanPlay(card: Card): boolean {
    return this.humanAct({ type: 'play', player: HUMAN, card });
  }
  humanDraw(): boolean {
    return this.humanAct({ type: 'draw', player: HUMAN });
  }
  humanPass(): boolean {
    return this.humanAct({ type: 'pass', player: HUMAN });
  }

  /**
   * 張りボタン。張り受付時間、または自分のターンの②③④のとき(②③は仮押し)。
   * selected は、いま選んでいるカード(張りボタンが押せる条件に使う)
   */
  humanAim(selected: Card | null = null): boolean {
    if (!this.running) return false;
    const myTurn = this.state.currentPlayer === HUMAN;
    const allowed =
      this.stage === 'aimWindow' || (myTurn && (this.stage === 'action' || this.stage === 'accept'));
    if (!allowed) return false;
    return this.apply({ type: 'aim', player: HUMAN, selected }) !== null;
  }

  /** ドボンの宣言(上フリック)。宣言を受け付けたら true */
  humanDobon(): boolean {
    if (!this.running) return false;
    if (this.stage === 'aimWindow' || this.stage === 'flash' || this.stage === 'ended') return false;
    const events = this.apply({ type: 'dobon', player: HUMAN });
    return events !== null && events.some((e) => e.type === 'dobonDeclared');
  }

  // ---- 人間のプレイ・ドロー・パス ----

  private humanAct(action: Action): boolean {
    if (!this.running || this.stage !== 'action' || this.state.currentPlayer !== HUMAN) return false;
    const events = this.apply(action);
    if (events === null) return false;
    this.afterAction(action, events);
    return true;
  }

  // ---- core とのやりとり ----

  /** core に操作を渡す。受け付けられなければ null(状態は変わらない) */
  private apply(action: Action): readonly GameEvent[] | null {
    const result = applyAction(this.state, action);
    if (!result.ok) return null;
    this.state = result.state;
    this.record(result.events);
    this.handleEvents(result.events);
    return result.events;
  }

  /** 起きたことに応じた、画面側の動き(知らせ、猶予、終了) */
  private handleEvents(events: readonly GameEvent[]): void {
    let declared = false;
    for (const event of events) {
      switch (event.type) {
        case 'aimed':
          this.addToast({ kind: 'aimed', player: event.player }, this.params.REASON_TOAST_MS);
          if (event.player === HUMAN) {
            // 張りが確定したら、手札を伏せて、ドボンボタンをオレンジから非活性へ(spec 5-5、6-2)
            this.humanHandUp = false;
            this.startDobonFade();
          }
          if (event.source === 'first' && this.stage === 'aimWindow') this.extendAimWindow();
          break;
        case 'aimFailed':
          this.addToast(
            { kind: 'aimFailed', player: event.player, total: event.handTotal },
            this.params.REASON_TOAST_MS,
          );
          break;
        case 'dobonDeclared':
          declared = true;
          break;
        default:
          break;
      }
    }
    if (this.state.phase === 'finished') {
      this.onFinished();
    } else if (declared && this.stage !== 'grace') {
      this.startGrace();
    }
    this.emit();
  }

  /** プレイ・ドロー・パスのあとの進め方 */
  private afterAction(action: Action, events: readonly GameEvent[]): void {
    if (this.state.phase === 'finished') return; // 終了の処理は handleEvents で済んでいる
    const mover = this.state.currentPlayer;
    if (this.state.phase === 'accept') {
      this.stage = 'accept';
      this.announceCompletion(mover, events);
      this.acceptMs = action.type === 'play' ? this.params.ACCEPT_MIN_MS : this.params.PASS_PAUSE_MS;
      // CPUは、操作完了の直後(④の始め)に、張れるなら必ず張る(spec 7節)
      if (mover !== HUMAN) {
        const decision = decide(getPlayerView(this.state, mover), this.rng);
        const aim = toAction(decision, mover);
        if (aim?.type === 'aim') this.apply(aim);
      }
      if (action.type === 'play') this.scheduleCpuDobons(mover);
    } else {
      this.stage = 'action'; // ドローのあと(③)
    }
    this.emit();
    this.resume();
  }

  // ---- タイマー ----

  /** いまの段階に合わせて、進行のタイマーを仕掛け直す */
  private resume(): void {
    this.clear('flow');
    if (!this.running) return;
    switch (this.stage) {
      case 'aimWindow':
        this.resumeAimWindow();
        break;
      case 'initialCard':
        // 初期札をめくってから、親のターンを始めるまで(spec 4-1 の4)
        this.later('flow', this.params.INITIAL_CARD_PAUSE_MS, () => {
          this.beginTurnStart();
          this.emit();
          this.resume();
        });
        break;
      case 'turnStart':
        this.later('flow', this.params.TURN_START_MS, () => {
          this.stage = 'action';
          this.emit();
          this.resume();
        });
        break;
      case 'action':
        if (this.state.currentPlayer !== HUMAN) {
          this.later('flow', this.pick(this.params.CPU_THINK_MS), () => this.cpuAct());
        }
        break;
      case 'accept':
        this.later('flow', this.acceptMs, () => this.endTurn());
        break;
      case 'grace':
        this.later('flow', this.params.GRACE_MS, () => {
          this.apply({ type: 'resolve' });
        });
        break;
      case 'flash':
        this.later('flow', this.params.RESULT_FLASH_MS, () => {
          this.stage = 'ended';
          this.emit();
        });
        break;
      case 'ended':
        break;
    }
  }

  private endTurn(): void {
    const ended = this.state.currentPlayer;
    if (this.apply({ type: 'endTurn' }) === null) return;
    // 自分のターンが終わったら、(継続でも解除でも)次のターンでは、張っていれば伏せたまま
    if (ended === HUMAN) this.humanHandUp = false;
    this.beginTurnStart();
    this.emit();
    this.resume();
  }

  private cpuAct(): void {
    if (this.stage !== 'action') return;
    const player = this.state.currentPlayer;
    const action = toAction(decide(getPlayerView(this.state, player), this.rng), player);
    const events = action ? this.apply(action) : null;
    if (!action || events === null) {
      throw new Error(`CPU ${player} action rejected: ${JSON.stringify(action)}`);
    }
    this.afterAction(action, events);
  }

  // ---- 開始時の受付 ----

  private resumeAimWindow(): void {
    if (this.deadline === null) this.deadline = this.scheduler.now() + this.params.AIM_WINDOW_MS / this.speed;
    // CPUは、合計が13以下なら必ず初張りする(配られてから CPU_FIRST_AIM_DELAY_MS のあと)
    this.clear('cpu');
    for (const player of PLAYER_IDS) {
      if (player === HUMAN) continue;
      if (decide(getPlayerView(this.state, player), this.rng).kind !== 'aim') continue;
      this.later('cpu', this.pick(this.params.CPU_FIRST_AIM_DELAY_MS), () => {
        if (this.stage === 'aimWindow') this.apply({ type: 'aim', player });
      });
    }
    this.scheduleAimWindowTimers();
  }

  /** 開始時の受付の終わりと、カウントダウンの更新 */
  private scheduleAimWindowTimers(): void {
    this.updateCountdown();
    this.later('flow', this.remainingGameMs(), () => this.endAimWindow());
    this.later('flow', TICK_MS * this.speed, () => this.tick());
  }

  private tick(): void {
    if (this.stage !== 'aimWindow') return;
    this.updateCountdown();
    this.emit(); // ゲージを細かく動かすため、毎回知らせる
    this.later('flow', TICK_MS * this.speed, () => this.tick());
  }

  private remainingGameMs(): number {
    if (this.deadline === null) return 0;
    return Math.max(0, (this.deadline - this.scheduler.now()) * this.speed);
  }

  private updateCountdown(): void {
    const next = Math.max(1, Math.ceil(this.remainingGameMs() / 1000));
    if (next !== this.countdown) {
      this.countdown = next;
      this.emit();
    }
  }

  /** 誰かが初張りしたとき、残りが FIRST_AIM_GRACE_MS より短ければ、そこまで延ばす(spec 4-1) */
  private extendAimWindow(): void {
    if (this.deadline === null) return;
    if (this.remainingGameMs() >= this.params.FIRST_AIM_GRACE_MS) return;
    this.deadline = this.scheduler.now() + this.params.FIRST_AIM_GRACE_MS / this.speed;
    this.clear('flow');
    this.scheduleAimWindowTimers();
  }

  /** 張り受付時間が終わった。初期札をめくる(以後、初張りはできない)。少し間をおいて、親のターン */
  private endAimWindow(): void {
    if (this.apply({ type: 'endAimWindow' }) === null) return;
    this.deadline = null;
    this.countdown = null;
    this.stage = 'initialCard';
    this.emit();
    this.resume();
  }

  // ---- 張りまわりの見せ方(テロップ、手札の伏せ・戻し、手札の確認、ドボンボタンの色) ----

  /** ①ターン開始。自分のターンなら、張っている手札を手元に戻す。ほかの人のターンなら、張っているCPUが手札を確認することがある */
  private beginTurnStart(): void {
    this.stage = 'turnStart';
    const current = this.state.currentPlayer;
    if (current === HUMAN) this.humanHandUp = true;
    this.cpuPeeking[current] = false; // 自分のターンには確認しない(手札は手元に戻っている。spec 7節)
    for (const player of PLAYER_IDS) {
      if (player === HUMAN || player === current) continue;
      if (!shouldPeek(getPlayerView(this.state, player), this.peekRng, this.params)) continue;
      const [min, max] = this.params.CPU_PEEK_MS;
      const ms = min + this.peekRng.next() * (max - min);
      this.cpuPeeking[player] = true;
      this.later('toast', ms, () => {
        this.cpuPeeking[player] = false;
        this.emit();
      });
    }
  }

  /**
   * 操作完了(プレイかパス)のときの、テロップと手札の動き(spec 5-3、5-5)。
   * 継続は、操作完了から STILL_AIMING_DELAY_MS のあとに出す(core の stillAiming は、ターン終了のときなので使わない)
   */
  private announceCompletion(mover: PlayerId, events: readonly GameEvent[]): void {
    const passed = events.some((e) => e.type === 'passed');
    const lost = events.some((e) => e.type === 'aimLost');
    const continuing = this.state.aimingAtTurnStart && this.state.aiming[mover];
    if (passed) this.showTelop(lost ? 'passAimLost' : 'pass', 0);
    else if (lost) this.showTelop('aimLost', 0);
    if (continuing) {
      this.showTelop('stillAiming', this.params.STILL_AIMING_DELAY_MS);
      if (mover === HUMAN) {
        // 張りが続いているときは、もう一度伏せる(Still Aiming と同じころ)
        this.later('toast', this.params.STILL_AIMING_DELAY_MS, () => {
          this.humanHandUp = false;
          this.emit();
        });
      }
    }
  }

  /** テロップを出す。delayMs のあとに出し、前のテロップがまだ出ているときは、終わるのを待つ */
  private showTelop(kind: TelopKind, delayMs: number): void {
    const waitMs = Math.max(delayMs, (this.telopFreeAt - this.scheduler.now()) * this.speed);
    this.telopFreeAt = this.scheduler.now() + (waitMs + this.params.TELOP_MS) / this.speed;
    const show = (): void => {
      const telop: Telop = { id: this.nextId++, kind };
      this.telop = telop;
      this.emit();
      this.later('toast', this.params.TELOP_MS, () => {
        if (this.telop?.id !== telop.id) return;
        this.telop = null;
        this.emit();
      });
    };
    if (waitMs <= 0) show();
    else this.later('toast', waitMs, show);
  }

  /** 自分が張った直後:ドボンボタンを、いったんオレンジで出し、DOBON_FADE_MS かけて非活性に移す(spec 6-2) */
  private startDobonFade(): void {
    const token = ++this.dobonFadeToken;
    this.dobonFading = true;
    this.later('toast', this.params.DOBON_FADE_MS, () => {
      if (token !== this.dobonFadeToken) return;
      this.dobonFading = false;
      this.emit();
    });
  }

  // ---- ドボン ----

  /** カードがプレイされた直後に、ドボンできるCPUの宣言を仕掛ける(受付が始まってから CPU_DOBON_REACTION_MS のあと) */
  private scheduleCpuDobons(mover: PlayerId): void {
    for (const player of PLAYER_IDS) {
      if (player === HUMAN || player === mover) continue;
      if (decide(getPlayerView(this.state, player), this.rng).kind !== 'dobon') continue;
      this.later('cpu', this.pick(this.params.CPU_DOBON_REACTION_MS), () => {
        if (this.state.phase !== 'finished') this.apply({ type: 'dobon', player });
      });
    }
  }

  /** 宣言があった。猶予の間は、ターンを止める。猶予の間の宣言も同じ判定に含まれる */
  private startGrace(): void {
    this.stage = 'grace';
    this.clear('flow');
    if (this.running) this.resume();
  }

  /** ゲームが終わった。ドボン・チョンボなら「ドボン!」の表示のあと結果へ。引き分けはすぐ結果へ */
  private onFinished(): void {
    this.clear('flow');
    this.clear('cpu');
    this.stage = this.state.result?.type === 'noContest' ? 'ended' : 'flash';
    if (this.running) this.resume();
  }

  // ---- 部品 ----

  private later(group: Group, ms: number, callback: () => void): void {
    const handle = this.scheduler.setTimeout(() => {
      this.timers[group].delete(handle);
      callback();
    }, ms / this.speed);
    this.timers[group].add(handle);
  }

  private clear(group: Group): void {
    for (const handle of this.timers[group]) this.scheduler.clearTimeout(handle);
    this.timers[group].clear();
  }

  private clearAll(): void {
    this.clear('flow');
    this.clear('cpu');
    this.clear('toast');
  }

  private addToast(toast: Omit<Toast, 'id'>, ms: number): void {
    const entry: Toast = { ...toast, id: this.nextId++ };
    this.toasts = [...this.toasts, entry].slice(-MAX_TOASTS);
    this.later('toast', ms, () => {
      this.toasts = this.toasts.filter((t) => t.id !== entry.id);
      this.emit();
    });
  }

  private pick([min, max]: Range): number {
    return min + this.timingRng.next() * (max - min);
  }

  private record(events: readonly GameEvent[]): void {
    for (const event of events) this.log.push({ id: this.nextId++, event });
  }

  private makeSnapshot(): Snapshot {
    return {
      state: this.state,
      view: getPlayerView(this.state, HUMAN),
      stage: this.stage,
      log: this.log,
      toasts: this.toasts,
      telop: this.telop,
      humanHandHidden: this.state.aiming[HUMAN] && !this.humanHandUp,
      cpuPeeking: [...this.cpuPeeking] as unknown as Snapshot['cpuPeeking'],
      dobonFading: this.dobonFading,
      countdown: this.stage === 'aimWindow' ? this.countdown : null,
      aimGauge:
        this.stage !== 'aimWindow'
          ? null
          : this.deadline === null
            ? 1
            : Math.min(1, this.remainingGameMs() / this.params.AIM_WINDOW_MS),
      seed: this.seed,
      speed: this.speed,
    };
  }

  private emit(): void {
    this.log = [...this.log];
    this.snapshot = this.makeSnapshot();
    for (const listener of [...this.listeners]) listener();
  }
}
