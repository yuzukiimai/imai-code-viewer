// よく使うライブラリの、ひとことの説明（「使っているもの」に出す）。どのプロジェクトでも同じなので本体に持つ。
const LIBS: Record<string, string> = {
  react: "画面を部品（コンポーネント）の組み合わせで作るライブラリ",
  "react-dom": "React の画面を、ブラウザに描く",
  preact: "React と同じ書き方で画面を作る、小さなライブラリ",
  vue: "画面を部品の組み合わせで作るライブラリ（Vue）",
  next: "React で Web サイトを作る仕組み（Next.js）",
  hono: "API のサーバーを作るライブラリ。URL ごとの処理（ルート）を書く",
  "@hono/node-server": "Hono のサーバーを Node.js で動かす",
  "@hono/zod-validator": "Hono で、届いた入力を Zod のスキーマで確かめる",
  express: "API のサーバーを作るライブラリ（Express）",
  fastify: "API のサーバーを作るライブラリ（Fastify）",
  "drizzle-orm": "DB のテーブルと SQL を TypeScript で書くライブラリ（ORM）",
  "drizzle-zod": "Drizzle のテーブルの定義から、Zod のスキーマを作る",
  "drizzle-kit": "Drizzle のマイグレーション（DB の形を変える SQL）を作る道具",
  prisma: "DB のテーブルを定義して読み書きするライブラリ（ORM）",
  "@prisma/client": "Prisma で DB を読み書きする",
  zod: "データの形の決まり（スキーマ）を書き、入力が正しいかを確かめる",
  "@tanstack/react-router": "URL ごとに出す画面を決める（ルーター）",
  "@tanstack/react-query": "サーバーから取ってきたデータを覚えておき、取り直す",
  "react-router": "URL ごとに出す画面を決める（ルーター）",
  "react-router-dom": "URL ごとに出す画面を決める（ルーター）",
  vitest: "テストを書いて動かす道具",
  jest: "テストを書いて動かす道具",
  "@testing-library/react": "React の画面をテストの中で描いて、押したり確かめたりする",
  "aws-cdk-lib": "AWS の構成（サーバー・ネットワーク・DB など）をコードで書く（AWS CDK）",
  constructs: "AWS CDK の部品の土台",
  pg: "PostgreSQL（DB）に直接つなぐ",
  mysql2: "MySQL（DB）に直接つなぐ",
  pino: "ログ（動いた記録）を出す",
  winston: "ログ（動いた記録）を出す",
  clsx: "CSS のクラス名を、条件に合わせてつなげる",
  axios: "HTTP でほかのサーバーを呼ぶ",
  "date-fns": "日付を計算したり、文字にしたりする",
  dayjs: "日付を計算したり、文字にしたりする",
  lodash: "配列やオブジェクトを扱う小さな道具の集まり",
  vite: "画面の開発サーバーとビルドの道具",
  "@mastra/core": "LLM（生成 AI）を呼ぶ処理を組み立てる",
  "@anthropic-ai/sdk": "Claude（Anthropic の AI）を呼ぶ",
  openai: "OpenAI の AI を呼ぶ",
  "@electric-sql/pglite": "プロセスの中で動く PostgreSQL。テストで本物の DB の代わりに使う",
};

export function libDesc(name: string): string {
  if (LIBS[name]) return LIBS[name]!;
  if (name.startsWith("node:") || ["fs", "path", "os", "crypto", "child_process", "http", "https", "url", "util", "events", "stream", "net", "zlib", "assert", "worker_threads", "readline", "buffer", "process", "timers"].includes(name)) {
    return "Node.js に最初から入っている機能";
  }
  if (name.startsWith("@aws-sdk/")) return "AWS のサービスを呼ぶ（AWS SDK）";
  if (name.startsWith("@tanstack/")) return "TanStack（ルーターなど）の道具";
  if (name.startsWith("@radix-ui/")) return "画面の部品（ボタン・メニューなど）の土台";
  if (name.startsWith("@types/")) return "ライブラリの型の定義";
  if (name.startsWith("@vitejs/") || name.startsWith("@tailwindcss/")) return "画面のビルドの道具";
  return "";
}
