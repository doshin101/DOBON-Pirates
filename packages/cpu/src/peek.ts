import {
  DEFAULT_PARAMS,
  createRng,
  handTotal,
  type Params,
  type PlayerView,
  type Rng,
} from '@dobon/core';

/** 手札の確認(見た目だけの動き)の確率に使うパラメータ */
export type PeekParams = Pick<
  Params,
  'CPU_PEEK_BASE_RATE' | 'CPU_PEEK_BONUS_RATE' | 'CPU_PEEK_RANGE'
>;

/**
 * 手札の確認をする確率(spec 7節)。
 *   基本の確率 + ボーナス × max(0, 1 − |自分の合計 − 場札の数字| ÷ 範囲)
 * 差が小さいほど高く、差が範囲(CPU_PEEK_RANGE)以上なら基本の確率のまま。
 */
export function cpuPeekProbability(
  total: number,
  topRank: number,
  params: PeekParams = DEFAULT_PARAMS,
): number {
  const closeness = Math.max(0, 1 - Math.abs(total - topRank) / params.CPU_PEEK_RANGE);
  return params.CPU_PEEK_BASE_RATE + params.CPU_PEEK_BONUS_RATE * closeness;
}

/**
 * 手札の確認用の乱数。カード選びなどの乱数とは**別**にする(T-33):
 * 確認をしてもしなくても、ゲームの展開が変わらないようにするため。
 * 同じシードなら、同じ確認の並びになる。
 */
export function createPeekRng(seed: number): Rng {
  return createRng((seed ^ 0x5bd1e995) >>> 0);
}

/**
 * 張っているCPUが、他のプレイヤーのターンの①で、手札を確認する動きをするか(spec 7節)。
 * 動きは見た目だけで、CPUの判断には使わない。呼ぶ側(画面)が、確認の乱数(createPeekRng)を渡す。
 *
 * - 張っていない / 自分のターンは、しない(自分のターンは手札が手元に戻っている)
 * - **ドボンを優先**:受付中の場札(他の人がプレイしたカード)の数字と合計が一致していて
 *   ドボンできるときは、確認せずにドボンする(= しない)。この場合、乱数も使わない
 * - 合計が一致していても、ドボンできない場札(受付が終わったカード、自分のカード、初期札)のときは、
 *   確率の式のとおり確認することがある
 */
export function shouldPeek(
  view: PlayerView,
  peekRng: Rng,
  params: PeekParams = DEFAULT_PARAMS,
): boolean {
  if (view.phase === 'finished' || view.topCard === null) return false;
  if (!view.aiming[view.player]) return false;
  if (view.currentPlayer === view.player) return false;

  const total = handTotal(view.hand);
  const canDobon =
    view.dobonWindowOpen &&
    view.topCardPlayedBy !== null &&
    view.topCardPlayedBy !== view.player &&
    total === view.topCard.rank;
  if (canDobon) return false;

  return peekRng.next() < cpuPeekProbability(total, view.topCard.rank, params);
}
