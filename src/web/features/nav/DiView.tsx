// ホバーの「部品の出どころ（DI）」。コンストラクターで受け取る部品が、どこから来て、実際には何が動くか。
// 調べるのは server/lsp/di.ts。場所を押すと、そのファイルのその行を開く
import type { DiInfo } from "../../../shared/types.ts";
import { useWorkspace } from "../workspace/context.ts";

export function DiView({ di, onDone }: { di: DiInfo; onDone: () => void }) {
  const ws = useWorkspace();
  const At = ({ x }: { x: { path: string; line: number } }) => (
    <button class="link mono" onClick={() => (ws.openFile(x.path, { start: x.line, end: x.line }), onDone())}>
      {ws.layout.shortPath(x.path)}:{x.line}
    </button>
  );
  const t = di.type;
  const pick = di.picked && (
    <>
      。そのうち <code>{di.picked}</code> だけを使う（Pick で、使うメソッドだけに絞っている）
    </>
  );
  const keyed = di.keyed && (
    <>
      <code>{di.keyed}</code>（名前）ごとに 1 つずつ持つ入れ物で、中身は{" "}
    </>
  );
  return (
    <div class="hover-di">
      <div>
        <span class="badge di-badge">DI</span> <strong>部品の出どころ</strong>
      </div>
      <p>
        <code>{di.cls}</code> は <code>{di.param}</code> を自分では作らず、new されるときに外から受け取る（DI: 使う部品を外から渡してもらう作り）。
      </p>
      {di.sites.length ? (
        <p>
          渡している所:{" "}
          {di.sites.map((x, i) => (
            <>
              {i > 0 && "、"}
              {x.text && (
                <>
                  <code>{x.text}</code> …{" "}
                </>
              )}
              <At x={x} />
            </>
          ))}
        </p>
      ) : (
        <p>new している所は見つからなかった（テストの中だけで作っているのかもしれない）。</p>
      )}
      {t?.kind === "interface" && (
        <>
          <p>
            型: {keyed}interface <code>{t.name}</code>（<At x={t} />）{pick}。interface はメソッドの名前と型だけの約束で、中身は無い。
          </p>
          {di.impls.length === 1 ? (
            <p>
              実際に動くのは: <b>{di.impls[0]!.name}</b>（<At x={di.impls[0]!} />）。中身はここを読む。
            </p>
          ) : di.impls.length ? (
            <>
              <p>実際に動くのは、次の {di.impls.length} つのどれか（渡している所と設定で決まる）:</p>
              <ul>
                {di.impls.map((x) => (
                  <li>
                    <b>{x.name}</b>（<At x={x} />）
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>この interface を実装したクラスは見つからなかった。</p>
          )}
        </>
      )}
      {t?.kind === "class" && (
        <p>
          型: {keyed}クラス <code>{t.name}</code>（<At x={t} />）{pick}。interface を通さず、このクラスをそのまま受け取る。
        </p>
      )}
      {t && t.kind !== "class" && t.kind !== "interface" && (
        <p>
          型: <code>{t.name}</code>（部品ではなく、設定の値などを受け取っている）
        </p>
      )}
      {di.testSites > 0 && (
        <p class="sub">
          テストでは、代わりに偽物を渡して new している（{di.testSites} か所）。外から渡す作りにしているのは、こうして DB や外部サービス無しで試せるようにするため。
        </p>
      )}
    </div>
  );
}
