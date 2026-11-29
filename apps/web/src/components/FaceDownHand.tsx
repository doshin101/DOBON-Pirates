import { getMessages } from '@dobon/i18n';

/** 裏向きのカードとして並べる最大枚数。これを超えたら、まとめてカウンターを付ける(spec 4-5) */
export const MAX_SPREAD_CARDS = 3;

interface Props {
  count: number;
  /** 「張り」のバッジを重ねる(伏せた手札にも付ける。spec 5-4) */
  badge?: boolean;
  /** 大きめ(自分の伏せた手札) */
  big?: boolean;
  label?: string;
}

/** 裏向きの手札(張っている人の、場の近くに伏せた手札)。4枚以上は、まとめてカウンターを付ける */
export function FaceDownHand({ count, badge, big, label }: Props) {
  const m = getMessages();
  const shown = Math.min(count, MAX_SPREAD_CARDS);
  return (
    <div className={`facedown${big ? ' facedown--big' : ''}${!big && count > MAX_SPREAD_CARDS ? ' facedown--many' : ''}`} role="img" aria-label={`${label ?? m.game.cardBack} ${count}`}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className="back" />
      ))}
      {count > MAX_SPREAD_CARDS && <span className="counter facedown__counter">{count}</span>}
      {badge && <span className="badge facedown__badge">{m.game.aimingBadge}</span>}
    </div>
  );
}
