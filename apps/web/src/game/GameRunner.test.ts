import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  createGame,
  createRng,
  getTurnOptions,
  handTotal,
  playableCards,
  type PlayerId,
} from '@dobon/core';
import { getHumanControls } from './controls';
import { GameRunner, HUMAN, type Snapshot } from './GameRunner';
import { createFakeScheduler } from './fakeScheduler';
import { sortHand } from './sortHand';

const P = DEFAULT_PARAMS;

const dealt = (seed: number) => createGame(createRng(seed)).state;
const startingPlayerOf = (seed: number): PlayerId => dealt(seed).startingPlayer;

/** 条件に合うシードを探す */
const findSeed = (predicate: (seed: number) => boolean): number => {
  for (let seed = 1; seed < 500; seed++) if (predicate(seed)) return seed;
  throw new Error('シードが見つからない');
};
const HUMAN_STARTS = findSeed((s) => startingPlayerOf(s) === HUMAN);
const CPU_STARTS = findSeed((s) => startingPlayerOf(s) !== HUMAN);

function setup(seed: number, speed = 1, timeLimit = true) {
  const scheduler = createFakeScheduler();
  const runner = new GameRunner({ seed, speed, scheduler, timeLimit });
  runner.start();
  return { runner, scheduler, snap: (): Snapshot => runner.getSnapshot() };
}

/** 張り受付時間が終わり、初期札をめくって、①ターン開始になるまで進める(人間は張らない) */
function setupAfterAimWindow(seed: number, speed = 1, timeLimit = true) {
  const s = setup(seed, speed, timeLimit);
  s.scheduler.advance((P.AIM_WINDOW_MS + P.INITIAL_CARD_PAUSE_MS) / speed);
  return s;
}

/**
 * 人間の動かし方。
 * - careful:張らない・ドボンしない。出せるなら出し、出せなければドロー、ドローのあとはパス
 * - reckless:張れるときは張り、ドボンできるとき(受付中)は合計に関係なく宣言する(チョンボもする)
 */
function humanStep(runner: GameRunner, policy: 'careful' | 'reckless'): void {
  const snap = runner.getSnapshot();
  const { state } = snap;
  if (policy === 'reckless') {
    const main = getHumanControls(snap, sortHand(state.hands[HUMAN]), null).main;
    if (main.kind === 'dobon' && main.mode === 'ready') {
      runner.humanDobon();
      return;
    }
    if (main.kind === 'aim' && main.enabled) runner.humanAim();
  }
  if (snap.stage !== 'action' || state.currentPlayer !== HUMAN) return;
  const options = getTurnOptions(state, HUMAN);
  const first = playableCards(state.hands[HUMAN], state.topCard)[0];
  if (options.play.ok && first) runner.humanPlay(first);
  else if (options.draw.ok) runner.humanDraw();
  else if (options.pass.ok) runner.humanPass();
}

/** ゲームが終わる(結果画面になる)まで進める。通った段階も返す */
function playToEnd(seed: number, policy: 'careful' | 'reckless', speed = 1) {
  const { runner, scheduler, snap } = setup(seed, speed);
  const stages = new Set<string>();
  let guard = 0;
  while (snap().stage !== 'ended' && guard++ < 200_000) {
    humanStep(runner, policy);
    stages.add(snap().stage);
    scheduler.advance(50);
  }
  return { runner, scheduler, snap, stages };
}

describe('開始時の受付(spec 4-1)', () => {
  it('張り受付時間のゲージ:満タンから減っていき、終わると消える(カウントダウンの数字の代わり)', () => {
    const { scheduler, snap } = setup(HUMAN_STARTS);
    expect(snap().aimGauge).toBe(1);
    scheduler.advance(P.AIM_WINDOW_MS / 2);
    expect(snap().aimGauge).toBeGreaterThan(0.4);
    expect(snap().aimGauge).toBeLessThan(0.6);
    scheduler.advance(P.AIM_WINDOW_MS / 2);
    expect(snap().aimGauge).toBeNull();
  });

  it('配った直後に、4秒のカウントダウン(4 → 3 → 2 → 1)。終わると親のターンが始まる', () => {
    const { scheduler, snap } = setup(HUMAN_STARTS);
    expect(snap().stage).toBe('aimWindow');
    expect(snap().state.phase).toBe('aimWindow');
    expect(snap().countdown).toBe(4);
    scheduler.advance(1000);
    expect(snap().countdown).toBe(3);
    scheduler.advance(1000);
    expect(snap().countdown).toBe(2);
    scheduler.advance(1000);
    expect(snap().countdown).toBe(1);
    scheduler.advance(P.AIM_WINDOW_MS - 3000 - 1);
    expect(snap().stage).toBe('aimWindow');
    scheduler.advance(1);
    // 張り受付時間が終わると、初期札をめくる。少し間をおいて(INITIAL_CARD_PAUSE_MS)親のターン
    expect(snap().stage).toBe('initialCard');
    expect(snap().countdown).toBeNull();
    scheduler.advance(P.INITIAL_CARD_PAUSE_MS - 1);
    expect(snap().stage).toBe('initialCard');
    scheduler.advance(1);
    expect(snap().stage).toBe('turnStart');
    expect(snap().state.phase).toBe('awaitAction');
  });

  it('T-01/T-26 配った直後は場札がなく、張り受付時間が終わると初期札(山札の一番上)が出る。以後、初張りはできない', () => {
    const seed = findSeed((s) => handTotal(dealt(s).hands[HUMAN]) <= 13);
    const topOfStock = dealt(seed).stock[0];
    const { runner, scheduler, snap } = setup(seed);

    // 配った直後:場札なし、山札40枚。ログにも初期札は出ない
    expect(snap().view.topCard).toBeNull();
    expect(snap().state.topCard).toBeNull();
    expect(snap().view.stockCount).toBe(40);
    expect(JSON.stringify(snap().log)).not.toContain(JSON.stringify(topOfStock));
    scheduler.advance(P.AIM_WINDOW_MS - 1);
    expect(snap().view.topCard).toBeNull(); // 最後の1ミリ秒まで、めくらない
    expect(JSON.stringify(snap().log)).not.toContain(JSON.stringify(topOfStock));

    // 張り受付時間が終わった:初期札が出て、山札は39枚。①の前の間は、張りも操作も受け付けない
    scheduler.advance(1);
    expect(snap().stage).toBe('initialCard');
    expect(snap().view.topCard).toEqual(topOfStock);
    expect(snap().view.stockCount).toBe(39);
    expect(snap().log.some((e) => e.event.type === 'initialCardRevealed')).toBe(true);
    expect(runner.humanAim()).toBe(false);
    expect(snap().state.aiming[HUMAN]).toBe(false);
  });

  it('T-34 同じシードなら、親・配り・初期札は ① のときと同じ(createGame と同じカード)', () => {
    const seed = CPU_STARTS;
    const { scheduler, snap } = setup(seed);
    const before = dealt(seed);
    scheduler.advance(P.AIM_WINDOW_MS);
    expect(snap().view.topCard).toEqual(before.stock[0]);
    expect(snap().state.startingPlayer).toBe(before.startingPlayer);
    for (const player of [0, 1, 2, 3] as const) {
      expect(snap().state.hands[player]).toEqual(before.hands[player]);
    }
  });

  it('T-30 受付が終わった場札と初期札では、公開情報にプレイした人が出ない', () => {
    const { scheduler, snap } = setup(CPU_STARTS);
    scheduler.advance(P.AIM_WINDOW_MS + P.INITIAL_CARD_PAUSE_MS + P.TURN_START_MS);
    expect(snap().view.topCardPlayedBy).toBeNull(); // 初期札
    // CPU が最初の操作をして、プレイしたら、受付中だけ出る
    let sawWindow = false;
    for (let i = 0; i < 400 && snap().stage !== 'ended'; i++) {
      const v = snap().view;
      if (v.dobonWindowOpen) {
        sawWindow = true;
        expect(v.topCardPlayedBy).toBe(snap().state.topCardPlayedBy);
      } else {
        expect(v.topCardPlayedBy).toBeNull();
      }
      scheduler.advance(50);
    }
    expect(sawWindow).toBe(true);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
    'シード %i:合計13以下のCPUは必ず初張りする。14以上のCPUは張らない',
    (seed) => {
      const before = dealt(seed);
      const { scheduler, snap } = setup(seed);
      scheduler.advance(P.CPU_FIRST_AIM_DELAY_MS[1] + 1);
      for (const player of [1, 2, 3] as const) {
        expect(snap().state.aiming[player]).toBe(handTotal(before.hands[player]) <= 13);
      }
      expect(snap().state.aiming[HUMAN]).toBe(false);
    },
  );

  it('初張りのCPUは、CPU_FIRST_AIM_DELAY_MS(600〜1500ms)のあとに張る(それより前には張らない)', () => {
    const seed = findSeed((s) => [1, 2, 3].some((p) => handTotal(dealt(s).hands[p as 1 | 2 | 3]) <= 13));
    const { scheduler, snap } = setup(seed);
    scheduler.advance(P.CPU_FIRST_AIM_DELAY_MS[0] - 1);
    expect(snap().state.aiming.some(Boolean)).toBe(false);
    scheduler.advance(P.CPU_FIRST_AIM_DELAY_MS[1]);
    expect(snap().state.aiming.some(Boolean)).toBe(true);
  });

  it('誰かが張ると、実況に「○○が張った」が出る', () => {
    const seed = findSeed((s) => [1, 2, 3].some((p) => handTotal(dealt(s).hands[p as 1 | 2 | 3]) <= 13));
    const { scheduler, snap } = setup(seed);
    scheduler.advance(P.CPU_FIRST_AIM_DELAY_MS[1] + 1);
    expect(snap().comment?.kind).toBe('aimed');
    expect([1, 2, 3]).toContain(snap().comment?.player);
  });

  it('人間も、合計13以下なら、押した時点で張りが確定する。残りが短ければ FIRST_AIM_GRACE_MS(1.5秒)まで延びる', () => {
    const seed = findSeed((s) => handTotal(dealt(s).hands[HUMAN]) <= 13);
    const { runner, scheduler, snap } = setup(seed);
    scheduler.advance(3000); // 残り1秒
    expect(runner.humanAim()).toBe(true);
    expect(snap().state.aiming[HUMAN]).toBe(true);
    scheduler.advance(P.FIRST_AIM_GRACE_MS - 1);
    expect(snap().stage).toBe('aimWindow'); // 本来の終わり(あと1秒)を過ぎても続いている
    scheduler.advance(1);
    expect(snap().stage).toBe('initialCard');
    scheduler.advance(P.INITIAL_CARD_PAUSE_MS);
    expect(snap().stage).toBe('turnStart');
  });

  it('残りが十分あるうちに張っても、延びない', () => {
    const seed = findSeed((s) => handTotal(dealt(s).hands[HUMAN]) <= 13);
    const { runner, scheduler, snap } = setup(seed);
    scheduler.advance(500);
    runner.humanAim();
    scheduler.advance(P.AIM_WINDOW_MS - 500);
    expect(snap().stage).toBe('initialCard');
    scheduler.advance(P.INITIAL_CARD_PAUSE_MS);
    expect(snap().stage).toBe('turnStart');
  });

  it('人間の合計が14以上なら、張れない', () => {
    const seed = findSeed((s) => handTotal(dealt(s).hands[HUMAN]) > 13);
    const { runner, snap } = setup(seed);
    expect(runner.humanAim()).toBe(false);
    expect(snap().state.aiming[HUMAN]).toBe(false);
  });

  it('受付の間は、プレイ・ドロー・パスはできない', () => {
    const { runner, snap } = setup(HUMAN_STARTS);
    expect(runner.humanDraw()).toBe(false);
    expect(runner.humanPass()).toBe(false);
    expect(snap().state.hands[HUMAN]).toHaveLength(3);
  });

  it('初期札には、ドボンできない(張っていても受け付けない)', () => {
    const seed = findSeed((s) => handTotal(dealt(s).hands[HUMAN]) <= 13);
    const { runner, scheduler } = setup(seed);
    runner.humanAim();
    expect(runner.humanDobon()).toBe(false);
    scheduler.advance(P.AIM_WINDOW_MS);
    expect(runner.humanDobon()).toBe(false); // ターンが始まっても、初期札は対象外
  });
});

describe('ターンの進み方とタイマー', () => {
  it('①(ターン開始)から TURN_START_MS のあと、②操作待機になる', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_STARTS);
    expect(snap().stage).toBe('turnStart');
    scheduler.advance(P.TURN_START_MS - 1);
    expect(snap().stage).toBe('turnStart');
    scheduler.advance(1);
    expect(snap().stage).toBe('action');
  });

  it('制限時間をオフにすると、人間の番は何分たっても、勝手に操作されない', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_STARTS, 1, false);
    scheduler.advance(10 * 60 * 1000);
    expect(snap().stage).toBe('action');
    expect(snap().state.currentPlayer).toBe(HUMAN);
    expect(snap().state.hands[HUMAN]).toHaveLength(3);
    expect(scheduler.pending()).toBe(0);
  });

  it('CPUの番は、CPU_THINK_MS の範囲のあとに、自分で操作する', () => {
    const { scheduler, snap } = setupAfterAimWindow(CPU_STARTS);
    const cpu = snap().state.currentPlayer;
    const acted = () => snap().log.filter((e) => e.event.type === 'played' || e.event.type === 'drew');
    scheduler.advance(P.TURN_START_MS);
    scheduler.advance(P.CPU_THINK_MS[0] - 1);
    expect(acted()).toHaveLength(0);
    scheduler.advance(P.CPU_THINK_MS[1] - P.CPU_THINK_MS[0] + 1);
    expect(acted().length).toBeGreaterThanOrEqual(1);
    expect(acted().every((e) => 'player' in e.event && e.event.player === cpu)).toBe(true);
  });

  it('人間がプレイ(またはパス)したあと、④の時間(2.5秒 / 0.6秒)たってから次の人のターンになる', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(HUMAN_STARTS);
    scheduler.advance(P.TURN_START_MS);
    for (let i = 0; i < 5 && snap().stage === 'action'; i++) humanStep(runner, 'careful');
    expect(snap().stage).toBe('accept');
    const played = snap().log.some((e) => e.event.type === 'played');
    const wait = played ? P.ACCEPT_MIN_MS : P.PASS_PAUSE_MS;
    scheduler.advance(wait - 1);
    expect(snap().state.currentPlayer).toBe(HUMAN);
    expect(snap().stage).toBe('accept');
    scheduler.advance(1);
    expect(snap().state.currentPlayer).toBe(1);
    expect(snap().stage).toBe('turnStart');
  });

  it('人間は、前の人の④が終わるまで操作できない', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(CPU_STARTS);
    const before = snap().log.length;
    expect(runner.humanDraw()).toBe(false);
    scheduler.advance(P.TURN_START_MS);
    expect(runner.humanDraw()).toBe(false);
    expect(snap().log).toHaveLength(before);
  });

  it('速さ ×4 なら、すべての時間が4分の1になる(開始時の受付も)', () => {
    const { scheduler, snap } = setup(HUMAN_STARTS, 4);
    scheduler.advance(P.AIM_WINDOW_MS / 4 - 1);
    expect(snap().stage).toBe('aimWindow');
    scheduler.advance(1);
    expect(snap().stage).toBe('initialCard');
    scheduler.advance(P.INITIAL_CARD_PAUSE_MS / 4);
    expect(snap().stage).toBe('turnStart');
    scheduler.advance(P.TURN_START_MS / 4);
    expect(snap().stage).toBe('action');
  });

  it('stop でタイマーが全部消え、start で続きから再開する', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(CPU_STARTS);
    runner.stop();
    expect(scheduler.pending()).toBe(0);
    scheduler.advance(60_000);
    expect(snap().stage).toBe('turnStart');
    runner.start();
    scheduler.advance(P.TURN_START_MS + P.CPU_THINK_MS[1]);
    expect(snap().log.some((e) => e.event.type === 'played' || e.event.type === 'drew')).toBe(true);
  });
});

describe('ゲーム全体:人間が張らない(careful)', () => {
  it.each(Array.from({ length: 30 }, (_, i) => i + 1))(
    'シード %i:止まらず、ドボンか引き分けで終わる(チョンボは起きない)',
    (seed) => {
      const { snap, scheduler, stages } = playToEnd(seed, 'careful');
      const final = snap();
      expect(final.stage).toBe('ended');
      expect(final.state.phase).toBe('finished');
      const result = final.state.result!;
      expect(['dobon', 'noContest']).toContain(result.type);
      if (result.type === 'dobon') {
        expect(stages.has('flash')).toBe(true); // 「ドボン!」の表示を通る
        expect(result.winner).not.toBe(HUMAN); // 人間は張っていないので、勝てない
        expect(final.state.aiming[result.winner]).toBe(true);
        expect(handTotal(final.state.hands[result.winner])).toBe(final.state.topCard?.rank);
        expect(final.state.topCardPlayedBy).toBe(result.loser);
      } else {
        expect(stages.has('flash')).toBe(false); // 引き分けは、すぐ結果へ
        expect(final.state.stock).toHaveLength(0);
      }
      scheduler.advance(P.TELOP_MS + P.DOBON_FADE_MS + 100); // テロップなどの短い表示が消えたら、動いているタイマーは残らない
      expect(scheduler.pending()).toBe(0);
      const total =
        final.state.stock.length + final.state.hands.reduce((n, h) => n + h.length, 0) + final.state.discard.length;
      expect(total).toBe(52);
    },
  );

  it('猶予の間は、ターンが進まない。GRACE_MS のあと判定され、RESULT_FLASH_MS のあと結果になる', () => {
    // CPUのドボンで終わるシードを探して、段階を1つずつ確かめる
    let checked = false;
    for (let seed = 1; seed < 60 && !checked; seed++) {
      const { runner, scheduler, snap } = setup(seed);
      let guard = 0;
      while (snap().stage !== 'grace' && snap().stage !== 'ended' && guard++ < 1_000_000) {
        humanStep(runner, 'careful');
        scheduler.advance(1); // 宣言の瞬間(1ms以内)に気づけるよう、細かく進める
      }
      if (snap().stage !== 'grace') continue;
      const turn = snap().state.turnCount;
      const current = snap().state.currentPlayer;
      // 宣言から GRACE_MS(1秒)たつまでは、判定されず、ターンも進まない
      scheduler.advance(P.GRACE_MS - 2);
      expect(snap().stage).toBe('grace');
      expect(snap().state.phase).not.toBe('finished');
      expect(snap().state.turnCount).toBe(turn);
      expect(snap().state.currentPlayer).toBe(current);
      scheduler.advance(3);
      expect(snap().state.phase).toBe('finished');
      expect(snap().stage).toBe('flash');
      scheduler.advance(P.RESULT_FLASH_MS - 3);
      expect(snap().stage).toBe('flash');
      scheduler.advance(4);
      expect(snap().stage).toBe('ended');
      checked = true;
    }
    expect(checked).toBe(true);
  });

  it('同じシードなら、速さが違っても同じ展開(CPUの選択は時間に左右されない)', () => {
    const final = (speed: number) => {
      const { snap } = playToEnd(3, 'careful', speed);
      return JSON.stringify({ discard: snap().state.discard, result: snap().state.result });
    };
    expect(final(1)).toBe(final(4));
  });
});

describe('ゲーム全体:人間が張って、ドボンも宣言する(reckless)', () => {
  const results = Array.from({ length: 60 }, (_, i) => i + 1).map((seed) => ({
    seed,
    ...playToEnd(seed, 'reckless'),
  }));

  it('全ゲームが、止まらずに終わる', () => {
    for (const r of results) {
      expect(r.snap().stage).toBe('ended');
      expect(r.scheduler.pending()).toBe(0);
    }
  });

  it('合計が合っていないのに宣言すると、チョンボで負けになる(勝者なし)', () => {
    const fouls = results.filter((r) => r.snap().state.result?.type === 'foul');
    expect(fouls.length).toBeGreaterThan(0);
    for (const r of fouls) {
      const result = r.snap().state.result!;
      if (result.type !== 'foul') continue;
      expect(result.losers).toContain(HUMAN);
      expect(r.stages.has('flash')).toBe(true);
    }
  });

  it('合計が合っていれば、人間がドボンして勝てる(敗者はそのカードをプレイした人)', () => {
    const wins = results.filter((r) => {
      const res = r.snap().state.result;
      return res?.type === 'dobon' && res.winner === HUMAN;
    });
    expect(wins.length).toBeGreaterThan(0);
    for (const r of wins) {
      const s = r.snap().state;
      const res = s.result!;
      if (res.type !== 'dobon') continue;
      expect(handTotal(s.hands[HUMAN])).toBe(s.topCard?.rank);
      expect(s.topCardPlayedBy).toBe(res.loser);
      expect(res.loser).not.toBe(HUMAN);
    }
  });

  it('人間が宣言すると、すぐ「判定待ち」になり、猶予のあと判定される', () => {
    const r = results.find((x) => x.snap().state.declarations.includes(HUMAN))!;
    expect(r).toBeDefined();
    // もう一度、同じシードで、宣言の瞬間を確かめる
    const { runner, scheduler, snap } = setup(r.seed);
    let guard = 0;
    while (!snap().state.declarations.includes(HUMAN) && guard++ < 100_000) {
      humanStep(runner, 'reckless');
      scheduler.advance(50);
    }
    expect(snap().stage).toBe('grace');
    const main = getHumanControls(snap(), sortHand(snap().state.hands[HUMAN]), null).main;
    expect(main).toEqual({ kind: 'dobon', mode: 'judging', reason: 'resolutionPending' });
    expect(runner.humanDobon()).toBe(false); // 1回の受付で、宣言は1人1回
    scheduler.advance(P.GRACE_MS + 50);
    expect(snap().state.phase).toBe('finished');
  });
});

// ---- M9:制限時間と時間切れ(spec 4-2、6-3、turn-flow 5・7節。T-28・T-29) ----

/** 人間が親で、初期札に出せるカードが2枚以上あるシード(強制プレイの選び方を確かめる) */
const HUMAN_SEVERAL_PLAYABLE = findSeed((s) => {
  const state = dealt(s);
  return state.startingPlayer === HUMAN && playableCards(state.hands[HUMAN], state.stock[0] ?? null).length >= 2;
});
/** 人間が親で、初期札に出せるカードがないシード(②で時間切れ → 自動でドロー) */
const HUMAN_NO_PLAYABLE = findSeed((s) => {
  const state = dealt(s);
  return state.startingPlayer === HUMAN && playableCards(state.hands[HUMAN], state.stock[0] ?? null).length === 0;
});

describe('自分のターンの制限時間(spec 4-2)', () => {
  it('ゲージは、操作ボタンが押せるようになってから(②の始め)数える。①の間は出ない', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE);
    expect(snap().stage).toBe('turnStart');
    expect(snap().limitGauge).toBeNull();
    scheduler.advance(P.TURN_START_MS);
    expect(snap().stage).toBe('action');
    expect(snap().limitGauge).toBe(1);
  });

  it('②は ACTION_LIMIT_MS で減っていき、時間切れで自動の操作(②で出せるカードあり → 強制プレイ)', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE);
    scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS / 2);
    expect(snap().limitGauge).toBeCloseTo(0.5, 1);
    scheduler.advance(P.ACTION_LIMIT_MS / 2 - 1);
    expect(snap().state.hands[HUMAN]).toHaveLength(3);
    scheduler.advance(1);
    const events = snap().log.map((e) => e.event);
    expect(events.some((e) => e.type === 'timedOut' && e.kind === 'forcedPlay')).toBe(true);
    expect(snap().state.hands[HUMAN]).toHaveLength(2);
    expect(snap().stage).toBe('accept');
    expect(snap().limitGauge).toBeNull();
    expect(snap().comment?.kind).toBe('timedOutPlay'); // 実況で伝える
  });

  it('選んでいるカードがあれば、強制プレイはそのカード。なければ数字が大きいカード(turn-flow 5節)', () => {
    const state = dealt(HUMAN_SEVERAL_PLAYABLE);
    const playable = playableCards(state.hands[HUMAN], state.stock[0] ?? null);
    const biggest = [...playable].sort((a, b) => b.rank - a.rank)[0]!;
    const other = playable.find((c) => c.rank !== biggest.rank)!;
    const chosen = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE);
    chosen.runner.setHumanSelection(other);
    chosen.scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS);
    expect(chosen.snap().state.topCard).toEqual(other);

    const none = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE);
    none.scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS);
    expect(none.snap().state.topCard?.rank).toBe(biggest.rank);
  });

  it('②で出せるカードがなければ、時間切れで自動でドロー。そのあと③は AFTER_DRAW_LIMIT_MS を、最初から数える', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_NO_PLAYABLE);
    scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS);
    expect(snap().log.some((e) => e.event.type === 'timedOut' && e.event.kind === 'autoDraw')).toBe(true);
    expect(snap().state.phase).toBe('afterDraw');
    expect(snap().stage).toBe('action');
    expect(snap().limitGauge).toBe(1);
    expect(snap().comment?.kind).toBe('timedOutDraw');
    scheduler.advance(P.AFTER_DRAW_LIMIT_MS / 2);
    expect(snap().limitGauge).toBeCloseTo(0.5, 1);
    scheduler.advance(P.AFTER_DRAW_LIMIT_MS / 2 - 1);
    expect(snap().state.phase).toBe('afterDraw');
    scheduler.advance(1);
    // ドローしたカードで出せれば強制プレイ、出せなければ自動でパス。どちらにしても③は終わる
    expect(snap().state.phase === 'accept' || snap().state.phase === 'finished').toBe(true);
    expect(snap().log.some((e) => e.event.type === 'timedOut' && e.event.kind !== 'autoDraw')).toBe(true);
  });

  it('自分で操作すれば、時間切れは起きない。ドローしたら、③の時間を数え直す', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(HUMAN_NO_PLAYABLE);
    scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS - 1000);
    expect(runner.humanDraw()).toBe(true);
    expect(snap().limitGauge).toBe(1);
    scheduler.advance(P.AFTER_DRAW_LIMIT_MS - 1);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(false);
  });

  it('進行の速さ ×2 では、ゲージも時間切れも2倍の速さ', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE, 2);
    scheduler.advance(P.TURN_START_MS / 2);
    expect(snap().stage).toBe('action');
    scheduler.advance(P.ACTION_LIMIT_MS / 4);
    expect(snap().limitGauge).toBeCloseTo(0.5, 1);
    scheduler.advance(P.ACTION_LIMIT_MS / 4);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(true);
  });

  it('途中で速さを変えても、残りの割合は変わらない', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE);
    scheduler.advance(P.TURN_START_MS + P.ACTION_LIMIT_MS / 2);
    runner.setSpeed(4);
    expect(snap().limitGauge).toBeCloseTo(0.5, 1);
    scheduler.advance(P.ACTION_LIMIT_MS / 2 / 4 - 1);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(false);
    scheduler.advance(2);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(true);
  });

  it('制限時間をオフにすると、ゲージも時間切れもない。途中でオンにすると、最初から数える', () => {
    const { runner, scheduler, snap } = setupAfterAimWindow(HUMAN_SEVERAL_PLAYABLE, 1, false);
    scheduler.advance(P.TURN_START_MS);
    expect(snap().timeLimit).toBe(false);
    expect(snap().limitGauge).toBeNull();
    scheduler.advance(P.ACTION_LIMIT_MS * 3);
    expect(snap().state.hands[HUMAN]).toHaveLength(3);
    runner.setTimeLimit(true);
    expect(snap().limitGauge).toBe(1);
    scheduler.advance(P.ACTION_LIMIT_MS);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(true);
  });

  it('CPUのターンには、ゲージは出ない', () => {
    const { scheduler, snap } = setupAfterAimWindow(CPU_STARTS);
    scheduler.advance(P.TURN_START_MS);
    expect(snap().state.currentPlayer).not.toBe(HUMAN);
    expect(snap().limitGauge).toBeNull();
  });
});

/** 人間が張り受付時間に張り、自分の②で、前のCPUがプレイした場札の受付がまだ開いている場面まで進める */
function findHumanActionWithWindow() {
  for (let seed = 1; seed < 400; seed++) {
    if (startingPlayerOf(seed) === HUMAN) continue;
    const s = setup(seed);
    let guard = 0;
    while (guard++ < 400 && s.snap().stage !== 'ended') {
      const snap = s.snap();
      if (snap.stage === 'aimWindow') s.runner.humanAim();
      if (
        snap.stage === 'action' &&
        snap.state.currentPlayer === HUMAN &&
        snap.state.phase === 'awaitAction' &&
        snap.state.dobonWindowOpen &&
        snap.state.aiming[HUMAN]
      ) {
        return s;
      }
      s.scheduler.advance(50);
    }
  }
  throw new Error('場面が見つからない');
}

describe('猶予の間は、②の制限時間が止まる(spec 6-3。T-29)', () => {
  it('自分がドボンを宣言したら、ゲージが止まり、時間切れも起きない', () => {
    const { runner, scheduler, snap } = findHumanActionWithWindow();
    scheduler.advance(P.ACTION_LIMIT_MS / 2);
    expect(snap().limitGauge!).toBeLessThan(1);
    expect(runner.humanDobon()).toBe(true);
    expect(snap().stage).toBe('grace');
    const before = snap().limitGauge!; // 宣言した時点の残り
    expect(before).toBeGreaterThan(0.4);
    scheduler.advance(P.GRACE_MS - 100);
    expect(snap().limitGauge).toBeCloseTo(before, 5);
    expect(snap().log.some((e) => e.event.type === 'timedOut')).toBe(false);
    scheduler.advance(P.GRACE_MS); // 判定が出て、ゲームが終わる。制限時間のタイマーは残らない
    scheduler.advance(P.RESULT_FLASH_MS + 100);
    expect(snap().stage).toBe('ended');
    expect(snap().limitGauge).toBeNull();
    expect(scheduler.pending()).toBe(0);
  });
});

describe('実況(コメント欄。spec 10節)', () => {
  it('CPUがカードを出したら、「ドボン受付中!」の実況に変わる。そのあとCPUが張っても、この実況を消さない', () => {
    const { scheduler, snap } = setupAfterAimWindow(CPU_STARTS, 1, false);
    scheduler.advance(P.TURN_START_MS + P.CPU_THINK_MS[1] + 1);
    const playedEvent = snap().log.map((e) => e.event).find((e) => e.type === 'played');
    if (playedEvent) {
      expect(snap().comment?.kind).toBe('played');
      expect(snap().comment?.player).toBe(playedEvent.player);
    } else {
      expect(snap().comment?.kind).toBe('drew'); // 出せなくて、ドローしたとき
    }
  });

  it('自分の番になったら「次は自分の番」', () => {
    const { scheduler, snap } = setupAfterAimWindow(HUMAN_STARTS, 1, false);
    expect(snap().comment?.kind).toBe('myTurn');
    scheduler.advance(P.TURN_START_MS);
    expect(snap().comment?.kind).toBe('myTurn');
  });

  it('自分の仮押しが失敗したら、「張れなかった」を実況で伝える(合計は言わない)', () => {
    let found = false;
    for (let seed = 1; seed < 400 && !found; seed++) {
      if (startingPlayerOf(seed) !== HUMAN) continue;
      const { runner, scheduler, snap } = setupAfterAimWindow(seed, 1, false);
      scheduler.advance(P.TURN_START_MS);
      if (!runner.humanAim()) continue; // 合計14以上では押せない
      const options = getTurnOptions(snap().state, HUMAN);
      if (options.play.ok) continue;
      if (!runner.humanDraw()) continue;
      const after = getTurnOptions(snap().state, HUMAN);
      if (after.play.ok) continue;
      if (handTotal(snap().state.hands[HUMAN]) < 14) continue;
      expect(runner.humanPass()).toBe(true);
      expect(snap().log.some((e) => e.event.type === 'aimFailed')).toBe(true);
      expect(snap().comment?.kind).toBe('aimFailed');
      expect(snap().comment).not.toHaveProperty('count');
      found = true;
    }
    expect(found).toBe(true);
  });

  it('判定の前は、誰がドボンを宣言したかを実況で言わない', () => {
    const { runner, scheduler, snap } = findHumanActionWithWindow();
    const before = snap().comment;
    expect(runner.humanDobon()).toBe(true);
    expect(snap().comment).toEqual(before);
    scheduler.advance(P.GRACE_MS + 1);
  });
});

describe('人間が何も操作しなくても、制限時間でゲームが最後まで進む(spec 11節)', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('シード %i:時間切れの自動の操作だけで、必ず終わる', (seed) => {
    const { scheduler, snap } = setup(seed, 4);
    let guard = 0;
    while (snap().stage !== 'ended' && guard++ < 100_000) scheduler.advance(100);
    expect(snap().stage).toBe('ended');
    expect(snap().state.result).not.toBeNull();
    // 人間は何も操作していないので、人間の手番はすべて時間切れの自動の操作
    const events = snap().log.map((e) => e.event);
    const humanTurns = events.filter((e) => e.type === 'turnStarted' && e.player === HUMAN).length;
    const timedOut = events.filter((e) => e.type === 'timedOut' && e.player === HUMAN).length;
    expect(timedOut).toBeGreaterThanOrEqual(Math.max(0, humanTurns - 1));
    expect(scheduler.pending()).toBe(0);
  });
});
