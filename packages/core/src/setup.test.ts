import { describe, expect, it } from 'vitest';
import { createDeck, isPlayable, playableCards } from './cards';
import { createGame } from './game';
import { createRng } from './rng';
import { getPlayerView } from './view';
import { c, hand, makeState, run } from './test-helpers';
import type { Card } from './types';

const key = (card: { suit: string; rank: number }): string => `${card.suit}${card.rank}`;

describe('T-01 配り終わったとき', () => {
  it.each([1, 2, 3, 42, 12345])('シード %i:52枚そろい、各3枚、初期札なし、山札40枚', (seed) => {
    const { state } = createGame(createRng(seed));
    const all = [...state.stock, ...state.hands.flat()];
    expect(all).toHaveLength(52);
    expect(new Set(all.map(key)).size).toBe(52);
    expect(new Set(createDeck().map(key))).toEqual(new Set(all.map(key)));
    for (const h of state.hands) expect(h).toHaveLength(3);
    expect(state.stock).toHaveLength(40);
    expect(state.topCard).toBeNull();
    expect(state.discard).toEqual([]);
  });

  it('張り受付時間のあと:初期札1枚、山札39枚(52枚はそろったまま)', () => {
    const { state: dealt } = createGame(createRng(3));
    const { state } = run(dealt, { type: 'endAimWindow' });
    expect(state.topCard).not.toBeNull();
    expect(state.discard).toEqual([state.topCard]);
    expect(state.stock).toHaveLength(39);
    const all = [...state.stock, ...state.hands.flat(), ...state.discard];
    expect(all).toHaveLength(52);
    expect(new Set(all.map(key)).size).toBe(52);
    for (const h of state.hands) expect(h).toHaveLength(3);
  });

  it('配ったときのイベントに、初期札は入っていない。初期札は、めくったときのイベントで初めて出る', () => {
    const { state, events } = createGame(createRng(7));
    expect(events).toEqual([{ type: 'gameStarted', startingPlayer: state.startingPlayer }]);
    expect(JSON.stringify(events)).not.toContain('topCard');
    const { events: later } = run(state, { type: 'endAimWindow' });
    const top = (state.stock[0] as { suit: string; rank: number });
    expect(later).toContainEqual({ type: 'initialCardRevealed', card: top });
  });

  it('配ったあと、初期札をめくるまでは、誰もプレイしていない。張り受付時間から始まる', () => {
    const { state } = createGame(createRng(7));
    expect(state.topCardPlayedBy).toBeNull();
    expect(state.phase).toBe('aimWindow');
    expect(state.dobonWindowOpen).toBe(false);
    expect(state.currentPlayer).toBe(state.startingPlayer);
  });

  it('同じシードなら同じ配り。違うシードなら違う配り', () => {
    expect(createGame(createRng(5)).state).toEqual(createGame(createRng(5)).state);
    expect(createGame(createRng(5)).state).not.toEqual(createGame(createRng(6)).state);
  });

  it('親は4人のどれかで、シードによってばらける', () => {
    const starters = new Set<number>();
    for (let seed = 0; seed < 50; seed++) starters.add(createGame(createRng(seed)).state.startingPlayer);
    expect(starters.size).toBe(4);
  });
});

describe('T-34 配りと初期札は、① ミニマム版(v0.1)と同じ', () => {
  // ① のとき(配りの直後に初期札をめくっていた)の createGame の結果を、そのまま書き写したもの
  const legacy: { seed: number; startingPlayer: number; hands: string[][]; top: string }[] = [
    { seed: 1, startingPlayer: 3, hands: [['S11', 'C5', 'D6'], ['C12', 'C3', 'S7'], ['D4', 'D10', 'H10'], ['H12', 'C6', 'H11']], top: 'C2' },
    { seed: 7, startingPlayer: 1, hands: [['D8', 'C9', 'D4'], ['H11', 'S10', 'C12'], ['H5', 'C7', 'S9'], ['D1', 'H4', 'C2']], top: 'C1' },
    { seed: 113, startingPlayer: 3, hands: [['H2', 'S1', 'C5'], ['H7', 'C1', 'H3'], ['H12', 'C8', 'C6'], ['S8', 'D13', 'S3']], top: 'S5' },
    { seed: 386, startingPlayer: 0, hands: [['D2', 'H12', 'S1'], ['S2', 'H6', 'D12'], ['S9', 'C9', 'C13'], ['D4', 'C3', 'S5']], top: 'H1' },
    { seed: 26, startingPlayer: 3, hands: [['H4', 'S8', 'H1'], ['C6', 'S4', 'H12'], ['H5', 'C13', 'H2'], ['H8', 'S12', 'C9']], top: 'S6' },
    { seed: 1473, startingPlayer: 0, hands: [['S7', 'C8', 'S13'], ['H11', 'C10', 'S11'], ['H1', 'H5', 'D6'], ['H8', 'H9', 'H12']], top: 'C11' },
    { seed: 12345, startingPlayer: 2, hands: [['D4', 'S5', 'C3'], ['D11', 'H1', 'S8'], ['D5', 'H10', 'H13'], ['D6', 'H2', 'C8']], top: 'C13' },
  ];

  it.each(legacy)('シード $seed:親・各手札・初期札が ① と同じ', ({ seed, startingPlayer, hands, top }) => {
    const { state: dealt } = createGame(createRng(seed));
    expect(dealt.startingPlayer).toBe(startingPlayer);
    expect(dealt.hands.map((h) => h.map(key))).toEqual(hands);
    // めくる時期だけが変わった。めくったカードは「配り終えたあとの山札の一番上」
    expect(key(dealt.stock[0] as Card)).toBe(top);
    const { state } = run(dealt, { type: 'endAimWindow' });
    expect(key(state.topCard as Card)).toBe(top);
  });
});

describe('T-02 出せるカード', () => {
  const top = c('H9');
  it('同じ数字か同じマークだけ', () => {
    expect(isPlayable(c('H2'), top)).toBe(true); // 同じマーク
    expect(isPlayable(c('D9'), top)).toBe(true); // 同じ数字
    expect(isPlayable(c('S9'), top)).toBe(true);
    expect(isPlayable(c('D2'), top)).toBe(false);
    expect(isPlayable(c('CK'), top)).toBe(false);
  });

  it('手札の中から、出せるカードだけを選ぶ', () => {
    expect(playableCards(hand('H2', 'D2', 'S9', 'CK'), top)).toEqual(hand('H2', 'S9'));
    expect(playableCards(hand('D2', 'CK'), top)).toEqual([]);
  });
});

describe('見える情報(M-8)', () => {
  it('PlayerView は、他の人の手札の中身・山札の順番・他の人の宣言を含まない', () => {
    const state = makeState({
      hands: [hand('H1', 'H2'), hand('D1'), hand('D2', 'D3', 'D4'), hand('S1')],
      aiming: [false, true, false, false],
      declarations: [1],
      dobonWindowOpen: true,
    });
    const view = getPlayerView(state, 0);
    expect(view.hand).toEqual(hand('H1', 'H2'));
    expect(view.handCounts).toEqual([2, 1, 3, 1]);
    expect(view.aiming).toEqual([false, true, false, false]);
    expect(view.declared).toBe(false); // 1番が宣言したことは、0番には見えない
    expect(getPlayerView(state, 1).declared).toBe(true); // 本人には見える
    expect(JSON.stringify(view)).not.toContain('"stock"');
    expect(view.stockCount).toBe(3);
  });

  it('T-30 受付が終わった場札と初期札の公開情報は、同じ形(プレイした人も初期札かどうかも出ない)', () => {
    const base = {
      hands: [hand('H1', 'H2'), hand('D1'), hand('D2', 'D3', 'D4'), hand('S1')] as never,
      topCard: c('H9'),
    };
    const initial = makeState({ ...base, topCardPlayedBy: null, dobonWindowOpen: false });
    const closed = makeState({ ...base, topCardPlayedBy: 2, dobonWindowOpen: false });
    const open = makeState({ ...base, topCardPlayedBy: 2, dobonWindowOpen: true });

    expect(getPlayerView(closed, 0)).toEqual(getPlayerView(initial, 0));
    expect(getPlayerView(closed, 0).topCardPlayedBy).toBeNull();
    // 受付中だけは、プレイした人が見える
    expect(getPlayerView(open, 0).topCardPlayedBy).toBe(2);
    // 「初期札かどうか」を表す項目は、公開情報にない
    expect(Object.keys(getPlayerView(closed, 0)).join(',')).not.toMatch(/initial/i);
    expect(JSON.stringify(getPlayerView(closed, 0))).not.toMatch(/initial/i);
  });

  it('初期札をめくる前は、場札がない(公開情報の場札も null)', () => {
    const { state } = createGame(createRng(9));
    const view = getPlayerView(state, 0);
    expect(view.topCard).toBeNull();
    expect(view.stockCount).toBe(40);
    expect(JSON.stringify(view)).not.toContain(JSON.stringify(state.stock[0]));
  });
});
