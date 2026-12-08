#!/usr/bin/env node
// `icv [フォルダ]` で起動するための入口。中身は src/server/main.ts。
// Node 22.18 以降は .ts をそのまま動かせる（型を取り除くだけ）ので、ビルドは要らない。
import("../src/server/main.ts");
