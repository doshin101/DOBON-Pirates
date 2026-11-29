import { getMessages } from '@dobon/i18n';

/** 設定メニューの項目1つ。今後の設定は、この形で項目を足していく */
export interface SettingsItem {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
}

interface Props {
  items: readonly SettingsItem[];
  onClose: () => void;
}

/** 設定のメニュー(インフォメーションエリアの設定ボタンから開く)。項目は呼ぶ側が決める */
export function SettingsMenu({ items, onClose }: Props) {
  const m = getMessages();
  return (
    <div className="overlay overlay--menu" role="dialog" aria-modal="true" aria-label={m.game.settingsTitle} onClick={onClose}>
      <div className="menu" onClick={(e) => e.stopPropagation()}>
        <div className="menu__title">{m.game.settingsTitle}</div>
        {items.map((item) => (
          <button key={item.id} type="button" className="btn" onClick={item.onSelect}>
            {item.label}
          </button>
        ))}
        <button type="button" className="btn btn--plain" onClick={onClose}>
          {m.game.settingsClose}
        </button>
      </div>
    </div>
  );
}
