// 画面が見えている間だけ SSE をつなぐ（lib/visible-sse.ts）。document と EventSource は偽物
import assert from "node:assert/strict";
import { test } from "node:test";

class FakeES {
  static all: FakeES[] = [];
  closed = false;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeES.all.push(this);
  }
  close() {
    this.closed = true;
  }
}
const listeners = new Set<() => void>();
const doc = {
  hidden: false,
  addEventListener: (_: string, f: () => void) => listeners.add(f),
  removeEventListener: (_: string, f: () => void) => listeners.delete(f),
};
Object.assign(globalThis, { document: doc, EventSource: FakeES });
const setHidden = (h: boolean) => {
  doc.hidden = h;
  for (const f of listeners) f();
};

test("SSE: 裏に回ったら切り、見えたらつなぎ直して読み直す。やめたら見張りも外す", async () => {
  const { openWhileVisible } = await import("../../src/web/lib/visible-sse.ts");
  let resumed = 0;
  const stop = openWhileVisible("/e", () => {}, () => resumed++);
  assert.equal(FakeES.all.length, 1);
  assert.equal(resumed, 0);
  setHidden(true);
  assert.equal(FakeES.all[0]?.closed, true);
  setHidden(false);
  assert.equal(FakeES.all.length, 2);
  assert.equal(FakeES.all[1]?.closed, false);
  assert.equal(resumed, 1);
  // 見えたままの合図が重なっても、つなぎは増えない
  setHidden(false);
  assert.equal(FakeES.all.length, 2);
  stop();
  assert.equal(FakeES.all[1]?.closed, true);
  assert.equal(listeners.size, 0);
});
