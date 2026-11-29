/** 押せない理由(非活性のボタンをタップしたときだけ、少しの間出す。spec 4-3、E-18) */
export function ReasonToast({ text }: { text: string | null }) {
  return (
    <div className="reason-toast" aria-live="polite">
      {text && <div className="reason-toast__body">{text}</div>}
    </div>
  );
}
