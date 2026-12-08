// ホバーの「日本語で」。言語サーバーの型の書き方（関数の引数・戻り値・値の型）を、日本語に言い換えて出す（lib/type-ja.ts）。
// TS・JS のファイルだけ。読めない形のときは何も出さない。
import { explainHover, typeJa, type Param } from "../../lib/type-ja.ts";

function TypeText({ raw }: { raw: string }) {
  const ja = typeJa(raw);
  const r = raw.trim();
  // 言い換えが元の書き方とほぼ同じ（「X 型」）なら、元の書き方は出さない
  return (
    <>
      {ja}
      {ja !== r && ja !== `${r} 型` && (
        <small class="sub">
          {" "}
          <code>{raw.replace(/\s+/g, " ")}</code>
        </small>
      )}
    </>
  );
}

const note = (p: Param) => (p.rest ? "（いくつでも）" : p.optional ? "（省略できる）" : "");

export function TypeJaView({ text }: { text: string }) {
  // JSX の HTML のタグ（<div> など）は、型を言い換えても役に立たないので出さない
  if (/Intrinsic\w*Elements\./.test(text)) return null;
  const e = explainHover(text);
  if (!e) return null;
  const isFn = !!e.params;
  return (
    <div class="hover-ja">
      <div>
        <span class="badge">日本語で</span> <strong>{e.name}</strong> は{e.kind}
        {e.overloads ? `（呼び方が ${e.overloads} 通りある。ここでは 1 つ目）` : ""}
      </div>
      {isFn && (
        <div class="ja-sec">
          <b>受け取るもの（引数）</b>
          {e.params!.length ? (
            <ul>
              {e.params!.map((p) => (
                <li key={p.name}>
                  <code>{p.name}</code>
                  {note(p)} … <TypeText raw={p.type} />
                </li>
              ))}
            </ul>
          ) : (
            " なし"
          )}
        </div>
      )}
      {isFn && e.returns && (
        <div class="ja-sec">
          <b>返すもの（戻り値）</b> <TypeText raw={e.returns} />
        </div>
      )}
      {e.type && (
        <div class="ja-sec">
          <b>{e.kind === "型" ? "作り方" : "型"}</b> <TypeText raw={e.type} />
        </div>
      )}
    </div>
  );
}
