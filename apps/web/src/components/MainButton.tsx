import { useRef } from 'react';
import { getMessages } from '@dobon/i18n';
import type { MainState, UiReason } from '../game/controls';
import { FlickTracker } from '../game/flick';

interface Props {
  state: MainState;
  /** 「張り」をタップしたとき */
  onAim: () => void;
  /** ドボンが上にフリックされたとき(指を離すのを待たずに呼ぶ) */
  onDobon: () => void;
  /** 非活性のボタンがタップされたとき(押せない理由を出す) */
  onBlocked: (reason: UiReason | null) => void;
}

/**
 * メインボタン(張り / ドボン)。張っていないときは「張り」、張ったあとは「ドボン」に変わる。
 * 押せるときはオレンジ、押せないときはグレー。グレーでもタップはでき、押せない理由を出す。
 * ドボンは、ボタンに触れた指(マウス)を上に約48px動かした時点で発火する。タップだけでは発火しない。
 */
export function MainButton({ state, onAim, onDobon, onBlocked }: Props) {
  const m = getMessages();
  const tracker = useRef(new FlickTracker());

  if (state.kind === 'aim') {
    return (
      <button
        type="button"
        className={`main${state.enabled ? '' : ' main--off'}`}
        aria-disabled={!state.enabled}
        onClick={state.enabled ? onAim : () => onBlocked(state.reason)}
      >
        {m.buttons.aim}
      </button>
    );
  }

  if (state.kind === 'aimReserved') {
    return (
      <button type="button" className="main main--off" aria-disabled="true">
        {m.buttons.aimReserved}
      </button>
    );
  }

  // ドボン
  const ready = state.mode === 'ready';
  const label =
    state.mode === 'judging' ? m.buttons.judging : ready ? m.buttons.dobon : m.buttons.dobonClosed;

  return (
    <button
      type="button"
      className={`main main--dobon${ready ? '' : ' main--off'}`}
      aria-disabled={!ready}
      onClick={ready ? undefined : () => onBlocked(state.reason)}
      onPointerDown={(e) => {
        if (!ready) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        tracker.current.start(e.clientY);
      }}
      onPointerMove={(e) => {
        if (ready && tracker.current.move(e.clientY)) onDobon();
      }}
      onPointerUp={() => tracker.current.end()}
      onPointerCancel={() => tracker.current.end()}
    >
      {label}
      {ready && <small>{m.buttons.dobonHint}</small>}
    </button>
  );
}
