// 2 回押すと実行するボタン（間違えて消さないように）。ほかの所を押すと元に戻る。
import { useState } from "preact/hooks";

export function ConfirmButton({ label, confirmLabel = "もう一度押すと消します", onConfirm }: { label: string; confirmLabel?: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  return (
    <button class={`link ${armed ? "danger" : ""}`} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))} onBlur={() => setArmed(false)}>
      {armed ? confirmLabel : label}
    </button>
  );
}
