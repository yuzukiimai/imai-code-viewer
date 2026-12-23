// 端末の「返事」の見張り。シェルに変な文字（1;2c や 11;rgb:… など）が入らないようにする。
// プログラムは、端末の種類・色・カーソルの場所などを出力の中の記号で聞き、画面（xterm.js）が入力として答える。
// 同じ出力を 2 つの画面で見ている・出力を流し直した、などで余分な返事が来ると、シェルに文字として入ってしまう。
// そこで、聞かれた数だけ返事を通し、ほかは捨てる
/** 聞かれてから、返事を待つ長さ（ミリ秒）。遅い返事は、聞いたプログラムが終わった後のことがある */
const WAIT_MS = 2000;

/** [聞く記号, 返事の記号]。返事の CSI 1;2R〜1;8R は、修飾キー付きの F3 と同じ形なので、返事とみなさない */
const KINDS: [RegExp, RegExp][] = [
  [/\x1b\[0?c/g, /\x1b\[\?[\d;]*c/g], // 端末の種類
  [/\x1b\[>0?c/g, /\x1b\[>[\d;]*c/g], // 端末の版
  [/\x1b\[\??\d+\$p/g, /\x1b\[\??\d+;\d+\$y/g], // 設定のオン・オフ
  [/\x1b\[\??6n/g, /\x1b\[\??(?!1;[2-8]R)\d+;\d+R/g], // カーソルの場所
  [/\x1b\[5n/g, /\x1b\[0n/g], // 動いているか
  [/\x1bP\$q/g, /\x1bP[01]\$r[^\x1b]*\x1b\\/g], // 今の飾り
  [/\x1b\[>0?q/g, /\x1bP>\|[^\x1b]*\x1b\\/g], // 端末の名前
  [/\x1b\[1[4-9]t/g, /\x1b\[\d+;\d+;\d+t/g], // 大きさ
  ...["10", "11", "12", "4;\\d+"].map((n): [RegExp, RegExp] => [new RegExp(`\\x1b\\]${n};\\?`, "g"), new RegExp(`\\x1b\\]${n};rgba?:[\\da-fA-F/]+(?:\\x07|\\x1b\\\\)`, "g")]), // 色
];

export function createReplyFilter(now: () => number = Date.now) {
  /** 種類ごとの、まだ答えていない問い合わせの時刻 */
  const asked = KINDS.map(() => [] as number[]);
  /** 記号が 2 回の出力に分かれたときのための、前の出力の終わり */
  const tails = KINDS.map(() => "");
  return {
    /** プログラムの出力を見て、問い合わせを数える */
    output(d: string) {
      KINDS.forEach(([query], i) => {
        const s = tails[i] + d;
        let end = 0;
        for (const m of s.matchAll(query)) {
          asked[i]!.push(now());
          end = m.index + m[0].length;
        }
        tails[i] = s.slice(Math.max(end, s.length - 16));
      });
    },
    /** 画面からの入力から、聞いていない返事を取り除く */
    input(d: string): string {
      if (!d.includes("\x1b")) return d;
      KINDS.forEach(([, reply], i) => {
        d = d.replace(reply, (m) => {
          const q = asked[i]!;
          while (q.length && now() - q[0]! > WAIT_MS) q.shift();
          return q.shift() === undefined ? "" : m;
        });
      });
      return d;
    },
  };
}
