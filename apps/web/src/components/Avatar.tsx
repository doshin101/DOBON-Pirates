import type { PlayerId } from '@dobon/core';
import { getMessages } from '@dobon/i18n';
import { AVATARS } from '../ui/avatars';
import { playerName } from '../ui/text';

interface Props {
  player: PlayerId;
  /** 場札の右上に移っているときの、小さい表示(オレンジの枠つき) */
  small?: boolean;
  /** 場札に移っていて、元のエリアには出さないとき(場所だけ空けておく) */
  hidden?: boolean;
}

/** アバター(丸。影つき)。絵は ui/avatars.ts で決まる(画像に差し替えられる) */
export function Avatar({ player, small, hidden }: Props) {
  const m = getMessages();
  const art = AVATARS[player];
  const cls = `avatar${small ? ' avatar--small' : ''}${hidden ? ' avatar--gone' : ''}`;
  return (
    <div className={cls} aria-hidden={hidden || undefined}>
      {art.image ? (
        <img className="avatar__img" src={art.image} alt={playerName(m, player)} draggable={false} />
      ) : (
        <span className="avatar__emoji" role="img" aria-label={playerName(m, player)}>
          {art.emoji}
        </span>
      )}
    </div>
  );
}
