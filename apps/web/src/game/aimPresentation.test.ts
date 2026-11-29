import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  createGame,
  createRng,
  getTurnOptions,
  handTotal,
  playableCards,
  type Params,
} from '@dobon/core';
import { GameRunner, HUMAN, type Snapshot, type TelopKind } from './GameRunner';
import { createFakeScheduler } from './fakeScheduler';

// M8:張りまわりの見せ方(手札を伏せる・戻す、テロップ、ドボンボタンの色の移り変わり、CPUの手札の確認)

const P = DEFAULT_PARAMS;
const dealt = (seed: number) => createGame(createRng(seed)).state;

const findSeed = (predicate: (seed: number) => boolean): number => {
  for (let seed = 1; seed < 2000; seed++) if (predicate(seed)) return seed;
  throw new Error('シードが見つからない');
};

function setup(seed: number, params: Params = P) {
  const scheduler = createFakeScheduler();
  const runner = new GameRunner({ seed, scheduler, params });
  runner.start();
  return { runner, scheduler, snap: (): Snapshot => runner.getSnapshot() };
}

/** 自分が親で、配られた手札の合計が13以下で、最初のターンで出せるカードがあるシード(初期札は配りで決まる) */
const AIMING_STARTER = findSeed((s) => {
  const state = dealt(s);
  if (state.startingPlayer !== HUMAN || handTotal(state.hands[HUMAN]) > 13) return false;
  const top = state.stock[0];
  return playableCards(state.hands[HUMAN], top ?? null).length > 0 && state.hands[HUMAN].length >= 2;
});

/** 張った状態で、自分の最初のターンの②まで進める */
function aimedAtMyFirstAction() {
  const s = setup(AIMING_STARTER);
  s.scheduler.advance(100);
  expect(s.runner.humanAim()).toBe(true);
  s.scheduler.advance(P.AIM_WINDOW_MS + P.INITIAL_CARD_PAUSE_MS);
  return s;
}

describe('張った自分の手札(spec 5-5)', () => {
  it('張り受付時間に張ると、手札を伏せる。張っていなければ伏せない', () => {
    const s = setup(AIMING_STARTER);
    expect(s.snap().humanHandHidden).toBe(false);
    s.scheduler.advance(100);
    s.runner.humanAim();
    expect(s.snap().humanHandHidden).toBe(true);
  });

  it('自分のターンの①から手元に戻る。操作完了で張りが続いていれば、STILL_AIMING_DELAY_MS のあと、もう一度伏せる', () => {
    const s = aimedAtMyFirstAction();
    expect(s.snap().stage).toBe('turnStart');
    expect(s.snap().humanHandHidden).toBe(false);
    s.scheduler.advance(P.TURN_START_MS);
    expect(s.snap().stage).toBe('action');
    expect(s.snap().humanHandHidden).toBe(false);

    const card = playableCards(s.snap().state.hands[HUMAN], s.snap().state.topCard)[0]!;
    expect(s.runner.humanPlay(card)).toBe(true);
    // 操作完了の直後は、手元のまま(Still Aiming と同じころに伏せる)
    expect(s.snap().state.aiming[HUMAN]).toBe(true);
    expect(s.snap().humanHandHidden).toBe(false);
    expect(s.snap().telop).toBeNull();
    s.scheduler.advance(P.STILL_AIMING_DELAY_MS - 1);
    expect(s.snap().humanHandHidden).toBe(false);
    expect(s.snap().telop).toBeNull();
    s.scheduler.advance(1);
    expect(s.snap().humanHandHidden).toBe(true);
    expect(s.snap().telop?.kind).toBe('stillAiming');
  });

  it('自分のターンのあと、次のターンでも伏せたまま(ほかの人のターンは、伏せたまま)', () => {
    const s = aimedAtMyFirstAction();
    s.scheduler.advance(P.TURN_START_MS);
    const card = playableCards(s.snap().state.hands[HUMAN], s.snap().state.topCard)[0]!;
    s.runner.humanPlay(card);
    s.scheduler.advance(P.ACCEPT_MIN_MS + P.TURN_START_MS);
    if (s.snap().stage === 'ended') return;
    expect(s.snap().state.currentPlayer).not.toBe(HUMAN);
    expect(s.snap().humanHandHidden).toBe(true);
  });

  it('パスで張りが外れたときは、手元のまま(伏せない)。テロップは「Pass & Aim Lost」', () => {
    // 自分が親で、張れる手札(13以下)。出せるカードがなく、引いたカードも出せず、合計が14以上になる
    const seed = findSeed((s) => {
      const state = dealt(s);
      if (state.startingPlayer !== HUMAN) return false;
      const hand = state.hands[HUMAN];
      const top = state.stock[0];
      const drawn = state.stock[1];
      if (!top || !drawn || handTotal(hand) > 13) return false;
      if (playableCards(hand, top).length > 0 || playableCards([drawn], top).length > 0) return false;
      return handTotal(hand) + drawn.rank >= 14;
    });
    const s = setup(seed);
    s.scheduler.advance(100);
    s.runner.humanAim();
    s.scheduler.advance(P.AIM_WINDOW_MS + P.INITIAL_CARD_PAUSE_MS + P.TURN_START_MS);
    expect(s.snap().stage).toBe('action');
    expect(s.runner.humanDraw()).toBe(true);
    expect(s.runner.humanPass()).toBe(true);
    expect(s.snap().state.aiming[HUMAN]).toBe(false);
    expect(s.snap().humanHandHidden).toBe(false);
    expect(s.snap().telop?.kind).toBe('passAimLost');
    s.scheduler.advance(P.STILL_AIMING_DELAY_MS + P.TELOP_MS);
    expect(s.snap().humanHandHidden).toBe(false); // 張りが外れたので、ずっと手元
    expect(s.snap().telop).toBeNull(); // Still Aiming は出ない
  });

  it('パスのあとに継続するときは、「Pass」のあとに「Still Aiming」(重ならず、順番に出る)', () => {
    // 自分が親で、張れる手札。出せるカードがなく、引いたカードも出せず、合計が13以下のまま
    const seed = findSeed((s) => {
      const state = dealt(s);
      if (state.startingPlayer !== HUMAN) return false;
      const hand = state.hands[HUMAN];
      const top = state.stock[0];
      const drawn = state.stock[1];
      if (!top || !drawn || handTotal(hand) > 13) return false;
      if (playableCards(hand, top).length > 0 || playableCards([drawn], top).length > 0) return false;
      return handTotal(hand) + drawn.rank <= 13;
    });
    const s = setup(seed);
    s.scheduler.advance(100);
    s.runner.humanAim();
    s.scheduler.advance(P.AIM_WINDOW_MS + P.INITIAL_CARD_PAUSE_MS + P.TURN_START_MS);
    s.runner.humanDraw();
    expect(s.runner.humanPass()).toBe(true);
    expect(s.snap().state.aiming[HUMAN]).toBe(true);
    expect(s.snap().telop?.kind).toBe('pass');
    s.scheduler.advance(P.STILL_AIMING_DELAY_MS);
    expect(s.snap().telop?.kind).toBe('pass'); // Pass が出ている間は、待つ
    expect(s.snap().humanHandHidden).toBe(true); // 手札は、STILL_AIMING_DELAY_MS のあとに伏せる
    s.scheduler.advance(P.TELOP_MS - P.STILL_AIMING_DELAY_MS);
    expect(s.snap().telop?.kind).toBe('stillAiming');
    s.scheduler.advance(P.TELOP_MS);
    expect(s.snap().telop).toBeNull();
  });
});

describe('ドボンボタンの色(spec 6-2)', () => {
  it('張った直後は、DOBON_FADE_MS のあいだ「移っている最中」になる', () => {
    const s = setup(AIMING_STARTER);
    s.scheduler.advance(100);
    expect(s.snap().dobonFading).toBe(false);
    s.runner.humanAim();
    expect(s.snap().dobonFading).toBe(true);
    s.scheduler.advance(P.DOBON_FADE_MS - 1);
    expect(s.snap().dobonFading).toBe(true);
    s.scheduler.advance(1);
    expect(s.snap().dobonFading).toBe(false);
  });
});

describe('テロップ(spec 5-3)', () => {
  /** CPU だけの展開を、人間は張らずに最後まで進めて、出たテロップを集める */
  function collectTelops(seed: number) {
    const s = setup(seed);
    const seen: { kind: TelopKind; from: number; to: number }[] = [];
    let current: { kind: TelopKind; id: number; from: number } | null = null;
    for (let i = 0; i < 20_000 && s.snap().stage !== 'ended'; i++) {
      // 人間は、出せれば出す・出せなければドロー・パス(張らない)
      const snap = s.snap();
      if (snap.stage === 'action' && snap.state.currentPlayer === HUMAN) {
        const options = getTurnOptions(snap.state, HUMAN);
        const first = playableCards(snap.state.hands[HUMAN], snap.state.topCard)[0];
        if (options.play.ok && first) s.runner.humanPlay(first);
        else if (options.draw.ok) s.runner.humanDraw();
        else if (options.pass.ok) s.runner.humanPass();
      }
      s.scheduler.advance(10);
      const telop = s.snap().telop;
      if (telop && (!current || current.id !== telop.id)) {
        if (current) seen.push({ kind: current.kind, from: current.from, to: s.scheduler.now() });
        current = { kind: telop.kind, id: telop.id, from: s.scheduler.now() };
      } else if (!telop && current) {
        seen.push({ kind: current.kind, from: current.from, to: s.scheduler.now() });
        current = null;
      }
    }
    return seen;
  }

  const runs = Array.from({ length: 60 }, (_, i) => collectTelops(i + 1));
  const kinds = new Set(runs.flat().map((t) => t.kind));

  it('Pass / Still Aiming / Pass & Aim Lost が、実際の展開で出る', () => {
    // 「Aim Lost」(プレイで解除)は、ミニマムルールでは起きない:プレイは手札を減らす(ドローしたあとも、
    // 残る手札は元の手札かドローしたカードの1枚ぶんなので、13以下)。起きるのは、パスで解除されるときだけ
    expect([...kinds].sort()).toEqual(['pass', 'passAimLost', 'stillAiming']);
  });

  it('テロップは、それぞれ TELOP_MS のあいだ出る(重ならず、順番に出る)', () => {
    for (const run of runs) {
      for (const t of run) {
        expect(t.to - t.from).toBeGreaterThanOrEqual(P.TELOP_MS - 20);
        expect(t.to - t.from).toBeLessThanOrEqual(P.TELOP_MS + 20);
      }
    }
  });
});

describe('CPUの手札の確認(spec 7節)', () => {
  /** CPU の確認の動きを、ふだんより出やすくして、動きを観察する */
  const oftenPeek: Params = { ...P, CPU_PEEK_BASE_RATE: 0.6, CPU_PEEK_BONUS_RATE: 0.3 };
  const neverPeek: Params = { ...P, CPU_PEEK_BASE_RATE: 0, CPU_PEEK_BONUS_RATE: 0 };

  function run(seed: number, params: Params) {
    const s = setup(seed, params);
    const peeks: { player: number; ms: number }[] = [];
    const started: Record<number, number> = {};
    let violation = '';
    for (let i = 0; i < 40_000 && s.snap().stage !== 'ended'; i++) {
      const snap = s.snap();
      if (snap.stage === 'action' && snap.state.currentPlayer === HUMAN) {
        const options = getTurnOptions(snap.state, HUMAN);
        const first = playableCards(snap.state.hands[HUMAN], snap.state.topCard)[0];
        if (options.play.ok && first) s.runner.humanPlay(first);
        else if (options.draw.ok) s.runner.humanDraw();
        else if (options.pass.ok) s.runner.humanPass();
      }
      s.scheduler.advance(10);
      const now = s.scheduler.now();
      const after = s.snap();
      after.cpuPeeking.forEach((on, player) => {
        if (on && started[player] === undefined) {
          started[player] = now;
          if (!after.state.aiming[player]) violation = `張っていない ${player} が確認した`;
          if (after.state.currentPlayer === player) violation = `自分のターンの ${player} が確認した`;
          if (player === HUMAN) violation = '自分が CPU の確認をした';
        } else if (!on && started[player] !== undefined) {
          peeks.push({ player, ms: now - started[player]! });
          delete started[player];
        }
      });
    }
    return { result: s.snap().state.result, turns: s.snap().state.turnCount, peeks, violation };
  }

  it('張っているCPUが、他の人のターンに、手札を確認する。確認の時間は CPU_PEEK_MS の範囲', () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => run(seed, oftenPeek));
    const peeks = all.flatMap((r) => r.peeks);
    expect(peeks.length).toBeGreaterThan(0);
    for (const r of all) expect(r.violation).toBe('');
    for (const p of peeks) {
      expect(p.ms).toBeGreaterThanOrEqual(P.CPU_PEEK_MS[0] - 20);
      expect(p.ms).toBeLessThanOrEqual(P.CPU_PEEK_MS[1] + 20);
    }
  });

  it('T-33 確認の動きがあってもなくても、同じシードなら、ゲームの展開は変わらない', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const a = run(seed, oftenPeek);
      const b = run(seed, neverPeek);
      expect(b.peeks).toHaveLength(0);
      expect(a.result).toEqual(b.result);
      expect(a.turns).toBe(b.turns);
    }
  });
});
