# 構成

## 全体

```
ブラウザ（Preact）  ──HTTP/JSON──▶  Node のサーバー  ──spawn──▶  claude -p
        ▲                                  │
        └──────────SSE（知らせ）────────────┘
```

- サーバーは Node の標準機能だけで書いている。`.ts` は Node がそのまま動かす（型を取り除くだけ）ので、サーバーのビルドは無い
- 画面は Vite でビルドし、`dist/web/` に出す。ふだんはサーバーがそれを返す。開発中は Vite が返し、`/api` をサーバーへ中継する
- 依存は `preact`（画面）と、開発用の `vite`・`typescript`・`@types/node` だけ

## フォルダ

```
src/
  shared/types.ts        API の型。サーバーと画面の両方から読む
  shared/〇〇.ts          サーバーと画面の両方で使う、Node にもブラウザにも依存しない処理（検索語の正規表現など）
  shared/layout.ts       置き場所（層）・ファイルの名前の説明・パスを短く見せる決まり（profile.json と本体のよくあるもの）
  shared/syntax/         字句解析（tokenize.ts）と、ファイルの「このファイルは何か」（outline.ts は JS・TS、plain-outline.ts はそれ以外）。
                         文法の解説の見分け方（analyze.ts → resolve.ts。code-syntax.ts の syntaxKeys で、ファイルの中の早見表の項目を集める）
  shared/api-ja.ts       組み込み・ライブラリの関数の日本語の説明の辞書
  server/
    main.ts              起動（引数を読み、待ち受ける）
    app.ts               リクエストの処理の組み立て。テストからは handler を直接呼ぶ
    config.ts            設定とモデルの一覧
    http/                ルーター・応答・安全の確認・SSE・静的ファイル
    routes/              API の道。ここでは引数を読んで、処理は下の層に任せる
    projects/            開いたフォルダの一覧（registry）、組み立て（workspace）、フォルダ選択（browse）、設定（profile）、profile.json の下書き（profile-draft-service.ts。Claude に作らせ、正規表現などを確かめ、選んだ項目を入れる）
    files/               ファイルの一覧と読み出し（git と普通のフォルダ）、秘匿ファイル、関係する文書（related-docs.ts）
    threads/             質問のスレッド
    notes/               メモ
    reads/               読んだ記録
    anchoring/           質問・メモを、コードが変わったあとも正しい行に付け直す
    claude/              claude の起動、出力の読み取り、指示文、使用量（usage.ts。保存データの場所の usage.json と、ターミナルの claude の分の usage-terminal.json）
    search/              全文検索
    learn/               日本語訳・まとめて日本語化・コードツアー・用語集・地図の説明の直し（Claude に JSON で作らせる）。
                         コードの変換（convert-service.ts。TS → JS は AI なしで ts-to-js.ts、やさしい書き方は Claude）と、そのルールの md の読み書き（convert-rules.ts）。
                         前提知識に、このリポジトリの例と profile の primer を足す（primer.ts。中身は shared/primer-data.ts）。
                         profile に書いたツアー（profile-tours.ts。比べる元のコミットは map-fix-service.ts の openBase で読む）
    code/                import のつながり（code-service.ts）、import の書き方をファイルの場所に直す（resolve.ts。tsconfig の paths・パッケージ・profile の importAliases）、よく使うライブラリの説明（libs.ts）、組み込み・ライブラリの関数と早見表の書き方の使われ方（usage.ts）、起動の入口と入口からの道・層のつながり（entries.ts）、読み手（readers.ts。URL の一覧・テーブル・画面・画面が呼ぶ URL）、データの流れ（signals.ts。同じ名前で結ばれた送る側と受け取る側）、import した名前とまとめ役を通した使い方（import-names.ts）
    lsp/                 言語サーバー（LSP）との通信、定義・参照・ホバー・名前で探す・呼び出し階層。無い言語は文字の検索で代わりに探す。
                         処理の流れ（flow.ts。URL・画面から、呼び出し階層と実装をたどる）。ホバーの「部品の出どころ（DI）」（di.ts）
    git/                 git・gh・glab を動かす道具（run.ts）と、ref を調べる道具（refs.ts）、行の変更履歴（blame.ts）。「Git」タブの操作（git-service.ts。見ているフォルダの git を書き換えるのはここだけ。道は routes/git.ts）と、状態の読み取り（status-parse.ts）
    hosts/               PR（GitHub の gh）・MR（GitLab の glab）を同じ形（Host）で読む。detect.ts がどちらかを決める
    checkouts/           ブランチ・PR/MR の一覧と、git worktree での取り出し・取り直し・片付け
    （routes/pdfjs.ts は、pdf.js が PDF を描くときに読みに来る付属のファイル（文字の対応表・基本の字の形など）を node_modules/pdfjs-dist から返す）
    （routes/site.ts は、HTML のプレビュー用に、フォルダの中のファイルを /api/projects/:id/site/<パス> の形で返す。どれにも CSP の sandbox を付ける。道の最後を "/*" にすると残りが params.rest に入る）
    terminal/            下の欄のターミナル（node-pty でシェルを動かす。出力はプロジェクトごとに 1 本の SSE、入力・大きさは POST。道は routes/terminal.ts。つなぎ直した画面に送る「今の画面」は screen.ts）
    changes/             差分（diff-parse.ts は git の出力を読む純粋な関数）、PR/MR のコメント、質問に足す変更の情報と、まとめの指示（change-prompt.ts）、変更のまとめ（summary-service.ts）
  web/
    main.tsx             画面の入口
    app/                 URL と一番外側の部品
    api/client.ts        API を呼ぶ道具
    features/<機能>/      機能ごとの部品とフック
    features/annotations/ 行に付くもの（質問・メモ）。コードとプレビューの両方から使う
    components/          機能をまたいで使う小さな部品
    features/markdown/   .md のプレビュー、マーメイドの図、Markdown の中のリンクのクリック
    features/learn/      日本語訳の列、まとめて日本語化、コードツアー（一覧・再生）、用語集、前提知識、組み込み・ライブラリの関数。
                         説明の中の言葉から前提知識・用語集へのリンクは lib/term-links.ts
    features/nav/        ホバーの説明、定義へ移動・参照（左の「参照」タブ）。名前で探すのは、ツリーの検索欄（files/tree-search.ts）
    features/terminal/   ターミナル（下の欄か、ペインのタブ。TerminalDock.tsx。xterm.js で描く。出したときに初めて読み込む）
    features/walk/       左の欄の「たどる」。入口から 1 つずつ先へ進む（WalkPanel.tsx）。進める先の決め方はサーバーの code/walk.ts
    features/convert/    コードの変換の結果のタブ（ConvertView.tsx。map=conv:js:<path>）とルールの編集。見出しのボタン（JS にする・やさしく・JS＋やさしく）は viewer/ConvertButtons.tsx
    features/syntax/     文法の早見表と、辞書の項目の表示
    features/git/        左の「Git」タブ（GitPanel.tsx）と、真ん中の差分（GitDiffView.tsx。map=git:staged:<パス>・git:work:<パス>。行の組み立ては diff-rows.ts。変わっていない所をたたむのは、コード・変換と共通の viewer/Fold.tsx と lib/fold.ts）
    features/changes/    ブランチ・PR/MR: 上の帯の一覧（BranchMenu）、真ん中の「変更」タブ（ChangesPage。タブの名前は map:changes）、左の「変更」タブ（ファイルの一覧）、コードの差分の色、PR/MR のコメント（ReviewThreadView。出す行と、指摘への質問の結びつけは review-place.ts）
    lib/                 機能をまたいで使う、画面に依存しない道具（エスケープ、色付け、Markdown の変換）
    lib/markdown/        parse（ブロックに分け、元の行の番号を持たせる）→ render（HTML の文字にする）
    features/feature-scope/ 機能で絞る（ツリーの上のメニュー・読む順・「変更」タブの「この変更が効くところ」）。機能の一覧はサーバーの code/code-service.ts が作る
    features/feature-map/  機能の地図（?map=。1 つ・全部・つないだ地図。拡大縮小・移動）と、設計のページ（?map=overview。Overview.tsx）。処理の流れ（?map=flow:GET /users。FlowView.tsx。主な流れは shared/flow.ts）。mermaid の文字は shared/feature-map.ts、例のコードの切り出しと文書の表の読み取りは shared/map-guide.ts、文書が無いときのフォルダの役割は shared/dir-roles.ts
    features/workspace/  プロジェクトの画面（Workspace.tsx）。右の本体のタブと分割（Panes.tsx。並びの計算は panes.ts、今のペインは pane-context.ts）
    features/viewer/     コードの表示。FileBar.tsx はコードの上の帯「このファイル」と関係図、OutlineMenu.tsx は見出しの「目次」。PdfView.tsx は PDF（PdfPages.tsx が pdf.js で描く。開いたときに初めて読み込む。探す処理は pdf-find.ts）
    lib/syntax/          文法の解説とカッコの組。tokenize → analyze（文脈を見分ける）→ resolve（辞書の項目を決める）。この 3 つは shared/syntax/ にある（サーバーも使い方を数えるため）。dictionary.ts が辞書。TS 以外のファイルは dictionary-other.ts（辞書）と other-resolve.ts（行の文字列から見分ける）で、どちらもそういうファイルや早見表を開いたときに読み込む。一番上の宣言を集めて「何が変わったか」を一言にする処理（declarations.ts・symbol-changes.ts）も shared/syntax/ にある（サーバーが「変更」タブの一言を作るため）
    public/vendor/       写してきたライブラリ（mermaid）。ビルドでそのまま dist/web/ に入る
    public/icons/        ファイルのアイコン（Material Icon Theme）。scripts/import-icons.ts で取り込む
    styles/              CSS。色は theme.css の変数だけで変える
rules/                   やさしい書き方への変換のルール（easy.md）。全部のプロジェクトで共通。git で管理する（環境変数 ICV_RULES で替えられる）
scripts/                 開発の道具（アイコンの取り込みなど）。node scripts/〇〇.ts で動かす。claude-statusline.mjs は、ターミナルの claude の使用量を伝えるステータスライン
test/
  server/                API のテスト（handler を直接呼ぶ。偽の claude を使う）
  web/                   画面側の、DOM を使わない関数のテスト
  fixtures/              偽の claude、偽の gh・glab（fake-host.mjs）、偽の言語サーバー（fake-lsp.mjs。呼び出し階層だけ答える）
```

## データ

アプリのフォルダの `data/`（`ICV_HOME` で替えられる）に置く。git では無視する（見ているフォルダのコードの訳や PR/MR のコメントが入るため、コミットしない）。アプリのフォルダを消すと、データも消える。
フォルダを選ぶ画面の「データを消す」で、`projects/<id>/` と、そこから取り出した PR/MR・ブランチ（子のプロジェクトのデータと `worktrees/<id>/`。git worktree remove で片付ける）を消し、一覧からも外す（`checkouts/checkout-service.ts` の purgeProject）。一覧から外したフォルダのデータ（一覧に無い id のフォルダ）は orphans・purgeOrphan で数えて消す。
アプリ自身のフォルダを開いているときは、ファイルの見張りから `data/` を外す（保存のたびに「ファイルが変わった」になって、読み直しが続くため）。

```
projects.json                 開いたフォルダの一覧
projects/<id>/threads.json    質問と回答
projects/<id>/notes.json      メモ
projects/<id>/reads.json      読んだ記録
projects/<id>/profile.json    プロジェクトごとの設定（任意）
projects/<id>/profile.prev.json  下書きを入れる前の profile.json
projects/<id>/profile-draft.json Claude が作った profile.json の下書き（確かめた結果付き）
projects/<id>/ja-index.json   どのファイルに、どの中身の日本語訳を付けたか
projects/<id>/ja/<hash>.json  日本語訳。ファイルの中身のハッシュごと
projects/<id>/tours.json      コードツアー
projects/<id>/convert.json    やさしい書き方に変換した結果（ファイルごとに 1 つ。JavaScript にしたものは保存しない）
projects/<id>/glossary.json   用語集（自動で集めたもの・手で足したもの）
projects/<id>/map-fix.json    設計の説明の直し（反映したもの・Claude の直し案）
projects/<id>/review.json     PR・MR のコメント（取り出した PR/MR のプロジェクトだけ）
projects/<id>/summary.json    Claude が作った変更のまとめ（1 つだけ）
worktrees/<元の id>/<key>/    取り出した PR/MR・ブランチのフォルダ（git worktree）。key は pr-12・mr-62・branch-〇〇
```

取り出した PR/MR・ブランチは、`projects.json` に「子のプロジェクト」（`parentId`・`checkout` 付き）として登録する。質問・メモ・訳は id ごとなので、元のフォルダと自然に分かれる。設定（`profile.json`）は元のプロジェクトのものを使う。

`<id>` はフォルダの名前と、フォルダの場所のハッシュから作る。フォルダを動かすと別のプロジェクトとして扱う。

## 機能を足すときの手順

例として「メモ」を足すとき:

1. `src/shared/types.ts` に、API でやりとりする型を足す
2. `src/server/notes/` に、保存と処理を書く（`threads/thread-service.ts` が見本）
3. `src/server/projects/workspace.ts` の `Project` に足し、組み立てる
4. `src/server/routes/` に道を足す。道が増えてきたら、`routes/notes.ts` のように機能ごとのファイルに分ける
5. `src/web/api/client.ts` に呼び出しを足す
6. `src/web/features/notes/` に部品を書き、`Workspace.tsx` から使う
7. `test/server/` にテストを足す

プロジェクト固有のこと（層の名前、入口のフォルダ、用語集など）は本体に書かず、`profile.json` から読むようにする。

## 決めたこと

- 型の書き方: `erasableSyntaxOnly`。Node がそのまま動かせるように、enum とコンストラクタ引数のプロパティは使わない。import には `.ts` の拡張子を付ける
- 状態の管理: ライブラリを使わず、Preact のフックと context で持つ。重くなったら `@preact/signals` を考える
- Preact は 11。style に数を渡しても px は付かない（React・Preact 10 と違う）。位置や大きさは `${n}px` の文字で渡す
- 右の本体はタブと分割（Panes.tsx）。URL は「選んでいるペインの、選んでいるタブ」を表す。ファイルを開く部品は今まで通り `navigate`（ws.openFile）を呼ぶだけで、Panes が URL の変化を見て、選んでいるペインで開く。キー操作（⌘F など）を受ける部品は `usePane().focused` を見て、選んでいるペインのときだけ受ける。スクロールの入れ物はペインごとの `.main`
- サーバーからの知らせ（SSE）は `lib/visible-sse.ts` の `openWhileVisible` でつなぐ。タブが見えている間だけつなぎ、裏に回ったら切る。見えたらつなぎ直し、裏の間の分を読み直す（ブラウザは同じ相手へのつなぎを 6 本までしか持てないため。タブを何枚開いても固まらないように）
- ブラウザに覚えさせる設定（モデル・長さ・細かさ・表示の切り替え・左の欄の幅など）は `lib/stored.ts` の `useStored` で持つ。1 つの部品で変えると、同じ設定を使う部品が全部そろう
- 左の欄のタブは、切り替えても消さずに隠すだけ（`hidden`）。ツリーの開き具合・検索の結果を残すため。コードの表示（CodeView）はファイルごとに作り直す（`key`）。スクロールの位置は `viewer/scroll-memory.ts` がファイルごとに覚える
- Markdown: ライブラリを使わず、`lib/markdown/` で自前で変換する。プレビューから元の行に質問するため、ブロックごとに行の番号が要る。HTML のタグは文字として出す（Claude の回答や他人の文書の中のスクリプトを動かさないため）
- 画面の中の HTML: Markdown や色付けで作った HTML は、文字をすべてエスケープしてから、決まったタグだけを足す。`dangerouslySetInnerHTML` に渡してよいのは、この 2 つ（`lib/markdown/render.ts`・`lib/highlight.ts`）が作ったものだけ
- URL: ライブラリを使わず、history API で切り替える（`src/web/app/route.ts`）
- Claude に資料を作らせる処理（日本語訳・ツアー・用語集）は、`claude/json-job.ts` の `runClaudeJson` を通す。答えは必ず検証してから保存する（行の番号をファイルに収める、無いファイルを除くなど）
- 文法の解説とカッコの組は、画面の中で自前の字句解析で行う（`shared/syntax/` と `lib/syntax/`）。TypeScript 7 の構文木の API は unstable で、プロジェクトの外のファイルを扱えないため
- ブランチ・PR/MR は、今の作業フォルダを切り替えずに `git worktree` で別のフォルダに取り出して見る。手元の作業に触らないため。GitHub と GitLab の違いは `hosts/` の中に閉じ込める
- コードの解析（定義へ移動など）は LSP で行う。TypeScript 7 は JS から呼べる API が安定していないため。TS・JS はアプリに入っている `tsc --lsp --stdio`、ほかの言語は `profile.json` の `languageServers`
