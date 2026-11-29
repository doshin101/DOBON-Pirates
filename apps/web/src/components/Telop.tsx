import { getMessages } from '@dobon/i18n';
import type { Telop as TelopData } from '../game/GameRunner';
import { telopText } from '../ui/text';

/** 画面中央(場札の上)の帯のテロップ。Pass / Still Aiming / Aim Lost / Pass & Aim Lost。名前は出さない(spec 5-3) */
export function Telop({ telop }: { telop: TelopData | null }) {
  const m = getMessages();
  return (
    <div className="telop-layer" aria-live="polite">
      {telop && (
        <div key={telop.id} className="telop">
          {telopText(m, telop.kind)}
        </div>
      )}
    </div>
  );
}
