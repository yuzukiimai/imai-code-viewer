// そのファイルが変わるたびに増える数。画像・PDF の URL に付けて、読み直すために使う
// （ws.filesVersion はフォルダのどのファイルが変わっても増えるので、それを使うと、関係ない変化でも読み直してしまう）
import { useEffect, useRef, useState } from "preact/hooks";
import { useWorkspace } from "./context.ts";

export function useFileVersion(path: string): number {
  const { lastChanged } = useWorkspace();
  const [version, setVersion] = useState(0);
  const seen = useRef(lastChanged);
  useEffect(() => {
    if (seen.current === lastChanged) return;
    seen.current = lastChanged;
    if (!lastChanged.paths || lastChanged.paths.includes(path)) setVersion((v) => v + 1);
  }, [lastChanged, path]);
  return version;
}
