// ⌘K（名前）と ⌘P（ファイル名）の窓の上の切り替えと、下の案内（打った文字は持ったまま切り替える）。
import { MOD } from "../../lib/platform.ts";

export type PaletteMode = "file" | "sym";

export function PaletteSwitch({ mode, text, onSwitch }: { mode: PaletteMode; text: string; onSwitch: (m: PaletteMode, text: string) => void }) {
  return (
    <div class="palette-switch" role="tablist">
      <button role="tab" aria-selected={mode === "sym"} onClick={() => mode !== "sym" && onSwitch("sym", text)}>
        名前 <kbd>{MOD}K</kbd>
      </button>
      <button role="tab" aria-selected={mode === "file"} onClick={() => mode !== "file" && onSwitch("file", text)}>
        ファイル名 <kbd>{MOD}P</kbd>
      </button>
    </div>
  );
}

export const PaletteFoot = () => <p class="palette-foot">↑↓ で選ぶ・Enter で開く・Esc で閉じる</p>;
