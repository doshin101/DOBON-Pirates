import type { PlayerId } from '@dobon/core';
import { getMessages, format } from '@dobon/i18n';
import { playerName } from '../ui/text';
import { Avatar } from './Avatar';

/** 相手の手札として並べる裏向きのカードの最大枚数。これを超えたら、まとめてカウンターを付ける(spec 4-5) */
export const MAX_SPREAD_CARDS = 3;

interface Props {
  player: PlayerId;
  count: number;
  aiming: boolean;
  isDealer: boolean;
  isTurn: boolean;
  /** アバターが場札の右上に移っているとき(受付中)は、ここには出さない */
  avatarOnTable: boolean;
}

/** 相手プレイヤーエリア(アバター、名前、張りバッジ、裏向きの手札、4枚以上のカウンター) */
export function OpponentArea({ player, count, aiming, isDealer, isTurn, avatarOnTable }: Props) {
  const m = getMessages();
  const name = playerName(m, player);
  const shown = Math.min(count, MAX_SPREAD_CARDS);
  return (
    <div className={`opp${isTurn ? ' opp--turn' : ''}`}>
      <Avatar player={player} hidden={avatarOnTable} />
      <div className="opp__name">
        {name}
        {isDealer && <span className="tag">{m.game.dealer}</span>}
      </div>
      <div className="opp__badge">{aiming && <span className="badge">{m.game.aimingBadge}</span>}</div>
      <div
        className="opp__hand"
        role="img"
        aria-label={format(m.game.handCounter, { name }) + ` ${count}`}
      >
        {Array.from({ length: shown }, (_, i) => (
          <span key={i} className="back" />
        ))}
        {count > MAX_SPREAD_CARDS && <span className="counter opp__counter">{count}</span>}
      </div>
    </div>
  );
}
