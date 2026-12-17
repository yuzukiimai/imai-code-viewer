// 置き場所（層）とファイルの名前の説明。profile.json の layers・fileRules・packages と、本体に持つよくあるもの。
// - layers: パスに合う最初のもの（profile のものが先）。帯の「置き場所」、ファイルのリンクの横の名前、ツリーの説明、地図の色に使う
// - fileRules: ファイルの名前で決まる説明（package.json など）。帯の「このファイル」の先頭に出す
// - packages: パスを短く見せる（app/api/src/x.ts → api/x.ts）
// 正規表現は文字で受け取り、ここで作る。作れないものは使わない。

/** 層の色。entry: 入口、work: 仕事の手順、rule: 決まり・型、data: DB・外とのやり取り、view: 画面、other: そのほか */
export type LayerColor = "entry" | "work" | "rule" | "data" | "view" | "other";
/** arch: 層の大まかな呼び名（presentation 層など）。機能の地図の区切りの箱に〈〉で出す */
export type LayerRule = { pattern: string; name: string; desc: string; color?: LayerColor; arch?: string };
export type FileRule = { pattern: string; desc: string };
export type PackageRoot = { name: string; root: string };
export type Layout = { layers: LayerRule[]; fileRules: FileRule[]; packages: PackageRoot[] };

export type Layer = { name: string; desc: string; color: LayerColor; dir: string; arch?: string };

/**
 * クラウド（AWS など）の設定をコードで書いた所（IaC）。アプリの infrastructure 層と名前が重なるので、先に分ける。
 * リポジトリの直下の infra/・cdk/・terraform/ など、packages/・apps/ の下の infra/ など、どこにあっても cdk/・terraform/・pulumi/、.tf のファイル
 */
export const IAC_LAYER: LayerRule = {
  pattern: "^(infra|infrastructure|iac|deploy|deployment|terraform|cdk|pulumi)/|^(packages|apps)/(infra|infrastructure|iac|cdk)/|(^|/)(cdk|terraform|pulumi)/|\\.tf$",
  name: "インフラの設定（AWS などのクラウド）",
  desc: "クラウド（AWS など）に作るもの（サーバー・DB・ネットワークなど）を、コードで書いた設定（IaC）。アプリのコードの層ではない。",
  color: "other",
};

/**
 * レイヤードアーキテクチャでよく使うフォルダの名前（profile に layers が無くても、どのリポジトリでも効く）。
 * 並びは外側（URL・画面）から内側（domain）、その外（DB・外のサービス）の順。層のつながりの列の順にも使う。
 * presentation 層は、受けるものの違いを札の字でも分ける（画面・API・裏の処理）。routes/ が画面にもサーバーの入口にも使われるため
 * 名前の合うフォルダが無いリポジトリでは何も出ない
 */
export const ARCH_LAYERS: LayerRule[] = [
  { pattern: "(^|/)(routes|pages)/.*\\.(tsx|jsx|vue|svelte)$", name: "画面（routes）", desc: "ファイルの場所で URL が決まる画面。", color: "view", arch: "presentation 層（画面）" },
  { pattern: "(^|/)(routes|controllers?|handlers|presentation|interfaces)/", name: "URL を受ける所（routes・controllers）", desc: "URL を受け、入力を確かめ、仕事の手順（services など）を呼んで、結果を返す。業務の決まりはここに書かない。", color: "entry", arch: "presentation 層（API）" },
  { pattern: "(^|/)middlewares?/", name: "middleware", desc: "多くの URL の前後に挟む処理（ログ・認証・エラーの扱いなど）。", color: "entry", arch: "presentation 層（API）" },
  { pattern: "(^|/)workers?/", name: "workers（裏で動く処理）", desc: "URL を受けずに、裏で動く処理（キューを読む・決まった時間に動く など）。", color: "entry", arch: "presentation 層（裏の処理）" },
  { pattern: "(^|/)(services|usecases?|use-cases|application|interactors?)/", name: "仕事の手順（services・usecases）", desc: "1 つの仕事（ユースケース）の手順をまとめる。業務の決まりは domain を使い、データの出し入れは repository などに頼む。", color: "work", arch: "application 層" },
  { pattern: "(^|/)(domain|domains|entities|entity|models?|value-objects?)/", name: "業務の決まり（domain）", desc: "業務の決まりと型。DB や URL などに頼らない、いちばん内側。ほかの層から使われるが、自分はほかの層を使わない。", color: "rule", arch: "domain 層" },
  { pattern: "(^|/)(infrastructures?|infra|repositories|repository|adapters?|gateways?)/", name: "外とのやり取り（infrastructure）", desc: "DB や外のサービスとのやり取りの実装。domain が決めた約束（interface）を満たす。", color: "data", arch: "infrastructure 層" },
  { pattern: "(^|/)(db|database)/", name: "DB（接続・スキーマ）", desc: "DB への接続と、テーブルの形（スキーマ）。", color: "data", arch: "infrastructure 層" },
];

/** どのプロジェクトにもある置き場所（profile に無いときに使う） */
const BUILTIN_LAYERS: LayerRule[] = [
  { pattern: "^\\.github/workflows/", name: ".github/workflows（CI）", desc: "GitHub Actions の設定。push や PR のたびに、テスト・ビルドなどを自動で動かす。", color: "other" },
  { pattern: "^\\.github/", name: ".github", desc: "GitHub の設定（PR のテンプレート・CI など）。", color: "other" },
  { pattern: "^\\.gitlab/", name: ".gitlab", desc: "GitLab の設定（MR のテンプレートなど）。", color: "other" },
  { pattern: "^\\.vscode/", name: ".vscode", desc: "VS Code の設定（デバッグの起動のしかたなど）。", color: "other" },
  { pattern: "^\\.devcontainer/", name: ".devcontainer（開発コンテナ）", desc: "VS Code の開発コンテナの設定。", color: "other" },
  { pattern: "^\\.githooks/|^\\.husky/", name: "git のフック", desc: "コミットやプッシュの前に、自動でチェックを動かすスクリプト。", color: "other" },
  { pattern: "^\\.claude/", name: "Claude Code の設定", desc: "AI の開発支援ツール Claude Code の設定・スキル・エージェント。", color: "other" },
  { pattern: "^(?!docs?/)(.*/)?(test|tests|__tests__|spec|e2e)/", name: "テスト", desc: "コードが期待どおりに動くかを確かめるテスト。使い方の実例としても読める。", color: "other" },
  { pattern: "(^|/)fixtures?/", name: "テストの材料", desc: "テストで使う、決まった入力や偽物の道具。", color: "other" },
  { pattern: "^docs?/", name: "文書", desc: "設計・使い方・決まりごとなどの文書。", color: "other" },
  { pattern: "(^|/)scripts?/", name: "スクリプト", desc: "開発や運用の手順を動かす小さなプログラム。", color: "other" },
  { pattern: "(^|/)migrations?/", name: "マイグレーション", desc: "DB の形（テーブルなど）を変える手順。順に当てていく。", color: "data" },
  IAC_LAYER,
  ...ARCH_LAYERS,
  { pattern: "(^|/)public/", name: "public（そのまま配るファイル）", desc: "画像・アイコンなど、加工せずにそのまま配るファイル。", color: "view" },
  { pattern: "(^|/)components?/", name: "components（画面の部品）", desc: "画面の部品（コンポーネント）。", color: "view" },
  { pattern: "(^|/)hooks/", name: "hooks（フック）", desc: "use で始まる、状態と画面をつなぐ関数。", color: "work" },
  { pattern: "(^|/)(lib|libs|utils?|helpers?)/", name: "道具", desc: "いろいろな所から使う、共通の道具。", color: "other" },
  { pattern: "^[^/]+$", name: "リポジトリの直下", desc: "リポジトリ全体に効く設定と説明（依存の管理・ビルド・書き方のチェックなど）。", color: "other" },
];

/** ファイルの名前で決まる説明 */
const BUILTIN_FILE_RULES: FileRule[] = [
  { pattern: "(^|/)package\\.json$", desc: "このパッケージが使うライブラリ（dependencies）と、動かすコマンド（scripts）の一覧。" },
  { pattern: "(^|/)pnpm-lock\\.yaml$|(^|/)package-lock\\.json$|(^|/)yarn\\.lock$|(^|/)bun\\.lockb?$", desc: "入れたライブラリの正確なバージョンの記録。自動で書かれる。手で書き換えない。" },
  { pattern: "(^|/)pnpm-workspace\\.yaml$", desc: "このリポジトリの中のパッケージの一覧と、pnpm の設定。" },
  { pattern: "(^|/)tsconfig[^/]*\\.json$|(^|/)jsconfig\\.json$", desc: "TypeScript の設定。型のチェックのしかたや、JavaScript への変換のしかたを決める。" },
  { pattern: "(^|/)Dockerfile[^/]*$|\\.dockerfile$", desc: "コンテナのイメージ（アプリを動かす環境）の作り方。" },
  { pattern: "(^|/)(compose|docker-compose)[^/]*\\.ya?ml$", desc: "docker compose で、いくつかのコンテナをまとめて動かす設定。" },
  { pattern: "(^|/)vitest\\.config\\.[cm]?[jt]s$|(^|/)jest\\.config\\.[cm]?[jt]s$", desc: "テストの道具の設定。" },
  { pattern: "(^|/)vite\\.config\\.[cm]?[jt]s$", desc: "画面の開発サーバーとビルド（Vite）の設定。" },
  { pattern: "(^|/)next\\.config\\.[cm]?[jt]s$", desc: "Next.js の設定。" },
  { pattern: "(^|/)drizzle\\.config\\.[cm]?[jt]s$", desc: "Drizzle の設定。テーブルの定義からマイグレーション（DB の形を変える SQL）を作るときに使う。" },
  { pattern: "(^|/)biome\\.jsonc?$", desc: "書き方のチェックと整形（Biome）の設定。" },
  { pattern: "(^|/)(\\.eslintrc[^/]*|eslint\\.config\\.[cm]?[jt]s)$", desc: "書き方のチェック（ESLint）の設定。" },
  { pattern: "(^|/)(\\.prettierrc[^/]*|prettier\\.config\\.[cm]?[jt]s)$", desc: "整形（Prettier）の設定。" },
  { pattern: "(^|/)\\.editorconfig$", desc: "エディターの設定（字下げの幅・改行の種類など）を、どのエディターでもそろえる。" },
  { pattern: "(^|/)(\\.nvmrc|\\.node-version|\\.tool-versions|mise\\.toml)$", desc: "使う道具（Node など）のバージョンの指定。" },
  { pattern: "(^|/)\\.npmrc$", desc: "npm・pnpm の設定（ライブラリの取り方など）。" },
  { pattern: "(^|/)README(\\.[\\w-]+)?\\.md$", desc: "このフォルダの説明書。" },
  { pattern: "(^|/)CHANGELOG\\.md$", desc: "版ごとの変更の記録。" },
  { pattern: "(^|/)(LICENSE|LICENCE)(\\.\\w+)?$", desc: "このコードを使ってよい条件（ライセンス）。" },
  { pattern: "(^|/)CLAUDE\\.md$", desc: "Claude Code（AI の開発支援ツール）への指示書。" },
  { pattern: "(^|/)\\.gitignore$", desc: "git で管理しないファイルの一覧。" },
  { pattern: "(^|/)\\.dockerignore$", desc: "コンテナのイメージを作るときに、持ち込まないファイルの一覧。" },
  { pattern: "(^|/)\\.gitattributes$", desc: "git がファイルをどう扱うか（改行・差分の出し方など）の設定。" },
  { pattern: "(^|/)\\.env\\.(example|sample|template)$", desc: "環境変数（設定の値）の見本。本物の値は別のファイルに書き、git には入れない。" },
  { pattern: "(^|/)Makefile$", desc: "make で動かすコマンドの一覧。" },
  { pattern: "(^|/)\\.gitlab-ci\\.yml$", desc: "GitLab の CI（自動のテスト・ビルド・デプロイ）の設定。" },
  { pattern: "^\\.github/workflows/[^/]+\\.ya?ml$", desc: "GitHub Actions の 1 つの流れ（いつ・何を動かすか）。" },
  { pattern: "(^|/)renovate\\.json5?$|(^|/)\\.github/dependabot\\.ya?ml$", desc: "依存ライブラリの更新を自動で提案する道具の設定。" },
  { pattern: "(^|/)cdk\\.json$", desc: "AWS CDK の設定（どのファイルから動かすか など）。" },
  { pattern: "(^|/)cdk\\.context\\.json$", desc: "AWS CDK が調べた結果の記録（自動で書かれる）。" },
  { pattern: "(^|/)go\\.mod$", desc: "Go のモジュールの名前と、使うライブラリの一覧。" },
  { pattern: "(^|/)(pyproject\\.toml|requirements[^/]*\\.txt|setup\\.py)$", desc: "Python のパッケージの設定と、使うライブラリの一覧。" },
  { pattern: "(^|/)Cargo\\.toml$", desc: "Rust のパッケージの設定と、使うライブラリの一覧。" },
  { pattern: "(^|/)index\\.html$", desc: "画面の土台の HTML。スクリプトがこの中に画面を描く。" },
  { pattern: "\\.d\\.ts$", desc: "型だけを書いたファイル（JavaScript のライブラリなどに、TypeScript の型を付ける）。" },
  { pattern: "\\.pem$|\\.crt$", desc: "証明書。" },
];

const COLORS = new Set<LayerColor>(["entry", "work", "rule", "data", "view", "other"]);
const re = (p: string): RegExp | null => {
  try {
    return new RegExp(p);
  } catch {
    return null;
  }
};

export type CompiledLayout = {
  layerOf(path: string): Layer | null;
  /** 当たった置き場所の順番（profile のものが先。当たらなければ大きな数）。読む順に使う */
  layerRank(path: string): number;
  fileRule(path: string): string;
  shortPath(path: string): string;
  /** そのファイルが入っているパッケージの名前（profile の packages。無ければ undefined） */
  packageOf(path: string): string | undefined;
};

/** profile の置き場所と、本体のよくあるものを合わせて、使える形にする（profile のものが先） */
export function compileLayout(l: Partial<Layout> = {}): CompiledLayout {
  const layers = [...(l.layers ?? []), ...BUILTIN_LAYERS].flatMap((x) => {
    const r = re(x.pattern);
    return r ? [{ ...x, r, color: x.color && COLORS.has(x.color) ? x.color : ("other" as const) }] : [];
  });
  const rules = [...(l.fileRules ?? []), ...BUILTIN_FILE_RULES].flatMap((x) => {
    const r = re(x.pattern);
    return r ? [{ ...x, r }] : [];
  });
  // 長い root から当てる
  const pkgs = [...(l.packages ?? [])].filter((p) => p.root && p.name).sort((a, b) => b.root.length - a.root.length);
  const layerCache = new Map<string, Layer | null>();
  return {
    layerOf(path) {
      if (layerCache.has(path)) return layerCache.get(path)!;
      const hit = layers.find((x) => x.r.test(path));
      const v = hit
        ? { name: hit.name, desc: hit.desc, color: hit.color, dir: path.includes("/") ? `${path.slice(0, path.lastIndexOf("/"))}/` : "", ...(hit.arch ? { arch: hit.arch } : {}) }
        : null;
      layerCache.set(path, v);
      return v;
    },
    layerRank(path) {
      const i = layers.findIndex((x) => x.r.test(path));
      return i < 0 ? layers.length : i;
    },
    fileRule: (path) => rules.find((x) => x.r.test(path))?.desc ?? "",
    shortPath(path) {
      for (const p of pkgs) {
        const root = p.root.replace(/\/$/, "");
        if (path.startsWith(`${root}/`)) return `${p.name}/${path.slice(root.length + 1)}`;
      }
      return path;
    },
    packageOf: (path) => pkgs.find((p) => path.startsWith(`${p.root.replace(/\/$/, "")}/`))?.name,
  };
}
