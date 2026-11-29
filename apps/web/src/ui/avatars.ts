import type { PlayerId } from '@dobon/core';

/**
 * アバター(キャラクターの絵)。MVPでは、仮に絵文字を丸の中に出す(spec 3節)。
 * あとで画像に差し替えるときは、ここの `image` に画像のパス(例:'/avatars/wanda.png')を書くだけでよい。
 * `image` があれば画像を、なければ `emoji` を出す(画面の部品は Avatar.tsx)。
 */
export interface AvatarArt {
  readonly emoji: string;
  readonly image?: string;
}

/** 席の番号(0 = 自分、1〜3 = CPU1〜3)ごとの絵 */
export const AVATARS: Record<PlayerId, AvatarArt> = {
  0: { emoji: '🐸' }, // ケロリ
  1: { emoji: '🐶' }, // ワンダ
  2: { emoji: '🐼' }, // ダパン
  3: { emoji: '🐯' }, // トラキチ
};
