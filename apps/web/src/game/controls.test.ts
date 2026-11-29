import { describe, expect, it } from 'vitest';
import { getPlayerView, type Card, type GameState, type Rank, type Suit } from '@dobon/core';
import { getHumanControls } from './controls';
import type { Snapshot, Stage } from './GameRunner';

const c = (suit: Suit, rank: Rank): Card => ({ suit, rank });

function snapshot(overrides: Partial<GameState>, stage: Stage = 'action'): Snapshot {
  const state: GameState = {
    stock: [c('S', 13)],
    hands: [[c('H', 5), c('D', 3), c('C', 2)], [c('C', 4)], [c('C', 4)], [c('C', 4)]],
    discard: [c('H', 9)],
    topCard: c('H', 9),
    topCardPlayedBy: 3,
    startingPlayer: 0,
    currentPlayer: 0,
    phase: 'awaitAction',
    aiming: [false, false, false, false],
    provisionalAim: [false, false, false, false],
    aimingAtTurnStart: false,
    dobonWindowOpen: false,
    declarations: [],
    turnCount: 1,
    result: null,
    ...overrides,
  };
  return { state, view: getPlayerView(state, 0), stage, log: [],
    comment: null,
    telop: null,
    humanHandHidden: false,
    cpuPeeking: [false, false, false, false],
    dobonFading: false,
    countdown: null,
    aimGauge: null,
    limitGauge: null,
    timeLimit: true,
    seed: 1,
    speed: 1,
  };
}

describe('カードの状態(spec 4-4)', () => {
  const snap = snapshot({});
  const hand = snap.state.hands[0];

  it('選んでいないとき:出せるカードは選べる、出せないカードは暗い', () => {
    const controls = getHumanControls(snap, hand, null);
    expect(controls.cardStates).toEqual(['selectable', 'unplayable', 'unplayable']);
  });

  it('1枚選ぶと、そのカードは selected、他の出せるカードは blocked(点線)、出せないカードは暗いまま', () => {
    const two = snapshot({ hands: [[c('H', 5), c('H', 7), c('D', 3)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] });
    const controls = getHumanControls(two, two.state.hands[0], c('H', 5));
    expect(controls.cardStates).toEqual(['selected', 'blocked', 'unplayable']);
  });

  it('自分の番でないときは、どのカードも選べない', () => {
    const other = snapshot({ currentPlayer: 1 });
    expect(getHumanControls(other, hand, null).cardStates).toEqual(['unplayable', 'unplayable', 'unplayable']);
  });

  it('①(ターン開始の表示中)は、まだ選べない', () => {
    const controls = getHumanControls(snapshot({}, 'turnStart'), hand, null);
    expect(controls.cardStates).toEqual(['unplayable', 'unplayable', 'unplayable']);
    expect(controls.draw.enabled).toBe(false);
  });

  it('手札が1枚のときは、出せるカードでも暗い(先にドロー)', () => {
    const one = snapshot({ hands: [[c('H', 5)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] });
    const controls = getHumanControls(one, one.state.hands[0], null);
    expect(controls.cardStates).toEqual(['unplayable']);
    expect(controls.play.reason).toBe('mustDrawFirst');
    expect(controls.draw.enabled).toBe(true);
  });
});

describe('ボタンと、押せない理由(spec 4-3)', () => {
  it('② 出せるカードあり:カードを選ぶまでプレイは押せない(理由なし)。選ぶと押せる', () => {
    const snap = snapshot({});
    const hand = snap.state.hands[0];
    const none = getHumanControls(snap, hand, null);
    expect(none.play).toEqual({ enabled: false, reason: 'selectCard' });
    expect(none.draw).toEqual({ enabled: false, reason: 'hasPlayableCard' });
    expect(none.pass).toEqual({ enabled: false, reason: 'drawFirst' });
    expect(getHumanControls(snap, hand, c('H', 5)).play).toEqual({ enabled: true, reason: null });
  });

  it('② 出せるカードなし', () => {
    const snap = snapshot({ hands: [[c('D', 3), c('C', 2)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] });
    const controls = getHumanControls(snap, snap.state.hands[0], null);
    expect(controls.play.reason).toBe('noPlayableCard');
    expect(controls.draw.enabled).toBe(true);
    expect(controls.pass.reason).toBe('drawFirst');
  });

  it('③ ドローのあと:出せるなら、ドローは1回だけ・パスは出せるカードがあります', () => {
    const snap = snapshot({ phase: 'afterDraw' });
    const controls = getHumanControls(snap, snap.state.hands[0], null);
    expect(controls.draw.reason).toBe('alreadyDrew');
    expect(controls.pass.reason).toBe('hasPlayableCard');
  });

  it('③ ドローのあと、出せなければパスできる', () => {
    const snap = snapshot({
      phase: 'afterDraw',
      hands: [[c('D', 3), c('C', 2)], [c('C', 4)], [c('C', 4)], [c('C', 4)]],
    });
    const controls = getHumanControls(snap, snap.state.hands[0], null);
    expect(controls.pass.enabled).toBe(true);
    expect(controls.play.reason).toBe('noPlayableCard');
  });

  it('自分の番でないときは、「自分の番ではありません」', () => {
    const controls = getHumanControls(snapshot({ currentPlayer: 2 }), [c('H', 5)], null);
    expect(controls.play).toEqual({ enabled: false, reason: 'notYourTurn' });
    expect(controls.draw.reason).toBe('notYourTurn');
    expect(controls.pass.reason).toBe('notYourTurn');
    expect(controls.main).toEqual({ kind: 'aim', enabled: false, reason: 'notYourTurn' });
  });

  it('張りボタンは、合計14以上だと理由が出る', () => {
    const big = snapshot({ hands: [[c('S', 13), c('S', 2)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] });
    expect(getHumanControls(big, big.state.hands[0], null).main).toEqual({
      kind: 'aim',
      enabled: false,
      reason: 'totalTooHigh',
    });
  });
});

describe('T-24 張りボタン:選択していないカードの合計が13以下のときだけ押せる(画面側)', () => {
  // 合計16:H5 + D3... ではなく、場札 H9 に出せる H8 を使う(16 = H8 + C5 + C3)
  const snap = snapshot({ hands: [[c('H', 8), c('C', 5), c('C', 3)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] });
  const hand = snap.state.hands[0];
  const aim = (selected: Card | null) => getHumanControls(snap, hand, selected).main;

  it('何も選んでいなければ全体の合計(16)で見て、押せない', () => {
    expect(aim(null)).toEqual({ kind: 'aim', enabled: false, reason: 'totalTooHigh' });
  });
  it('出すと13以下になるカードを選ぶと、押せる。選択を外すと、また押せない', () => {
    expect(aim(c('H', 8))).toEqual({ kind: 'aim', enabled: true, reason: null }); // 16 - 8 = 8
    expect(aim(null)).toEqual({ kind: 'aim', enabled: false, reason: 'totalTooHigh' });
  });
  it('仮押しのあとは、選択を変えて14以上になっても「張り(予約中)」のまま(取り消せない)', () => {
    const pressed = snapshot({
      hands: [[c('H', 8), c('H', 2), c('C', 9)], [c('C', 4)], [c('C', 4)], [c('C', 4)]],
      provisionalAim: [true, false, false, false],
    });
    expect(getHumanControls(pressed, pressed.state.hands[0], c('H', 2)).main).toEqual({ kind: 'aimReserved' });
    expect(getHumanControls(pressed, pressed.state.hands[0], null).main).toEqual({ kind: 'aimReserved' });
  });
  it('自分が操作できない間(①など)に選択が残っていても、張りの判定には使わない', () => {
    const turnStart = snapshot(
      { hands: [[c('H', 8), c('C', 5), c('C', 3)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] },
      'turnStart',
    );
    expect(getHumanControls(turnStart, hand, c('H', 8)).main).toEqual({ kind: 'aim', enabled: false, reason: null });
  });
});

describe('メインボタン(張り / ドボン)の状態(wireframe.html の下の表)', () => {
  const main = (overrides: Partial<GameState>, stage: Stage = 'action') => {
    const snap = snapshot(overrides, stage);
    return getHumanControls(snap, snap.state.hands[0], null).main;
  };
  const small = [[c('H', 5), c('D', 3)], [c('C', 4)], [c('C', 4)], [c('C', 4)]] as const;

  it('張っていない・合計13以下・張れる時間 → 「張り」(押せる)', () => {
    expect(main({ hands: small })).toEqual({ kind: 'aim', enabled: true, reason: null });
    expect(main({ hands: small, phase: 'aimWindow', topCardPlayedBy: null }, 'aimWindow')).toEqual({
      kind: 'aim',
      enabled: true,
      reason: null,
    });
    expect(main({ hands: small, phase: 'accept' }, 'accept')).toEqual({ kind: 'aim', enabled: true, reason: null });
  });

  it('張れない時間 → 「張り」グレー+理由(自分のターンのみ)。①の間は理由なし', () => {
    expect(main({ hands: small, currentPlayer: 2 })).toEqual({ kind: 'aim', enabled: false, reason: 'notYourTurn' });
    expect(main({ hands: small }, 'turnStart')).toEqual({ kind: 'aim', enabled: false, reason: null });
  });

  it('仮押し中(②③) → 「張り(予約中)」', () => {
    expect(main({ hands: small, provisionalAim: [true, false, false, false] })).toEqual({ kind: 'aimReserved' });
  });

  it('張り中・ドボン受付中・他の人のカード → 「ドボン」(上フリックで宣言できる)', () => {
    expect(
      main({ hands: small, aiming: [true, false, false, false], dobonWindowOpen: true, topCardPlayedBy: 2 }),
    ).toEqual({ kind: 'dobon', mode: 'ready', reason: null });
  });

  it('張り中・受付の時間外 → 「ドボン」グレー', () => {
    expect(
      main({ hands: small, aiming: [true, false, false, false], dobonWindowOpen: false, topCardPlayedBy: 2 }),
    ).toEqual({ kind: 'dobon', mode: 'closed', reason: 'dobonClosed' });
  });

  it('張り中・初期札 / 自分のカード → グレー。タップしたときの理由が、それぞれ違う(spec 6-2)', () => {
    const aiming = [true, false, false, false] as const;
    expect(main({ hands: small, aiming, topCardPlayedBy: null })).toEqual({
      kind: 'dobon',
      mode: 'notTarget',
      reason: 'initialCard',
    });
    expect(main({ hands: small, aiming, dobonWindowOpen: true, topCardPlayedBy: 0 })).toEqual({
      kind: 'dobon',
      mode: 'notTarget',
      reason: 'ownCard',
    });
  });

  it('宣言ずみ → 「判定待ち…」', () => {
    expect(
      main(
        { hands: small, aiming: [true, false, false, false], dobonWindowOpen: true, topCardPlayedBy: 2, declarations: [0] },
        'grace',
      ),
    ).toEqual({ kind: 'dobon', mode: 'judging', reason: 'resolutionPending' });
  });

  it('猶予の間(他の人が宣言したあと)も、まだ宣言していなければ、フリックできる(同じ判定に含まれる)', () => {
    expect(
      main(
        { hands: small, aiming: [true, false, false, false], dobonWindowOpen: true, topCardPlayedBy: 2, declarations: [1] },
        'grace',
      ),
    ).toEqual({ kind: 'dobon', mode: 'ready', reason: null });
  });

  it('猶予の間は、プレイ・ドロー・パスの理由が「判定中」になる(自分の番のとき)', () => {
    const snap = snapshot(
      { phase: 'awaitAction', dobonWindowOpen: true, topCardPlayedBy: 3, declarations: [2], aiming: [false, false, true, false] },
      'grace',
    );
    const controls = getHumanControls(snap, snap.state.hands[0], null);
    expect(controls.play).toEqual({ enabled: false, reason: 'resolutionPending' });
    expect(controls.draw).toEqual({ enabled: false, reason: 'resolutionPending' });
    expect(controls.pass).toEqual({ enabled: false, reason: 'resolutionPending' });
  });

  it('ゲームが終わったあとは、ドボンできない(グレー)', () => {
    expect(
      main(
        {
          hands: small,
          aiming: [true, false, false, false],
          dobonWindowOpen: false,
          topCardPlayedBy: 2,
          phase: 'finished',
          result: { type: 'noContest' },
        },
        'ended',
      ),
    ).toEqual({ kind: 'dobon', mode: 'closed', reason: 'dobonClosed' });
  });
});
