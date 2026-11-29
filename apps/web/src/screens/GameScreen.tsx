import { useEffect, useRef, useState } from 'react';
import type { Settings, Speed } from '../debug';
import { DEFAULT_PARAMS, sameCard, handTotal, type Card, type PlayerId } from '@dobon/core';
import { getMessages } from '@dobon/i18n';
import { Avatar } from '../components/Avatar';
import { CardFace, CardSlot, CardStack } from '../components/CardFace';
import { DebugPanel } from '../components/DebugPanel';
import { Hand } from '../components/Hand';
import { LogPanel } from '../components/LogPanel';
import { MainButton } from '../components/MainButton';
import { OpponentArea } from '../components/OpponentArea';
import { ReasonToast } from '../components/ReasonToast';
import { ResultFlash } from '../components/ResultFlash';
import { SettingsMenu, type SettingsItem } from '../components/SettingsMenu';
import { Toasts } from '../components/Toasts';
import { getHumanControls, type ButtonState, type UiReason } from '../game/controls';
import { HUMAN } from '../game/GameRunner';
import { sortHand } from '../game/sortHand';
import { useGame } from '../game/useGame';
import { playerName, reasonText, type ButtonKind } from '../ui/text';
import { ResultScreen } from './ResultScreen';

interface Props {
  /** この対戦の配りの元(シード) */
  seed: number;
  settings: Settings;
  /** ホームへ戻る */
  onExit: () => void;
  /** もう一度(新しい配りで始める) */
  onAgain: () => void;
}

/** 相手プレイヤーエリアの並び:左から CPU1・CPU2・CPU3(時計回り。spec 3節) */
const OPPONENTS: readonly PlayerId[] = [1, 2, 3];

export function GameScreen({ seed, settings, onExit, onAgain }: Props) {
  const m = getMessages();
  const { runner, snapshot } = useGame(seed, settings.speed);
  const [selected, setSelected] = useState<Card | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // 押せない理由。非活性のボタンをタップしたときだけ出す(spec 4-3、E-18)
  const [reason, setReason] = useState<{ id: number; text: string } | null>(null);
  const reasonId = useRef(0);

  useEffect(() => {
    if (!reason) return;
    const timer = setTimeout(() => setReason(null), DEFAULT_PARAMS.REASON_TOAST_MS / snapshot.speed);
    return () => clearTimeout(timer);
  }, [reason, snapshot.speed]);

  const { state, stage, view } = snapshot;
  const hand = sortHand(state.hands[HUMAN]);
  const controls = getHumanControls(snapshot, hand, selected);
  const holding = selected && hand.some((c) => sameCard(c, selected)) && controls.canAct ? selected : null;
  const myTurn = state.currentPlayer === HUMAN;
  const finished = state.phase === 'finished';

  if (stage === 'ended' && state.result) {
    return (
      <ResultScreen
        state={state}
        result={state.result}
        seed={settings.debug ? seed : null}
        onAgain={onAgain}
        onHome={onExit}
      />
    );
  }

  const showReason = (code: UiReason | null, kind: ButtonKind) => {
    const text = reasonText(m, code, kind);
    if (text) setReason({ id: ++reasonId.current, text });
  };
  const toggle = (card: Card) => setSelected(holding && sameCard(holding, card) ? null : card);
  const play = () => {
    if (holding && runner.humanPlay(holding)) setSelected(null);
  };
  const draw = () => {
    runner.humanDraw();
    setSelected(null);
  };
  const pass = () => {
    runner.humanPass();
    setSelected(null);
  };
  const backToHome = () => {
    setMenuOpen(false);
    if (finished || window.confirm(m.game.confirmQuit)) onExit();
  };
  // 設定のメニューの項目。今後ほかの設定を足すときは、ここに項目を足す
  const settingsItems: SettingsItem[] = [{ id: 'home', label: m.game.backToHome, onSelect: backToHome }];

  // 対戦開始時(張り受付時間と、初期札をめくった直後)は、まだ誰のターンでもない
  const beforeFirstTurn = stage === 'aimWindow' || stage === 'initialCard';
  const turnOf = (player: PlayerId) => !finished && !beforeFirstTurn && state.currentPlayer === player;
  // 場札をプレイした人は、受付中だけ見せる(M-8)。受付が終わったら、誰が出したかも初期札かどうかも出さない
  const playedBy = view.dobonWindowOpen ? view.topCardPlayedBy : null;

  // 左ボタンは、ターンの開始時は「ドロー」、ドローしたら「パス」(E-14)
  const leftIsPass = myTurn && state.phase === 'afterDraw';

  return (
    <div className="game">
      <header className="info">
        <button type="button" className="info__settings" aria-label={m.game.settings} onClick={() => setMenuOpen(true)}>
          {m.symbols.settings}
        </button>
      </header>

      <section className="table">
        <div className="opponents">
          {OPPONENTS.map((player) => (
            <OpponentArea
              key={player}
              player={player}
              count={state.hands[player].length}
              aiming={state.aiming[player]}
              isDealer={state.startingPlayer === player}
              isTurn={turnOf(player)}
              avatarOnTable={playedBy === player}
            />
          ))}
        </div>

        <div className="field">
          <div className="field__deck">
            <CardStack count={state.stock.length} label={m.game.deckCounter} />
          </div>
          <div className="field__top">
            <div className={`topcard${playedBy !== null ? ' topcard--window' : ''}`}>
              {view.topCard ? <CardFace card={view.topCard} big /> : <CardSlot big />}
              {playedBy !== null && (
                <div className="topcard__avatar">
                  <Avatar player={playedBy} small />
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mine">
          <div className="total-row">
            <span className="total">
              {m.game.total} <b>{handTotal(state.hands[HUMAN])}</b>
            </span>
          </div>
          <Hand hand={hand} states={controls.cardStates} onToggle={toggle} />
        </div>

        <Toasts toasts={snapshot.toasts} />
        <ReasonToast text={reason?.text ?? null} />

        <div className="buttons">
          {leftIsPass ? (
            <ActionButton kind="pass" state={controls.pass} onPress={pass} onBlocked={showReason} />
          ) : (
            <ActionButton kind="draw" state={controls.draw} onPress={draw} onBlocked={showReason} />
          )}
          <MainButton
            state={controls.main}
            onAim={() => runner.humanAim(holding)}
            onDobon={() => runner.humanDobon()}
            onBlocked={(code) => showReason(code, 'aim')}
          />
          <ActionButton kind="play" state={controls.play} onPress={play} onBlocked={showReason} />
        </div>
      </section>

      <section className={`me${turnOf(HUMAN) ? ' me--turn' : ''}`}>
        {snapshot.aimGauge !== null && (
          <div className="gauge" role="progressbar" aria-label={m.game.gauge} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(snapshot.aimGauge * 100)}>
            <div className="gauge__fill" style={{ width: `${snapshot.aimGauge * 100}%` }} />
          </div>
        )}
        <Avatar player={HUMAN} hidden={playedBy === HUMAN} />
        <div className="me__body">
          <div className="me__name">
            {playerName(m, HUMAN)}
            {state.startingPlayer === HUMAN && <span className="tag">{m.game.dealer}</span>}
            {state.aiming[HUMAN] && <span className="badge">{m.game.aimingBadge}</span>}
          </div>
          {/* コメント欄:この段階では空(実況は M9) */}
          <div className="comment" aria-label={m.game.comment} />
        </div>
      </section>

      {settings.debug && (
        <>
          <DebugPanel state={state} seed={seed} speed={snapshot.speed as Speed} onSpeed={(speed) => runner.setSpeed(speed)} />
          <LogPanel log={snapshot.log} state={state} defaultOpen />
        </>
      )}

      {stage === 'flash' && state.result && <ResultFlash state={state} result={state.result} />}
      {menuOpen && <SettingsMenu items={settingsItems} onClose={() => setMenuOpen(false)} />}
    </div>
  );
}

interface ActionButtonProps {
  kind: Exclude<ButtonKind, 'aim'>;
  state: ButtonState;
  onPress: () => void;
  onBlocked: (reason: UiReason | null, kind: ButtonKind) => void;
}

/**
 * 左・右のボタン(ドロー / パス / プレイ)。押せるときはオレンジ、押せないときはグレー。
 * グレーでもタップはでき、タップしたときだけ押せない理由を出す。
 */
function ActionButton({ kind, state, onPress, onBlocked }: ActionButtonProps) {
  const m = getMessages();
  return (
    <button
      type="button"
      className={`pill${state.enabled ? '' : ' pill--off'}`}
      aria-disabled={!state.enabled}
      onClick={state.enabled ? onPress : () => onBlocked(state.reason, kind)}
    >
      {m.buttons[kind]}
    </button>
  );
}
