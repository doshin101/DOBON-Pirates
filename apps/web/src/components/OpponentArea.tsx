import type { PlayerId } from '@dobon/core';
import { getMessages, format } from '@dobon/i18n';
import { playerName } from '../ui/text';
import { Avatar } from './Avatar';
import { FaceDownHand, MAX_SPREAD_CARDS } from './FaceDownHand';

interface Props {
  player: PlayerId;
  count: number;
  aiming: boolean;
  isDealer: boolean;
  isTurn: boolean;
  /** 張っていて、伏せた手札を確認する動き(見た目だけ)をしているとき。手札がこのエリアに戻る(spec 7節) */
  peeking?: boolean;
  /** アバターが場札の右上に移っているとき(受付中)は、ここには出さない */
  avatarOnTable: boolean;
}

/** 相手プレイヤーエリア(アバター、名前、張りバッジ、裏向きの手札、4枚以上のカウンター) */
export function OpponentArea({ player, count, aiming, isDealer, isTurn, peeking, avatarOnTable }: Props) {
  const m = getMessages();
  const name = playerName(m, player);
  const shown = Math.min(count, MAX_SPREAD_CARDS);
  // 張っているときは、手札を伏せて、エリアのすぐ下に出す(spec 5-4)。エリアの手札の場所は、大きさを変えないために空けておく。
  // そのプレイヤーのターンや、確認の動きのときは、手札がエリアに戻る
  const stashed = aiming && !isTurn && !peeking;
  return (
    <div className={`opp${isTurn ? ' opp--turn' : ''}`}>
      <Avatar player={player} hidden={avatarOnTable} />
      <div className="opp__name">
        {name}
        {isDealer && <span className="tag">{m.game.dealer}</span>}
      </div>
      <div className="opp__badge">{aiming && <span className="badge">{m.game.aimingBadge}</span>}</div>
      <div
        className={`opp__hand${count > MAX_SPREAD_CARDS ? ' opp__hand--many' : ''}${stashed ? ' opp__hand--away' : ''}`}
        role="img"
        aria-hidden={stashed || undefined}
        aria-label={format(m.game.handCounter, { name }) + ` ${count}`}
      >
        {Array.from({ length: shown }, (_, i) => (
          <span key={i} className="back" />
        ))}
        {count > MAX_SPREAD_CARDS && <span className="counter opp__counter">{count}</span>}
      </div>
      {stashed && (
        <div className="opp__stash">
          <FaceDownHand count={count} label={format(m.game.aimedCards, { name })} />
        </div>
      )}
    </div>
  );
}
