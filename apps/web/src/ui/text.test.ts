import { describe, expect, it } from 'vitest';
import { getMessages } from '@dobon/i18n';
import type { Card, GameEvent, GameState } from '@dobon/core';
import { endLogText, logText, reasonText, telopText, toastText } from './text';

const m = getMessages();
const card: Card = { suit: 'S', rank: 8 };

describe('ログの文字', () => {
  it('他の人(CPU)のドボンの宣言は、判定までログに出さない。自分の宣言だけ出す', () => {
    const cpu: GameEvent = { type: 'dobonDeclared', player: 2 };
    const me: GameEvent = { type: 'dobonDeclared', player: 0 };
    expect(logText(m, cpu)).toBeNull();
    expect(logText(m, me)).toContain('ドボンを宣言');
  });
  it('他の人がドローしたカードは、ログに出さない。自分のドローは出す', () => {
    expect(logText(m, { type: 'drew', player: 1, card })).toBe('ワンダ がドロー');
    expect(logText(m, { type: 'drew', player: 0, card })).toBe('ケロリ が ♠8 をドロー');
  });
  it('プレイ・張り・解除は、誰が何をしたかが分かる', () => {
    expect(logText(m, { type: 'played', player: 3, card })).toBe('トラキチ が ♠8 をプレイ');
    expect(logText(m, { type: 'aimed', player: 2, source: 'first' })).toBe('ダパン が張った');
    expect(logText(m, { type: 'aimLost', player: 1, handTotal: 15 })).toBe('ワンダ の張りが外れた');
  });
  it('終わったあとに、結果の行が出る(宣言した人もここで分かる)', () => {
    const state = {
      topCard: card,
      hands: [[{ suit: 'H', rank: 3 }, { suit: 'D', rank: 5 }], [], [], []],
      result: { type: 'dobon', winner: 0, loser: 3 },
    } as unknown as GameState;
    expect(endLogText(m, state)).toContain('ケロリ の勝ち');
    expect(endLogText(m, state)).toContain('合計 8');
  });
});

describe('知らせ(トースト)の文字', () => {
  it('自分が張ったら「張りました」、他の人なら「○○が張った!」', () => {
    expect(toastText(m, { id: 1, kind: 'aimed', player: 0 })).toBe('張りました');
    expect(toastText(m, { id: 1, kind: 'aimed', player: 2 })).toBe('ダパン が張った!');
  });
  it('張れなかったときは合計を出す。解除と継続', () => {
    expect(toastText(m, { id: 1, kind: 'aimFailed', player: 0, total: 17 })).toBe('張れませんでした(合計17)');
  });
});

describe('テロップの文字(spec 5-3)', () => {
  it('4種類。プレイヤー名は出さない', () => {
    expect(telopText(m, 'pass')).toBe('Pass');
    expect(telopText(m, 'stillAiming')).toBe('Still Aiming');
    expect(telopText(m, 'aimLost')).toBe('Aim Lost');
    expect(telopText(m, 'passAimLost')).toBe('Pass & Aim Lost');
  });
});

describe('押せない理由の文字', () => {
  it('張りボタンの「自分の番ではありません」は「自分のターンのみ」になる', () => {
    expect(reasonText(m, 'notYourTurn', 'play')).toBe('自分の番ではありません');
    expect(reasonText(m, 'notYourTurn', 'aim')).toBe('自分のターンのみ');
    expect(reasonText(m, 'totalTooHigh', 'aim')).toBe('合計が14以上');
    expect(reasonText(m, 'resolutionPending', 'draw')).toBe('判定中');
    expect(reasonText(m, null, 'draw')).toBe('');
  });
});
