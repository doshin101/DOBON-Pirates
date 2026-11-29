import { describe, expect, it } from 'vitest';
import { getMessages } from '@dobon/i18n';
import type { Card, GameEvent, GameState } from '@dobon/core';
import type { Comment } from '../game/GameRunner';
import { commentText, endLogText, logText, reasonText, telopText } from './text';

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

describe('実況の文字(spec 10節)', () => {
  const c = (kind: Comment['kind'], player: Comment['player'], extra: Partial<Comment> = {}): Comment => ({
    id: 1,
    kind,
    player,
    ...extra,
  });
  it('他の人がカードを出したら、「ドボン受付中!」を付ける。自分のときは付けない', () => {
    expect(commentText(m, c('played', 1, { card: { suit: 'D', rank: 7 } }))).toBe('ワンダが♦7を出した。ドボン受付中!');
    expect(commentText(m, c('played', 0, { card: { suit: 'D', rank: 7 } }))).toBe('♦7を出した');
  });
  it('張った・張りが外れた・張れなかった(自分の合計には触れない)', () => {
    expect(commentText(m, c('aimed', 2))).toBe('ダパンが張った…');
    expect(commentText(m, c('aimLost', 3))).toBe('トラキチの張りが外れた');
    expect(commentText(m, c('aimFailed', 0))).toBe('張れなかった…');
  });
  it('ドロー(引いたカードは言わない)・パス・自分の番・山札', () => {
    expect(commentText(m, c('drew', 1))).toBe('ワンダがドローした');
    expect(commentText(m, c('passed', 2))).toBe('ダパンがパスした');
    expect(commentText(m, c('myTurn', 0))).toBe('次は自分の番');
    expect(commentText(m, c('stock', 0, { count: 10 }))).toBe('山札が残り10枚');
  });
  it('時間切れの自動の操作', () => {
    expect(commentText(m, c('timedOutDraw', 0))).toBe('時間切れで自動でドローした');
    expect(commentText(m, c('timedOutPass', 0))).toBe('時間切れで自動でパスした');
    expect(commentText(m, c('timedOutPlay', 0, { card: { suit: 'S', rank: 13 } }))).toBe('時間切れで自動で♠Kを出した');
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
