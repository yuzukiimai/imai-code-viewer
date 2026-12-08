// 資料（日本語訳・ツアー・用語集）を作るときのモデルを選ぶ。質問欄で選んだモデルと同じものを覚えて使う。
import { useAskPrefs } from "../threads/preferences.ts";
import { useWorkspace } from "../workspace/context.ts";

export function useJobModel(): [string, (m: string) => void] {
  const [prefs, setPrefs] = useAskPrefs();
  return [prefs.model, (model) => setPrefs({ ...prefs, model })];
}

export function ModelSelect({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  const ws = useWorkspace();
  return (
    <select value={value} onChange={(e) => onChange(e.currentTarget.value)} title="モデル">
      {ws.models.map((m) => (
        <option key={m.id} value={m.id}>
          {m.label}
        </option>
      ))}
    </select>
  );
}
