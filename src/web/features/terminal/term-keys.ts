// ターミナルに送る文字の調整（画面の部品から切り離した計算。テストしやすいように）。
// xterm は、修飾キー付きの矢印などを「ESC [1;2D」のような記号で送る。zsh はふつうこれを知らず、「;2D」が文字として入ってしまう

type Key = Pick<KeyboardEvent, "type" | "key" | "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey" | "isComposing" | "keyCode">;
const ARROWS: Record<string, string> = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D" };

/**
 * 文字列: 代わりにこれを送る。false: 何も送らない。null: xterm に任せる。
 * full: vim など、画面全体を使うプログラムの中か（そこでは修飾キー付きの矢印に意味があるので、任せる）
 */
export function termKey(e: Key, o: { mac: boolean; full: boolean }): string | false | null {
  // アプリのキー（⌘J・⌃`）。ふつうは Workspace.tsx が先に受けて止める
  if ((o.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyJ") return false;
  if (e.ctrlKey && e.code === "Backquote") return false;
  if (e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing && /^Key[A-Z]$/.test(e.code)) {
    // ⌥H・⌥L は、アプリの「戻る・進む」（Workspace.tsx）
    if (e.code === "KeyH" || e.code === "KeyL") return false;
    // Mac の ⌥ と英字は「˙」「∂」などの字になる。端末のふつうの ⌥（ESC と英字）にする。英字のほかは、\ などを打つのに要るので任せる
    if (o.mac) return e.type === "keydown" ? `\x1b${e.shiftKey ? e.code[3]! : e.code[3]!.toLowerCase()}` : false;
  }
  // 日本語の変換中
  if (e.isComposing || e.keyCode === 229) return null;
  if (e.type !== "keydown") return null;
  if (e.metaKey) {
    if (o.mac && !e.ctrlKey && !e.altKey) {
      // Mac の入力欄と同じ: 行の先頭・末尾へ、行の先頭まで消す
      if (e.key === "ArrowLeft") return "\x01";
      if (e.key === "ArrowRight") return "\x05";
      if (e.key === "Backspace") return "\x15";
    }
    // F1・Home・Delete など、名前のあるキーは記号になるので送らない（⌘C・⌘V などの文字のキーと、Enter は任せる）
    return e.key.length > 1 && e.key !== "Enter" && e.key !== "Meta" ? false : null;
  }
  // Shift+Enter は、送らずに改行する。xterm のままだと、ただの Enter になる。ふつうは ESC と Enter（zsh の分は、サーバーが
  // terminal-service.ts で直す）。画面全体を使う中では、vim で ESC が効いてしまうので、⌃J（claude では改行、vim では Enter とほぼ同じ）
  if (e.key === "Enter" && e.shiftKey && !e.altKey && !e.ctrlKey) return o.full ? "\n" : "\x1b\r";
  if (e.shiftKey && !e.altKey && !e.ctrlKey && !o.full) {
    // Shift の無いときと同じにする（付けたまま送ると「;2H」などの文字が入る）
    if (e.key === "Home") return "\x1b[H";
    if (e.key === "End") return "\x1b[F";
    if (e.key === "Delete") return "\x1b[3~";
  }
  const arrow = ARROWS[e.key];
  if (!arrow || o.full || !(e.shiftKey || e.altKey || e.ctrlKey)) return null;
  // ⌥←・⌥→（⌃ でも）は単語ごとに動く。ほかは、ただの矢印にする
  if ((e.altKey || e.ctrlKey) && arrow === "D") return "\x1bb";
  if ((e.altKey || e.ctrlKey) && arrow === "C") return "\x1bf";
  return `\x1b[${arrow}`;
}

type Term = { reset(): void; resize(cols: number, rows: number): void; write(d: string, done?: () => void): void };
/** ある大きさのときに出た出力（サーバーの terminal-service.ts の Part） */
export type Part = { cols: number; rows: number; d: string };

/** 1 回に送る入力の長さ。記号は JSON で 6 倍になり、サーバーが受け取るのは 10 万字までのため */
const MAX_INPUT = 15_000;
/** 長い貼り付けを分ける。絵文字など、2 つで 1 文字のものは途中で切らない */
export function inputParts(d: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < d.length; ) {
    let end = Math.min(d.length, i + MAX_INPUT);
    if (end < d.length && /[\ud800-\udbff]/.test(d[end - 1]!)) end--;
    out.push(d.slice(i, end));
    i = end;
  }
  return out;
}

/**
 * 出力を描く。前の出力を流し直す（replay）ときは、出たときと同じ大きさにしてから描く
 * （zsh は幅いっぱいの空白で「%」を消すので、違う幅で描くと「%」が残る）。
 * replaying の間は、xterm の返事をシェルに送らない（出力の中の、端末の種類・色などの問い合わせにまた答え、文字として入ってしまうため）。
 * その間に届いた新しい出力と大きさは、流し直しの後に、届いた順で描く
 */
export function outputPlayer(term: Term, onReplayed: () => void) {
  let run = 0;
  let replaying = false;
  let waiting: (() => void)[] = [];
  return {
    async replay(parts: Part[]) {
      const me = ++run;
      replaying = true;
      waiting = [];
      // 前に頼んだ書き込みが残っていれば、終わってから消す
      await new Promise<void>((r) => term.write("", r));
      if (me !== run) return;
      term.reset();
      for (const p of parts) {
        term.resize(p.cols, p.rows);
        await new Promise<void>((r) => term.write(p.d, r));
        if (me !== run) return;
      }
      replaying = false;
      for (const f of waiting) f();
      waiting = [];
      onReplayed();
    },
    write(d: string) {
      if (replaying) waiting.push(() => term.write(d));
      else term.write(d);
    },
    /** 大きさを変える。前に届いた出力を、前の大きさで描き終えてから */
    resize(cols: number, rows: number) {
      const f = () => {
        const me = run;
        term.write("", () => {
          if (me === run) term.resize(cols, rows);
        });
      };
      if (replaying) waiting.push(f);
      else f();
    },
    /** 片付けたあとに、続きを描かない */
    stop: () => void run++,
    get replaying() {
      return replaying;
    },
  };
}
