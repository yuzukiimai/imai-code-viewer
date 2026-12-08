#!/usr/bin/env node
// テスト用の偽の言語サーバー。呼び出し階層だけに答える。
// 決まった形: どのファイルでも、position の行が 0（1 行目）なら「main」、1（2 行目）なら「helper」とする。
//   main は helper を 2 か所で呼ぶ。helper は b.fk のファイルの直下から呼ばれる。
let buf = Buffer.alloc(0);
let root = "";
const send = (m) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...m }), "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
};
const range = (line, c0, c1) => ({ start: { line, character: c0 }, end: { line, character: c1 } });
const item = (name, kind, uri, line) => ({ name, kind, uri, range: range(line, 0, 20), selectionRange: range(line, 9, 9 + name.length) });
const aUri = () => `${root}/a.fk`;
const bUri = () => `${root}/b.fk`;
const main = () => item("main", 12, aUri(), 0);
const helper = () => item("helper", 12, aUri(), 1);
function answer(m) {
  switch (m.method) {
    case "initialize":
      root = m.params.rootUri.replace(/\/$/, "");
      return { capabilities: { callHierarchyProvider: true } };
    case "textDocument/prepareCallHierarchy":
      return m.params.position.line === 0 ? [main()] : m.params.position.line === 1 ? [helper()] : null;
    case "callHierarchy/incomingCalls":
      return m.params.item.name === "helper"
        ? [{ from: main(), fromRanges: [range(4, 2, 8), range(5, 2, 8)] }, { from: item(`${root.replace("file://", "")}/b.fk`, 2, bUri(), 0), fromRanges: [range(2, 0, 6)] }]
        : [];
    case "callHierarchy/outgoingCalls":
      return m.params.item.name === "main" ? [{ to: helper(), fromRanges: [range(4, 2, 8), range(4, 10, 16), range(5, 2, 8)] }] : [];
    default:
      return null;
  }
}
process.stdin.on("data", (d) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    const head = buf.indexOf("\r\n\r\n");
    if (head < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, head).toString())?.[1]);
    if (buf.length < head + 4 + len) return;
    const m = JSON.parse(buf.subarray(head + 4, head + 4 + len).toString());
    buf = buf.subarray(head + 4 + len);
    if (m.id !== undefined && m.method) send({ id: m.id, result: answer(m) });
    if (m.method === "exit") process.exit(0);
  }
});
