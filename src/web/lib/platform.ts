// OS によって変わる、キーの表記。Mac は ⌘、それ以外は Ctrl+。
export const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl+";
