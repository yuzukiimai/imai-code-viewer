// ブラウザに覚えさせる設定（localStorage）。同じ設定を使う部品が画面に何個あっても、1 つで変えたら全部そろう。
import { useEffect, useState } from "preact/hooks";

const EVENT = "icv-stored";

/** 部品の外から設定を変える（使っている部品は全部そろう） */
export function setStored(key: string, raw: string) {
  localStorage.setItem(key, raw);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
}

export function useStored<T>(key: string, read: (raw: string | null) => T, write: (v: T) => string = String): [T, (v: T) => void] {
  const [v, setV] = useState(() => read(localStorage.getItem(key)));
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === key) setV(read(localStorage.getItem(key)));
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [key]);
  return [
    v,
    (next) => {
      localStorage.setItem(key, write(next));
      setV(next);
      window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
    },
  ];
}
