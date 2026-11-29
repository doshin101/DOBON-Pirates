import type { Card } from '@dobon/core';
import { getMessages } from '@dobon/i18n';
import { cardLabel } from '../ui/text';

interface Props {
  card: Card;
  big?: boolean;
  mini?: boolean;
}

/** 表向きのカード1枚。最も明るい白。ハート・ダイヤは赤 */
export function CardFace({ card, big, mini }: Props) {
  const m = getMessages();
  const size = big ? ' card--big' : mini ? ' card--mini' : '';
  const red = card.suit === 'H' || card.suit === 'D' ? ' card--red' : '';
  if (mini) {
    return <div className={`card${size}${red}`}>{cardLabel(m, card)}</div>;
  }
  const corner = (
    <>
      <b>{m.cards.ranks[card.rank]}</b>
      <i>{m.cards.suits[card.suit]}</i>
    </>
  );
  return (
    <div className={`card${size}${red}`} aria-label={cardLabel(m, card)}>
      <span className="card__corner">{corner}</span>
      <span className="card__corner card__corner--end">{corner}</span>
    </div>
  );
}

interface StackProps {
  /** 数字(カウンター)。省略すると出さない */
  count?: number;
  /** カウンターの読み上げ用の説明 */
  label?: string;
}

/** 裏向きのカードの束。カウンター(丸い数字)を重ねて出す */
export function CardStack({ count, label }: StackProps) {
  return (
    <div className="stack" role={count === undefined ? undefined : 'img'} aria-label={count === undefined ? undefined : `${label ?? ''} ${count}`}>
      {count !== undefined && <span className="counter">{count}</span>}
    </div>
  );
}

/** 場札の置き場所。初期札をめくる前(張り受付時間)は、場所だけ空けて何も見せない */
export function CardSlot({ big }: { big?: boolean }) {
  return <div className={`card card--empty${big ? ' card--big' : ''}`} aria-hidden="true" />;
}
