import { describe, expect, it } from 'vitest';
import { checkAim, getTurnOptions } from './checks';
import { c, errorOf, hand, makeState, run } from './test-helpers';

describe('T-06 仮押し:操作完了の合計で、確定か失敗', () => {
  it('合計13以下で操作完了 → 張り確定', () => {
    const state = makeState({ hands: [hand('H5', 'D3', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: pressed, events: e1 } = run(state, { type: 'aim', player: 0 });
    expect(pressed.aiming[0]).toBe(false); // まだ確定していない
    expect(pressed.provisionalAim[0]).toBe(true);
    expect(e1).toEqual([{ type: 'aimPressed', player: 0 }]);

    const { state: done, events: e2 } = run(pressed, { type: 'play', player: 0, card: c('H5') });
    expect(done.aiming[0]).toBe(true);
    expect(done.provisionalAim[0]).toBe(false);
    expect(e2).toContainEqual({ type: 'aimed', player: 0, source: 'provisional' });
  });

  it('操作完了の合計が14以上 → 失敗', () => {
    const state = makeState({ hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done, events } = run(
      state,
      { type: 'aim', player: 0 }, // 合計5で仮押し
      { type: 'draw', player: 0 }, // SK(13)を引いて合計18
      { type: 'pass', player: 0 },
    );
    expect(done.aiming[0]).toBe(false);
    expect(done.provisionalAim[0]).toBe(false);
    expect(events).toContainEqual({ type: 'aimFailed', player: 0, handTotal: 18 });
  });

  it('操作の途中で14以上でも、操作完了の合計が13以下なら確定する', () => {
    const state = makeState({
      hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')],
      stock: [c('H13')], // 引くと合計18だが、出せるカード(ハート)
    });
    const { state: done } = run(
      state,
      { type: 'aim', player: 0 },
      { type: 'draw', player: 0 },
      { type: 'play', player: 0, card: c('H13') },
    );
    expect(done.aiming[0]).toBe(true);
  });

  it('押した時点の合計が14以上なら、仮押しできない', () => {
    const state = makeState({ hands: [hand('D8', 'C9'), hand('C4'), hand('C4'), hand('C4')] });
    expect(errorOf(state, { type: 'aim', player: 0 })).toBe('totalTooHigh');
  });

  it('自分のターン以外では、張れない。同じ人は2回押せない', () => {
    const state = makeState();
    expect(errorOf(state, { type: 'aim', player: 1 })).toBe('notYourTurn');
    const { state: pressed } = run(state, { type: 'aim', player: 0 });
    expect(errorOf(pressed, { type: 'aim', player: 0 })).toBe('alreadyAiming');
  });
});

describe('開始時の初張り', () => {
  const start = makeState({
    phase: 'aimWindow',
    topCardPlayedBy: null,
    hands: [hand('D8', 'C9'), hand('C4', 'C5'), hand('C4'), hand('C4', 'C2', 'C1')],
  });
  it('全員が、押した時点の合計(13以下)で確定する', () => {
    const { state, events } = run(start, { type: 'aim', player: 1 }, { type: 'aim', player: 3 });
    expect(state.aiming).toEqual([false, true, false, true]);
    expect(events[0]).toEqual({ type: 'aimed', player: 1, source: 'first' });
  });
  it('合計14以上は張れない', () => {
    expect(errorOf(start, { type: 'aim', player: 0 })).toBe('totalTooHigh');
  });
});

describe('T-07 自動解除と、張り直し', () => {
  it('張っている人の操作完了の合計が14以上 → 自動解除', () => {
    const state = makeState({
      hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')],
      aiming: [true, false, false, false],
    });
    const { state: done, events } = run(
      state,
      { type: 'draw', player: 0 }, // 引いても、操作完了まで張りは続く
      { type: 'pass', player: 0 },
    );
    expect(done.aiming[0]).toBe(false);
    expect(events).toContainEqual({ type: 'aimLost', player: 0, handTotal: 18 });
  });

  it('解除のあと、合計が13以下に戻っても、自動では張り直されない', () => {
    // 解除された人が次のターンに出して、合計が13以下に戻った場面
    const state = makeState({
      hands: [hand('H13', 'D3', 'C2'), hand('C4'), hand('C4'), hand('C4')], // 合計18、張っていない
    });
    const { state: done, events } = run(state, { type: 'play', player: 0, card: c('H13') });
    expect(done.aiming[0]).toBe(false);
    expect(events.map((e) => e.type)).not.toContain('aimed');
  });

  it('操作の途中で14以上でも、完了の合計が13以下なら、解除されない', () => {
    const state = makeState({
      hands: [hand('D3', 'C2'), hand('C4'), hand('C4'), hand('C4')],
      stock: [c('H13')],
      aiming: [true, false, false, false],
    });
    const { state: done } = run(
      state,
      { type: 'draw', player: 0 },
      { type: 'play', player: 0, card: c('H13') },
    );
    expect(done.aiming[0]).toBe(true);
  });
});

describe('T-08 ④の張りは、押した時点の合計で決まる', () => {
  it('合計13以下なら、すぐ確定する', () => {
    const state = makeState({
      phase: 'accept',
      hands: [hand('H5', 'D3'), hand('C4'), hand('C4'), hand('C4')],
    });
    const { state: done, events } = run(state, { type: 'aim', player: 0 });
    expect(done.aiming[0]).toBe(true);
    expect(events).toEqual([{ type: 'aimed', player: 0, source: 'immediate' }]);
  });
  it('合計14以上なら、押せない', () => {
    const state = makeState({
      phase: 'accept',
      hands: [hand('SK', 'S2'), hand('C4'), hand('C4'), hand('C4')],
    });
    expect(errorOf(state, { type: 'aim', player: 0 })).toBe('totalTooHigh');
  });
  it('プレイした直後(④)に張れて、プレイした人がドボンされても張りは変わらない', () => {
    const state = makeState({ hands: [hand('H5', 'D3'), hand('C4'), hand('C4'), hand('C4')] });
    const { state: done } = run(
      state,
      { type: 'play', player: 0, card: c('H5') },
      { type: 'aim', player: 0 },
    );
    expect(done.aiming[0]).toBe(true);
  });
});

describe('継続(stillAiming)', () => {
  it('張った状態でターンを始め、終了でも張っていたら、継続', () => {
    const state = makeState({
      phase: 'accept',
      aiming: [true, false, false, false],
      aimingAtTurnStart: true,
    });
    const { events } = run(state, { type: 'endTurn' });
    expect(events).toContainEqual({ type: 'stillAiming', player: 0 });
  });
  it('ターンの途中で張った人は、継続ではない', () => {
    const state = makeState({
      phase: 'accept',
      aiming: [true, false, false, false],
      aimingAtTurnStart: false,
    });
    const { events } = run(state, { type: 'endTurn' });
    expect(events.map((e) => e.type)).not.toContain('stillAiming');
  });
  it('ターンの途中で解除された人は、継続ではない', () => {
    const state = makeState({ phase: 'accept', aiming: [false, false, false, false], aimingAtTurnStart: true });
    const { events } = run(state, { type: 'endTurn' });
    expect(events.map((e) => e.type)).not.toContain('stillAiming');
  });
});

describe('T-24 張りボタン:選択していないカードの合計が13以下のときだけ押せる', () => {
  // 場札 H9。手札の合計は 19(H8 + H2 + C9)
  const state = makeState({ hands: [hand('H8', 'H2', 'C9'), hand('C4'), hand('C4'), hand('C4')] });

  it('何も選んでいなければ、手札全体の合計で決まる', () => {
    expect(checkAim(state, 0).ok).toBe(false);
    expect(checkAim(state, 0, null)).toEqual({ ok: false, reason: 'totalTooHigh' });
  });

  it('選んだカードを除いた合計が13以下なら押せる。選び直すたびに変わる', () => {
    expect(checkAim(state, 0, c('H8')).ok).toBe(true); // 19 - 8 = 11
    expect(checkAim(state, 0, c('H2')).ok).toBe(false); // 19 - 2 = 17
    expect(checkAim(state, 0, c('H8')).ok).toBe(true); // 選び直し
    expect(checkAim(state, 0, null).ok).toBe(false); // 解除したら、また押せない
  });

  it('13ちょうどは押せる。14は押せない', () => {
    const s = makeState({ hands: [hand('H8', 'C6', 'C7'), hand('C4'), hand('C4'), hand('C4')] }); // 21
    expect(checkAim(s, 0, c('H8')).ok).toBe(true); // 13
    const s2 = makeState({ hands: [hand('H7', 'C7', 'C7'), hand('C4'), hand('C4'), hand('C4')] }); // 21
    expect(checkAim(s2, 0, c('H7')).ok).toBe(false); // 14
  });

  it('画面のボタン一覧(getTurnOptions)にも、選択が反映される', () => {
    expect(getTurnOptions(state, 0).aim.ok).toBe(false);
    expect(getTurnOptions(state, 0, c('H8')).aim.ok).toBe(true);
  });

  it('操作として渡したときも、選択を除いた合計で受け付ける(仮押しになる)', () => {
    expect(errorOf(state, { type: 'aim', player: 0 })).toBe('totalTooHigh');
    expect(errorOf(state, { type: 'aim', player: 0, selected: c('H2') })).toBe('totalTooHigh');
    const { state: pressed, events } = run(state, { type: 'aim', player: 0, selected: c('H8') });
    expect(pressed.provisionalAim[0]).toBe(true);
    expect(events).toEqual([{ type: 'aimPressed', player: 0 }]);
  });

  it('③(ドローのあと)も同じ。手札にないカードを選んだことにされても、全体の合計で見る', () => {
    expect(checkAim(state, 0, c('SK')).ok).toBe(false);
    const drawn = run(makeState({ hands: [hand('D8', 'D2'), hand('C4'), hand('C4'), hand('C4')] }), {
      type: 'draw',
      player: 0,
    }).state; // SK(13)を引いて合計23
    expect(drawn.phase).toBe('afterDraw');
    expect(checkAim(drawn, 0).ok).toBe(false);
    expect(checkAim(drawn, 0, c('SK')).ok).toBe(true); // 10
  });

  it('張り受付時間と④では、選択は関係なく、押した時点の全体の合計で決まる', () => {
    const accept = makeState({ phase: 'accept', hands: [hand('H8', 'H2', 'C9'), hand('C4'), hand('C4'), hand('C4')] });
    expect(checkAim(accept, 0, c('H8')).ok).toBe(false);
    const window = makeState({
      phase: 'aimWindow',
      topCard: null,
      topCardPlayedBy: null,
      hands: [hand('H8', 'H2', 'C9'), hand('C4'), hand('C4'), hand('C4')],
    });
    expect(checkAim(window, 0, c('H8')).ok).toBe(false);
  });
});

describe('T-25 仮押しは取り消せない:選択を変えて14以上になっても残り、操作完了の合計で決まる', () => {
  // 場札 H9。手札 H8 + H2 + C9 = 19
  const state = makeState({ hands: [hand('H8', 'H2', 'C9'), hand('C4'), hand('C4'), hand('C4')] });

  it('H8 を選んで押す(11)→ H2 に選び直して14以上(17)になっても、仮押しは残り、プレイの時点で失敗', () => {
    const { state: pressed } = run(state, { type: 'aim', player: 0, selected: c('H8') });
    // 選び直すと、ボタンの判定は「押せない」に変わる。でも押した仮押しは消えない
    expect(checkAim(pressed, 0, c('H2'))).toEqual({ ok: false, reason: 'alreadyAiming' });
    expect(pressed.provisionalAim[0]).toBe(true);
    const { state: done, events } = run(pressed, { type: 'play', player: 0, card: c('H2') });
    expect(done.provisionalAim[0]).toBe(false);
    expect(done.aiming[0]).toBe(false);
    expect(events).toContainEqual({ type: 'aimFailed', player: 0, handTotal: 17 });
  });

  it('同じ仮押しでも、H8 を出せば合計11になるので確定する', () => {
    const { state: pressed } = run(state, { type: 'aim', player: 0, selected: c('H8') });
    const { state: done, events } = run(pressed, { type: 'play', player: 0, card: c('H8') });
    expect(done.aiming[0]).toBe(true);
    expect(events).toContainEqual({ type: 'aimed', player: 0, source: 'provisional' });
  });

  it('押し直しも、取り消しもできない(2回目は受け付けない)', () => {
    const { state: pressed } = run(state, { type: 'aim', player: 0, selected: c('H8') });
    expect(errorOf(pressed, { type: 'aim', player: 0, selected: c('H8') })).toBe('alreadyAiming');
  });
});

describe('T-26 初期札をめくったあとは、初張りできない', () => {
  const beforeFlip = makeState({
    phase: 'aimWindow',
    topCard: null,
    topCardPlayedBy: null,
    discard: [],
    startingPlayer: 2,
    currentPlayer: 2,
    stock: [c('H9'), c('SK')],
    hands: [hand('C4'), hand('C4', 'C5'), hand('C2', 'C3'), hand('C4', 'C1')],
  });

  it('めくる前は、全員が初張りできる', () => {
    const { state, events } = run(beforeFlip, { type: 'aim', player: 1 }, { type: 'aim', player: 3 });
    expect(state.aiming).toEqual([false, true, false, true]);
    expect(events.map((e) => (e.type === 'aimed' ? e.source : e.type))).toEqual(['first', 'first']);
  });

  it('めくると、初期札が場札になり、親のターンが始まる。山札は1枚減る', () => {
    const { state, events } = run(beforeFlip, { type: 'endAimWindow' });
    expect(state.topCard).toEqual(c('H9'));
    expect(state.discard).toEqual([c('H9')]);
    expect(state.stock).toEqual([c('SK')]);
    expect(state.topCardPlayedBy).toBeNull();
    expect(state.phase).toBe('awaitAction');
    expect(state.currentPlayer).toBe(2);
    expect(events).toEqual([
      { type: 'aimWindowEnded' },
      { type: 'initialCardRevealed', card: c('H9') },
      { type: 'turnStarted', player: 2 },
    ]);
  });

  it('めくったあと、親以外は張れない。親が張ると、初張りではなく自分のターンの仮押し', () => {
    const { state } = run(beforeFlip, { type: 'endAimWindow' });
    expect(errorOf(state, { type: 'aim', player: 1 })).toBe('notYourTurn');
    expect(errorOf(state, { type: 'aim', player: 3 })).toBe('notYourTurn');
    const { state: parent, events } = run(state, { type: 'aim', player: 2 });
    expect(events).toEqual([{ type: 'aimPressed', player: 2 }]);
    expect(parent.aiming[2]).toBe(false);
  });

  it('めくるのは1回だけ(もう一度は受け付けない)', () => {
    const { state } = run(beforeFlip, { type: 'endAimWindow' });
    expect(errorOf(state, { type: 'endAimWindow' })).toBe('wrongPhase');
  });
});
