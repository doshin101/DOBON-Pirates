import { describe, expect, it } from 'vitest';
import { chooseForcedPlayCard, planTimeout } from './timeout';
import { c, errorOf, hand, makeState, run } from './test-helpers';

describe('強制プレイのカードの選び方(turn-flow 5節)', () => {
  it('選択中のカードがあれば、そのカード(数字が小さくても)', () => {
    expect(chooseForcedPlayCard(hand('H3', 'S9', 'D9'), c('H3'))).toEqual(c('H3'));
  });
  it('選択していなければ、数字が大きいカード', () => {
    expect(chooseForcedPlayCard(hand('H3', 'D12', 'S9'))).toEqual(c('D12'));
  });
  it('同じ数字なら、スペード > ハート > ダイヤ > クラブ', () => {
    expect(chooseForcedPlayCard(hand('C5', 'D5', 'H5', 'S5'))).toEqual(c('S5'));
    expect(chooseForcedPlayCard(hand('C5', 'D5', 'H5'))).toEqual(c('H5'));
    expect(chooseForcedPlayCard(hand('C5', 'D5'))).toEqual(c('D5'));
  });
  it('出せるカードの中に、選択中のカードがなければ、選択は使わない', () => {
    expect(chooseForcedPlayCard(hand('H3', 'S9'), c('C1'))).toEqual(c('S9'));
  });
  it('出せるカードがなければ null', () => {
    expect(chooseForcedPlayCard([])).toBeNull();
  });
});

describe('T-28 時間切れの自動の操作', () => {
  // 場札 H9
  it('②で出せるカードがある:強制プレイ(選択中のカード)', () => {
    const state = makeState({ hands: [hand('H3', 'D9', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done, events } = run(state, { type: 'timeout', player: 0, selected: c('H3') });
    expect(done.topCard).toEqual(c('H3'));
    expect(events[0]).toEqual({ type: 'timedOut', player: 0, kind: 'forcedPlay' });
    expect(events).toContainEqual({ type: 'played', player: 0, card: c('H3') });
    expect(done.phase).toBe('accept');
    expect(done.dobonWindowOpen).toBe(true); // 普通のプレイと同じ扱い(受付が始まる)
  });

  it('②で出せるカードがある:選択していなければ、数字が大きいカード → 同じならスペード優先', () => {
    const state = makeState({ hands: [hand('H3', 'D9', 'S9', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done } = run(state, { type: 'timeout', player: 0 });
    expect(done.topCard).toEqual(c('S9'));
  });

  it('②で出せるカードがない:自動でドロー(③に進む。操作完了ではない)', () => {
    const state = makeState({ hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done, events } = run(state, { type: 'timeout', player: 0 });
    expect(events.map((e) => e.type)).toEqual(['timedOut', 'drew']);
    expect(events[0]).toEqual({ type: 'timedOut', player: 0, kind: 'autoDraw' });
    expect(done.phase).toBe('afterDraw');
    expect(done.hands[0]).toHaveLength(3);
  });

  it('②で手札が1枚:出せるカードがあっても、自動でドロー', () => {
    const state = makeState({ hands: [hand('H3'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done, events } = run(state, { type: 'timeout', player: 0 });
    expect(events[0]).toEqual({ type: 'timedOut', player: 0, kind: 'autoDraw' });
    expect(done.phase).toBe('afterDraw');
  });

  it('③で出せるカードがある:強制プレイ。出せるカードがない:自動でパス', () => {
    const withPlayable = makeState({
      phase: 'afterDraw',
      hands: [hand('H3', 'D2'), hand('C4'), hand('C4'), hand('C4')],
    });
    const played = run(withPlayable, { type: 'timeout', player: 0 });
    expect(played.events[0]).toEqual({ type: 'timedOut', player: 0, kind: 'forcedPlay' });
    expect(played.state.topCard).toEqual(c('H3'));

    const none = makeState({ phase: 'afterDraw', hands: [hand('D3', 'D2'), hand('C4'), hand('C4'), hand('C4')] });
    const passed = run(none, { type: 'timeout', player: 0 });
    expect(passed.events.map((e) => e.type)).toEqual(['timedOut', 'passed']);
    expect(passed.events[0]).toEqual({ type: 'timedOut', player: 0, kind: 'autoPass' });
    expect(passed.state.phase).toBe('accept');
    expect(passed.state.dobonWindowOpen).toBe(false); // パスでは受付は始まらない
  });

  it('自動の操作の前に、前のカードの受付が閉じる(自動ドローも、人間のドローと同じ)', () => {
    const state = makeState({
      hands: [hand('D3', 'C2'), hand('C4', 'C5'), hand('C4'), hand('C4')],
      dobonWindowOpen: true,
      topCardPlayedBy: 3,
    });
    const { state: done, events } = run(state, { type: 'timeout', player: 0 });
    expect(done.dobonWindowOpen).toBe(false);
    expect(events).toContainEqual({ type: 'dobonWindowClosed' });
  });

  it('仮押しは、自動の操作の操作完了の合計で決まる(確定)', () => {
    const state = makeState({ hands: [hand('H3', 'D2', 'C1'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: pressed } = run(state, { type: 'aim', player: 0 }); // 合計6で仮押し
    const { state: done, events } = run(pressed, { type: 'timeout', player: 0 });
    expect(done.aiming[0]).toBe(true);
    expect(events).toContainEqual({ type: 'aimed', player: 0, source: 'provisional' });
  });

  it('仮押しは、自動の操作の操作完了の合計で決まる(失敗)', () => {
    // 合計13で仮押し → 時間切れの自動ドロー(SK=13 → 26)→ もう一度時間切れ(自動パス) → 失敗
    const state = makeState({ hands: [hand('D8', 'C5'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: pressed } = run(state, { type: 'aim', player: 0 });
    const drawn = run(pressed, { type: 'timeout', player: 0 });
    expect(drawn.state.provisionalAim[0]).toBe(true); // ドローは操作完了ではない
    const { state: done, events } = run(drawn.state, { type: 'timeout', player: 0 });
    expect(done.aiming[0]).toBe(false);
    expect(done.provisionalAim[0]).toBe(false);
    expect(events).toContainEqual({ type: 'aimFailed', player: 0, handTotal: 26 });
  });

  it('張っている人が時間切れでパスして14以上なら、自動解除', () => {
    const state = makeState({
      phase: 'afterDraw',
      aiming: [true, false, false, false],
      hands: [hand('D8', 'D7'), hand('C4'), hand('C4'), hand('C4')],
    });
    const { state: done, events } = run(state, { type: 'timeout', player: 0 });
    expect(done.aiming[0]).toBe(false);
    expect(events).toContainEqual({ type: 'aimLost', player: 0, handTotal: 15 });
  });

  it('自動ドローが必要で山札が0枚:先に判定し、成立しなければ引き分け(M-6)', () => {
    const state = makeState({ stock: [], hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done } = run(state, { type: 'timeout', player: 0 });
    expect(done.result).toEqual({ type: 'noContest' });
  });

  it('自動ドローが必要で山札が0枚:宣言があれば、先にドボンの判定', () => {
    const state = makeState({
      stock: [],
      currentPlayer: 1,
      topCardPlayedBy: 0,
      dobonWindowOpen: true,
      declarations: [2],
      aiming: [false, false, true, false],
      hands: [hand('D3'), hand('D3', 'C2'), hand('C4', 'C5'), hand('C4')],
    });
    const { state: done } = run(state, { type: 'timeout', player: 1 });
    expect(done.result).toEqual({ type: 'dobon', winner: 2, loser: 0 });
  });

  it('時間切れを受け付けない場面:手番以外・張り受付時間・④・終了後・判定待ち', () => {
    const state = makeState();
    expect(errorOf(state, { type: 'timeout', player: 1 })).toBe('notYourTurn');
    expect(errorOf(makeState({ phase: 'accept' }), { type: 'timeout', player: 0 })).toBe('wrongPhase');
    expect(errorOf(makeState({ phase: 'aimWindow' }), { type: 'timeout', player: 0 })).toBe('wrongPhase');
    expect(errorOf(makeState({ phase: 'finished' }), { type: 'timeout', player: 0 })).toBe('gameFinished');
    // 猶予の間(宣言あり)は、時間を止める約束。操作も受け付けない
    const pending = makeState({
      hands: [hand('H3', 'D9'), hand('C4', 'C5'), hand('C4'), hand('C4')],
      dobonWindowOpen: true,
      topCardPlayedBy: 3,
      declarations: [1],
      aiming: [false, true, false, false],
    });
    expect(errorOf(pending, { type: 'timeout', player: 0 })).toBe('resolutionPending');
  });

  it('planTimeout は、状態を変えずに、何が起きるかを教える', () => {
    const state = makeState({ hands: [hand('H3', 'D9', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    expect(planTimeout(state, 0, null)).toEqual({ kind: 'forcedPlay', card: c('D9') });
    expect(planTimeout(state, 1, null)).toBeNull();
    expect(planTimeout(makeState({ phase: 'accept' }), 0, null)).toBeNull();
  });
});

describe('T-29(core側)猶予の間は、時間切れの自動の操作も止まる', () => {
  it('宣言があって判定待ちの間、②の時間切れの自動の操作は受け付けない', () => {
    const state = makeState({
      hands: [hand('H3', 'D9'), hand('C4', 'C5'), hand('C4'), hand('C4')],
      dobonWindowOpen: true,
      topCardPlayedBy: 3,
      declarations: [1],
      aiming: [false, true, false, false],
    });
    expect(errorOf(state, { type: 'timeout', player: 0 })).toBe('resolutionPending');
    // 判定が済む(宣言が無効で受付が閉じる)と、また受け付ける、は画面側(M9)でつなぐ
  });
});
