// 前提知識: コードを読むのに要る、一般的な言葉と考え方。どのプロジェクトにも出てくるものだけを本体に持つ。
// - 「用語集」はそのプロジェクトの言葉、こちらは Web・TypeScript・React・DB・道具などの基本
// - 分野は、上から読むと分かりやすい順に並べた
// - 「このリポジトリでは」の例は、auto（ファイルのパスの正規表現。最初に合ったもの）で探す。
//   プロジェクトに合わせた例と分野は profile.json の primer で足す（server/learn/primer.ts）
// 項目: id・term（見出し）・en（英語や別名）・one（ひとことで）・body（くわしく）・like（たとえ）・see（関連する項目の id）・keys（見出し以外の言い方）
import type { PrimerItem } from "./types.ts";

/** 本体の項目。auto: [説明, ファイルのパスの正規表現, 探す文字] */
export type BuiltinPrimerItem = Omit<PrimerItem, "repo"> & { auto?: [string, string, string?][] };
export type BuiltinPrimerCategory = { id: string; title: string; lead: string; items: BuiltinPrimerItem[] };

const T = (id: string, term: string, en: string, one: string, body: string, opt: Partial<BuiltinPrimerItem> = {}): BuiltinPrimerItem => ({ id, term, en, one, body, ...opt });

export const PRIMER: BuiltinPrimerCategory[] = [
  {
    id: "web",
    title: "1. Web の基本",
    lead: "ブラウザとサーバーが、どうやってやり取りしているか。画面とサーバーのやり取りは、ほぼ全部これでできている",
    items: [
      T("client-server", "クライアントとサーバー", "client / server", "頼む側（クライアント）と、頼まれて答える側（サーバー）。", "Web では、ブラウザ（画面）がクライアント、API のプログラムがサーバー。クライアントが「これをちょうだい」と頼み（リクエスト）、サーバーが答える（レスポンス）。", {
        like: "お店のお客さん（クライアント）と、注文を受けて料理を出す店員（サーバー）。",
        see: ["http", "request-response"],
        keys: ["クライアント", "サーバー"],
      }),
      T("url", "URL", "", "ネットの上の場所を表す文字列。", "https://example.com/api/users?limit=10 のように書く。https は通信のしかた、example.com はサーバーの名前、/api/users はサーバーの中の場所（パス）、? の後ろはクエリ（追加の指定）。:id のように : で始まる部分は、実際の値（ID など）が入る所。", { see: ["route", "http"] }),
      T("http", "HTTP", "HyperText Transfer Protocol", "ブラウザとサーバーがやり取りするときの決まり。", "リクエストには「メソッド・URL・ヘッダー・本文」、レスポンスには「ステータスコード・ヘッダー・本文」が入る。https は、通信を暗号化した http。", {
        see: ["http-method", "status-code", "header", "request-response"],
      }),
      T("request-response", "リクエストとレスポンス", "request / response", "頼む（リクエスト）と、答える（レスポンス）の 1 往復。", "ブラウザがリクエストを送ると、サーバーは処理をしてレスポンスを返す。1 つのリクエストに 1 つのレスポンスが基本。SSE や WebSocket は、つないだままにして何度も送る特別な形。", {
        see: ["http", "sse", "websocket"],
        keys: ["リクエスト", "レスポンス"],
      }),
      T("http-method", "HTTP メソッド", "GET / POST / PUT / DELETE", "リクエストの種類。何をしたいかを表す。", "GET は読む、POST は作る（送る）、PUT・PATCH は書き換える、DELETE は消す。同じ URL でも、メソッドが違えば別の処理になる。", { see: ["rest-api"] }),
      T("status-code", "ステータスコード", "status code", "レスポンスの結果を表す 3 桁の数。", "200 番台は成功（200 成功、201 作った、204 成功で中身なし）、400 番台は頼み方が悪い（400 入力が正しくない、401 認証が要る、403 許されていない、404 見つからない、409 重複・競合）、500 番台はサーバーの側の失敗（500 想定外、503 今は使えない）。", { see: ["http"] }),
      T("header", "ヘッダー", "header", "リクエストやレスポンスに付ける、本文以外の情報。", "「名前: 値」の組で書く。Content-Type（本文の形式。application/json など）、Authorization（認証の情報）、Cookie など。", { see: ["http", "auth"] }),
      T("json", "JSON", "JavaScript Object Notation", "データを文字で表す書き方。", '{ "name": "山田", "age": 20 } のように書く。キー（名前）は必ず " で囲む。画面とサーバーは、データを JSON にして送り合うことが多い。設定ファイル（package.json・tsconfig.json）も JSON。', {
        auto: [["設定ファイルも JSON", "^package\\.json$"]],
        see: ["object"],
      }),
      T("rest-api", "API・REST API", "Application Programming Interface", "プログラムどうしが頼みごとをするための窓口。", "Web の API は、URL とメソッドの組で「何をするか」を決める。REST は、URL を「もの」（/users・/orders）、メソッドを「すること」にする設計の決まり。", { see: ["http-method", "route"] }),
      T("sse", "SSE（サーバーからのプッシュ）", "Server-Sent Events", "サーバーからブラウザへ、つないだまま送り続ける仕組み。", "ふつうの HTTP は 1 回答えたら終わりだが、SSE は接続を切らずに、新しいことが起きるたびにサーバーから送る。ブラウザの側は EventSource で受け取る。", {
        like: "電話をつなぎっぱなしにして、ニュースが入るたびに読み上げてもらう。",
        see: ["websocket", "request-response"],
      }),
      T("websocket", "WebSocket", "", "つないだまま、両方向に送り合える接続。", "SSE はサーバーからだけ送るが、WebSocket はどちらからも送れる。チャットや、音声・映像を送り続けるときに使う。", { see: ["sse"] }),
      T("auth", "認証・認可", "authentication / authorization", "認証は相手が誰かを確かめること、認可はその人に何を許すかを決めること。", "ログイン（ID とパスワード・外部のサービスでのログインなど）で認証し、そのあとのリクエストには Cookie やトークンを付けて「誰か」を伝える。Basic 認証は、ID とパスワードを毎回ヘッダーに付けるいちばん簡単な方法。", {
        see: ["header", "middleware"],
        keys: ["認証", "認可", "Basic 認証"],
      }),
      T("cors", "CORS", "Cross-Origin Resource Sharing", "別のサイト（オリジン）の画面から API を呼んでよいかを、サーバーが決める仕組み。", "ブラウザは、画面と違う場所（ドメイン・ポート）の API を勝手には呼ばせない。サーバーが「この場所からなら良い」とヘッダーで答えると呼べる。", { see: ["header"] }),
    ],
  },
  {
    id: "js",
    title: "2. JavaScript・TypeScript の基本",
    lead: "コードを 1 行ずつ読むための土台。記号の意味は「文法の早見表」も見る",
    items: [
      T("value-type", "値と型", "value / type", "値はデータそのもの、型は値の種類。", '1 や 3.5 は数（number）、"山田" は文字列（string）、true / false は真偽（boolean）。TypeScript は、変数などに型を書いておき、合わない値を入れると、動かす前にエラーで教えてくれる。', { see: ["variable", "type-annotation", "typescript"] }),
      T("typescript", "TypeScript", "TS", "JavaScript に「型」を足した言語。", "書くのは TypeScript（.ts・.tsx）、動かすときは型を消した JavaScript になる。型のおかげで、書き間違いや、渡す値の取り違えに早く気づける。", {
        auto: [["TypeScript の設定", "^tsconfig\\.json$"], ["TypeScript の設定", "(^|/)tsconfig\\.json$"]],
        see: ["value-type", "type-annotation"],
      }),
      T("variable", "変数・定数", "const / let", "値に名前を付けて、あとで使えるようにしたもの。", "const は入れ直さない名前（定数）、let は入れ直せる名前（変数）。最近のコードでは、ほとんど const を使う。", { like: "名前を書いたラベルを貼った箱。", see: ["value-type"] }),
      T("function", "関数", "function", "処理をまとめて名前を付けたもの。", "受け取る値（引数）を使って処理をし、結果（戻り値）を返す。function 名前(引数) { … } や、(引数) => … （アロー関数）で書く。呼ぶときは 名前(値) と書く。", {
        like: "材料（引数）を入れると、料理（戻り値）が出てくる機械。",
        see: ["argument-return", "method"],
      }),
      T("argument-return", "引数と戻り値", "argument / return value", "関数に渡す値（引数）と、関数が返す値（戻り値）。", "add(1, 2) の 1 と 2 が引数で、add が return した 3 が戻り値。", { see: ["function"], keys: ["引数", "戻り値"] }),
      T("object", "オブジェクト", "object", "名前と値の組を、いくつかまとめたもの。", '{ id: 1, name: "山田" } のように書く。中の 1 つ 1 つ（id・name）をプロパティと呼び、user.name のように . で取り出す。', { see: ["property", "json", "class"] }),
      T("property", "プロパティ", "property", "オブジェクトが持っている、名前の付いた値。", "user.name の name。プロパティに関数が入っているときは、メソッドと呼ぶ。", { see: ["object", "method"] }),
      T("array", "配列", "array", "値を順番に並べたもの。", "[1, 2, 3] のように書く。0 番目から数え、list[0] で最初の値を取り出す。map・filter などで、まとめて加工できる。", { see: ["object", "callback"] }),
      T("class", "クラスとインスタンス", "class / instance", "クラスはオブジェクトの設計図、インスタンスは設計図から作った実物。", "class Service { … } で設計図を書き、new Service(…) で実物（インスタンス）を作る。", {
        like: "たい焼きの型（クラス）と、焼いたたい焼き（インスタンス）。",
        see: ["constructor", "method", "this"],
        keys: ["クラス", "インスタンス"],
      }),
      T("method", "メソッド", "method", "クラスやオブジェクトに付いた関数。", "service.execute(…) の execute。インスタンスが持つデータ（this.〜）を使って処理をする。", { see: ["class", "function"] }),
      T("constructor", "コンストラクター", "constructor", "new したときに最初に動く、クラスの準備の関数。", "そのクラスが使う部品（repository など）を、コンストラクターの引数で受け取る書き方が多い（DI）。", { see: ["class", "di"] }),
      T("this", "this", "", "クラスの中で「自分自身（そのインスタンス）」を指す言葉。", "this.items は「自分が持っている items」。", { see: ["class"] }),
      T("module", "モジュール・import / export", "module", "ファイルを部品として分け、ほかのファイルから使えるようにする仕組み。", 'export を付けた名前だけが、ほかのファイルから import できる。import { A } from "./a.js" は「a のファイルから A を借りてくる」。', { see: ["package"] }),
      T("async", "非同期・async / await・Promise", "asynchronous", "時間のかかる処理（DB・通信）を、終わるのを待ちながら進める書き方。", "Promise は「あとで結果が届く」入れ物。async を付けた関数の中では、await で結果が届くまで待てる。待っている間も、プログラムはほかの処理を進められる。", {
        like: "レストランで呼び出しベル（Promise）を受け取り、鳴ったら（await）料理を取りに行く。",
        see: ["function"],
        keys: ["非同期", "Promise", "await"],
      }),
      T("exception", "例外・エラー", "throw / try / catch", "処理を続けられないときに投げる知らせ。", 'throw new Error("…") で投げると、そこで処理が止まり、外側の try { … } catch (e) { … } で受け取れる。受け取る所が無ければ、サーバーならエラーの応答（500 など）になる。', { see: ["status-code"], keys: ["例外", "throw"] }),
      T("callback", "コールバック", "callback", "ほかの関数に渡して、あとで呼んでもらう関数。", "list.map((x) => x * 2) の (x) => x * 2 がコールバック。「〜が起きたら、これを呼んで」と渡すことも多い（onClick など）。", { see: ["function"] }),
      T("type-annotation", "型注釈・型推論", "type annotation / inference", "型注釈は、名前の後ろに : 型 で型を書くこと。型推論は、書かなくても TypeScript が型を決めること。", "const n: number = 1 の : number が型注釈。const n = 1 と書いても、TypeScript は n を number と推論する。", { see: ["typescript", "interface"], keys: ["型注釈", "型推論"] }),
      T("interface", "interface・type", "", "オブジェクトの形（持つべきプロパティとメソッド）を決めた型。", "repository などが持つべきメソッドを interface で決め、使う側はその interface だけを知る、という書き方が多い。中身を書いたクラスは「その interface を実装している（implements）」と言う。", { see: ["dip", "class"] }),
      T("generics", "ジェネリクス", "generics", "型を後から決められるようにする書き方。< > の中に型を書く。", "Promise<string> は「あとで string が届く Promise」、Array<User> は「User の配列」。", { see: ["type-annotation"] }),
      T("null-undefined", "null と undefined", "", "どちらも「値が無い」こと。", "undefined は「まだ入っていない」、null は「無いことをわざと入れた」。?. や ?? は、この 2 つをまとめて扱う。", { see: ["value-type"], keys: ["null", "undefined"] }),
    ],
  },
  {
    id: "react",
    title: "3. React と画面",
    lead: "画面（フロントエンド）のコードを読むための基本",
    items: [
      T("spa", "SPA", "Single Page Application", "1 枚のページの中で、JavaScript が画面を描き替えるアプリ。", "最初に HTML を 1 つ読み、そのあとは URL が変わってもページを読み直さず、JavaScript が画面を描き替える。", {
        auto: [["土台の HTML", "(^|/)index\\.html$", "root"]],
        see: ["react", "routing"],
      }),
      T("react", "React", "", "画面を部品（コンポーネント）の組み合わせで作るライブラリ。", "画面の形を JSX で書き、データ（状態）が変わると React が自動で描き直す。Preact は、React と同じ書き方の小さなライブラリ。", { see: ["component", "jsx", "state"] }),
      T("component", "コンポーネント", "component", "画面の部品。HTML のような形（JSX）を返す関数。", '大文字で始まる名前の関数で、<Card title="…" /> のようにタグとして使う。小さな部品を組み合わせて画面を作る。', {
        auto: [["画面の部品", "(^|/)components?/.*\\.[jt]sx$", "export"]],
        see: ["props", "jsx"],
      }),
      T("jsx", "JSX", "", "JavaScript の中に、HTML のような形で画面を書く書き方。", '<div className="card">{title}</div> のように書く。{ } の中には JavaScript の値を書ける。React では HTML の class を className と書く。', { see: ["component"] }),
      T("props", "Props", "properties", "親の部品から子の部品へ渡す値。", '<Card title="要約" /> の title が Props。子の部品は、受け取った Props で描く。子から親の値は変えられない（一方向）。', { see: ["component", "state"] }),
      T("state", "状態（state）", "state", "画面の部品が覚えておく、変わる値。", "useState で作る。状態が変わると、その部品が描き直される。サーバーから届いた値も、状態にして画面に出す。", { see: ["hook"] }),
      T("hook", "フック", "hook", "use で始まる、React の機能を使うための関数。", "useState（状態）・useEffect（描いたあとの処理）・useRef など。自分で作るフック（useUsers など）は、状態と処理をまとめたもの。", {
        auto: [["自分で作ったフック", "(^|/)(hooks/.*|use-[\\w-]+|use[A-Z]\\w*)\\.[jt]sx?$", "export"]],
        see: ["state", "component"],
      }),
      T("routing", "ルーティング（画面の URL）", "routing / router", "URL ごとに、どの画面を出すかを決める仕組み。", "TanStack Router や Next.js では、routes/・app/ などのフォルダの中のファイルの場所が、そのまま URL になる（users/$id.tsx が /users/:id）。", { see: ["spa"] }),
      T("rpc", "型付きの API クライアント（RPC）", "RPC", "画面からサーバーの API を、型付きの関数のように呼ぶ仕組み。", "Hono の RPC なら、サーバーのルートの型を画面が借りて、client.api.users.$get() のように呼ぶ。URL や送る値を間違えると、型のエラーで気づける。", { see: ["rest-api", "typescript"] }),
    ],
  },
  {
    id: "server",
    title: "4. サーバーの設計",
    lead: "サーバーのコードが、どういう考え方で分けられているか。そのプロジェクトでの決まりは「全体の地図」の「設計の考え方」",
    items: [
      T("route", "ルート・ハンドラー", "route / handler", "URL とメソッドの組と、それを受けたときの処理。", '.post("/users", …) のように、URL ごとに処理を書く。よく分けたコードでは、ルートは入力を確かめて service を呼ぶだけにする。', { see: ["layered", "validation"], keys: ["ルート", "ハンドラー"] }),
      T("middleware", "ミドルウェア", "middleware", "すべての（または多くの）リクエストに共通でかける処理。", "ログ・認証・エラー処理など。ルートの処理の前後に動く。", { see: ["route"] }),
      T("validation", "バリデーション・スキーマ", "validation / schema", "届いた入力が正しい形かを確かめること。スキーマはその「形の決まり」。", "Zod などでスキーマを書き、ルートで確かめる。合わなければ 400 で返し、その先の処理は呼ばれない。", { see: ["status-code"] }),
      T("layered", "レイヤードアーキテクチャ", "layered architecture", "コードを役割ごとの層に分け、上の層から下の層へだけ使う作り方。", "routes（入口）→ services（仕事の手順）→ domain（業務の決まり）、DB や外部サービスとのやり取りは infrastructures。どこに何を書くかが決まっているので、読む場所・直す場所が分かりやすい。", {
        like: "レストランのホール係（routes）・料理長（services）・店の決まり（domain）・仕入れの業者（infrastructures）。",
        see: ["usecase", "repository-p", "dip"],
      }),
      T("usecase", "ユースケース・service", "use case", "「ユーザーを登録する」のような、システムでする 1 つの仕事。", "services/ に、1 つの仕事を 1 つのクラスや関数で書くことが多い。", { see: ["layered"], keys: ["ユースケース"] }),
      T("repository-p", "repository・provider", "", "repository は DB とのやり取り、provider は外部サービス（LLM・メールなど）とのやり取りを受け持つ部品。", "service はこれらを interface を通して使い、実物（DB の書き方など）は別の場所に置く。", { see: ["interface", "dip"] }),
      T("dip", "依存性逆転", "DIP", "上の層が、下の層の具体的な書き方ではなく、interface（決まり）だけを知るようにすること。", "service は「save というメソッドがある何か」だけを知り、DB の書き方は知らない。DB や外部サービスを替えても service を直さずに済み、テストでは偽物を渡せる。", {
        like: "コンセントの形（interface）さえ合えば、どのメーカーの家電（実装）でも差し込める。",
        see: ["interface", "di"],
      }),
      T("di", "DI（依存性の注入）", "Dependency Injection", "クラスが使う部品を、自分で作らずに外から受け取ること。", "コンストラクターなどで受け取り、組み立てる所（container.ts など）でまとめて new して渡す。テストでは本物の代わりに偽物（モック）を渡せる。", {
        auto: [["部品を組み立てる所", "(^|/)(container|di|composition-root)\\.[jt]s$"]],
        see: ["constructor", "mock"],
      }),
      T("env", "環境変数", "environment variable", "起動するときに外から渡す設定。", "DB の接続先やパスワードなど、環境（手元・本番）ごとに変わる値を、コードに書かずに渡す。", {
        auto: [["見本の値（秘密は入れない）", "(^|/)\\.env\\.(example|sample)$"]],
        see: ["docker"],
      }),
      T("log", "ログ", "log", "プログラムが動いた記録。", "いつ・何が起きたかを、あとで調べられるように出す。info（ふつう）・warn（注意）・error（失敗）などの重さがある。", {}),
      T("thread", "スレッド・worker", "thread", "プログラムの中で並んで動く、処理の流れ。", "Node.js はふつう 1 本の流れで動くが、重い処理は worker（別のスレッドやプロセス）で動かして、ほかを止めないようにする。", { see: ["async"], keys: ["スレッド"] }),
    ],
  },
  {
    id: "db",
    title: "5. データベース（DB）",
    lead: "データをどう保存しているか",
    items: [
      T("database", "データベース", "DB", "データを整理して保存し、取り出せるようにしたもの。", "表（テーブル）の形でデータを持つものが多い（PostgreSQL・MySQL・SQLite など）。", { see: ["table", "sql"] }),
      T("table", "テーブル・行・列", "table / row / column", "テーブルは表、行は 1 件のデータ、列はデータの項目。", "users テーブルなら、1 行が 1 人のユーザー、列は id・name・email など。", {
        like: "Excel のシート（テーブル）・1 行（行）・見出しの列（列）。",
        auto: [["テーブルの定義", "(^|/)(schema\\.prisma|schema\\.[jt]s|db/schema/.*\\.[jt]s)$", "Table"]],
        see: ["primary-key"],
        keys: ["テーブル"],
      }),
      T("sql", "SQL", "", "DB に頼みごとをする言葉。", "SELECT（読む）・INSERT（足す）・UPDATE（書き換える）・DELETE（消す）が基本。SQL を直接書かず、ORM で TypeScript から書くことも多い。", { see: ["orm"] }),
      T("orm", "ORM・Drizzle・Prisma", "Object-Relational Mapping", "DB のテーブルと SQL を、プログラムの言葉（TypeScript）で扱う道具。", "db.insert(テーブル).values(値) のように書くと、ORM が SQL にして DB に送る。テーブルの定義から型も作られる。", { see: ["sql", "repository-p"] }),
      T("primary-key", "主キー・外部キー・一意制約", "primary key / foreign key / unique", "主キーは行を見分ける列、外部キーはほかのテーブルの行を指す列、一意制約は同じ値を 2 回入れられない決まり。", "id が主キー、user_id のようにほかのテーブルの id を入れる列が外部キー。一意制約に反して入れようとすると、DB がエラーを返す（重複として 409 にすることが多い）。", {
        see: ["table"],
        keys: ["主キー", "外部キー", "一意制約"],
      }),
      T("transaction", "トランザクション", "transaction", "いくつもの DB の操作を、1 つのまとまりにすること。", "途中で失敗したら、全部をなかったことにする（ロールバック）。「片方だけ保存された」という中途半端な状態を防ぐ。", { see: ["sql"] }),
      T("migration", "マイグレーション", "migration", "DB の形（テーブルや列）を変える手順を、順番に記録したもの。", "スキーマを変えると、ORM が SQL のファイルを作る。それを順に流すと、どの環境の DB も同じ形になる。", {
        auto: [["マイグレーションの SQL", "(^|/)(migrations?|drizzle)/.*\\.sql$"]],
        see: ["table"],
      }),
    ],
  },
  {
    id: "tools",
    title: "6. 道具と開発の流れ",
    lead: "コードを動かす・直す・届けるための道具",
    items: [
      T("terminal", "ターミナル・コマンド", "terminal / CLI", "文字でコンピューターに命令する画面。", "pnpm dev のように、コマンド（プログラムの名前）と引数を打って動かす。", { see: ["node", "package"] }),
      T("node", "Node.js", "", "ブラウザの外（サーバー）で JavaScript を動かす環境。", "サーバーや道具（ビルド・テスト）は Node.js の上で動く。使うバージョンを、ファイルで決めておくことが多い。", {
        auto: [["バージョンの指定", "^(\\.nvmrc|\\.node-version|mise\\.toml|\\.tool-versions)$"]],
        see: ["package"],
      }),
      T("package", "パッケージ・パッケージマネージャー", "package / npm / pnpm", "パッケージは、ほかの人が作って配っている部品（ライブラリ）。npm・pnpm はそれを入れる道具。", "使うパッケージは package.json の dependencies に書き、pnpm install などで入れる。scripts には、pnpm dev や pnpm test で動かすコマンドを書く。いくつかのパッケージを 1 つのリポジトリにまとめたものをモノレポと呼ぶ。", {
        auto: [["パッケージと scripts", "^package\\.json$", "scripts"]],
        see: ["module"],
        keys: ["パッケージ", "pnpm", "npm", "package.json", "ライブラリ"],
      }),
      T("git", "git・コミット・ブランチ", "git", "ファイルの変更の履歴を残し、みんなで直すための道具。", "コミットは変更の記録 1 つ、ブランチは作業の枝分かれ。pull で人の変更を取り込み、PR（MR）で自分の変更を見てもらってから、元のブランチに入れる。", {
        see: ["ci"],
        keys: ["git", "コミット", "ブランチ", "プルリクエスト", "マージリクエスト"],
      }),
      T("docker", "Docker・コンテナ・compose", "Docker / container", "アプリと、それを動かす環境を、箱（コンテナ）にまとめて動かす仕組み。", "Dockerfile は箱の作り方、compose.yaml は箱をいくつかまとめて動かす設定（アプリ・DB など）。誰の PC でも同じ環境で動く。", {
        like: "必要な道具を全部入れた引っ越しの段ボール。",
        auto: [["箱の作り方", "(^|/)Dockerfile$"], ["まとめて動かす設定", "(^|/)(compose|docker-compose)\\.ya?ml$", "services:"]],
        see: ["env"],
        keys: ["Docker", "コンテナ"],
      }),
      T("build", "ビルド", "build", "書いたコードを、動かせる形に変えること。", "TypeScript を JavaScript に変えたり、画面のファイルを 1 つにまとめたりする（Vite・webpack など）。", { see: ["typescript"] }),
      T("lint", "lint・フォーマット", "lint / format", "lint は書き方の間違いや決まり違反を見つけること。フォーマットは見た目（空白・改行）をそろえること。", "ESLint・Biome・Prettier などを使う。import してよい向き（層の決まり）を、lint で機械的に止めることもある。", {
        auto: [["lint の設定", "^(biome\\.jsonc?|eslint\\.config\\.[cm]?[jt]s|\\.eslintrc(\\.\\w+)?)$"]],
        see: ["layered"],
      }),
      T("test", "テスト（単体・結合）", "test", "コードが期待どおりに動くかを、コードで確かめること。", "単体テストは 1 つの部品だけを、結合テストはいくつかをつないで確かめる。expect(実際).toBe(期待) のような形で書く。テストは、そのコードの使い方の実例としても読める。", {
        auto: [["テストの例", "\\.(test|spec)\\.[cm]?[jt]sx?$", "test("], ["テストの例", "\\.(test|spec)\\.[cm]?[jt]sx?$", "it("]],
        see: ["mock"],
      }),
      T("mock", "モック（偽物）", "mock", "テストのために、本物の代わりに使う偽物の部品。", "本物の DB や外部サービスを使わずに、決まった値を返す偽物を渡して、手順だけを確かめる。DI のおかげで差し替えられる。", { see: ["test", "di"] }),
      T("ci", "CI", "Continuous Integration", "コードを送るたびに、テストや lint を自動で動かす仕組み。", "GitHub Actions・GitLab CI などで、PR（MR）ごとに自動で確かめる。", {
        auto: [["CI の設定", "^(\\.github/workflows/.*\\.ya?ml|\\.gitlab-ci\\.yml)$"]],
        see: ["test", "git"],
      }),
    ],
  },
  {
    id: "cloud",
    title: "7. クラウドと AI",
    lead: "本番でどこで動くか、AI を使うときに出てくる言葉",
    items: [
      T("cloud", "クラウド", "cloud / AWS / GCP / Azure", "サーバーや DB を、自分で買わずにネットの向こうで借りる仕組み。", "必要なときに必要な分だけ借りられる。AWS（Amazon）・Google Cloud・Azure（Microsoft）などがある。", { see: ["iac"] }),
      T("iac", "インフラのコード", "Infrastructure as Code", "サーバー・ネットワーク・DB などの構成を、コードで書くこと。", "画面でクリックして作る代わりに、コード（AWS CDK・Terraform など）で書いておくと、同じ構成を何度でも作り直せ、変更の履歴も残る。", { see: ["cloud"] }),
      T("llm", "LLM・生成 AI", "Large Language Model", "文章を読んで、文章を作る AI。", "頼む文（プロンプト）を渡し、決めた形（JSON など）で答えてもらう。", { see: ["prompt", "token"] }),
      T("prompt", "プロンプト", "prompt", "LLM に渡す、頼みごとの文。", "毎回同じ指示（system）と、毎回変わる中身（会話）に分けて渡すことが多い。", { see: ["llm"] }),
      T("token", "トークン", "token", "LLM が文章を数える単位。おおよそ、日本語の 1〜2 文字が 1 トークン。", "渡す量と返す量のトークンの数で、料金と時間が決まる。", { see: ["llm"] }),
    ],
  },
];
