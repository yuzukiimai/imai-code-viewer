// TS 以外のファイルの文法・設定の解説（シェル・Python・Dockerfile・SQL・YAML・Markdown・HTML と、よく使う設定ファイルのキー）。
// 欄は dictionary.ts と同じ（title・desc・why・equiv・example・note）。早見表で言語ごとに並べる。

export type OtherEntry = { title: string; desc: string; why?: string; equiv?: string; example?: string; note?: string };
export type OtherGroup = { lang: string; label: string; entries: Record<string, OtherEntry> };

export const OTHER_GROUPS: OtherGroup[] = [
  {
    "lang": "sh",
    "label": "シェル",
    "entries": {
      "shShebang": {
        "title": "#! シバン",
        "desc": "ファイルの 1 行目の #! の後ろに、このスクリプトを動かすプログラムを書く。#!/bin/sh なら sh で、#!/usr/bin/env bash なら bash で動く。",
        "why": "./script.sh のように直接動かしたとき、どのプログラムで動かすかを決めるために書く。",
        "example": "#!/bin/sh\necho \"こんにちは\""
      },
      "shVar": {
        "title": "$変数 / ${変数}",
        "desc": "$名前 または ${名前} と書くと、その変数の値に置き換わる。環境変数（プログラムの外から渡す設定の値）も同じ書き方で読める。{ } は、名前の終わりをはっきりさせたいときに使う。",
        "example": "NAME=\"太郎\"          # 変数に入れる（= の前後に空白を入れない）\necho \"$NAME\"           # 太郎\necho \"${NAME}さん\"     # 太郎さん（{ } で名前の終わりを示す）\necho \"$HOME\"           # 環境変数（ホームフォルダ）",
        "note": "変数は \"$NAME\" のように \" \" で囲む。囲まないと、値に空白があったときに別々の引数に分かれてしまう。代入の = の前後に空白を入れるとエラーになる。"
      },
      "shVarDefault": {
        "title": "${変数:-初期値} など",
        "desc": "${ } の中に記号を付けると、変数が空のときの動きを決められる。:- は「空なら初期値を使う」、:= は「空なら初期値を入れて使う」、:? は「空ならエラーで止める」、:+ は「空でなければ別の値を使う」。",
        "why": "設定を環境変数で変えられるようにしつつ、ふつうの値を決めておくときに使う。",
        "example": "PORT=\"${PORT:-4317}\"            # PORT が空なら 4317\n: \"${TOKEN:?TOKEN を設定してください}\" # 空ならメッセージを出して止める\necho \"${DEBUG:+--debug}\"         # DEBUG が空でなければ --debug",
        "note": "例の 2 行目の頭の : は「何もしないコマンド」。${TOKEN:?…} の確かめだけをしたいときに使う。"
      },
      "shSpecial": {
        "title": "$1・$@・$? など（特別な変数）",
        "desc": "シェルがはじめから用意している変数。$1・$2… はスクリプトや関数に渡された引数、$@ は引数すべて、$# は引数の数、$? は直前のコマンドの終了コード（コマンドが終わるときに返す数。0 なら成功）、$$ は今動いているこのシェル（プロセス）の番号、$0 はスクリプトの名前。",
        "example": "# ./greet.sh 太郎 花子 と動かしたとき\necho \"$1\"     # 太郎\necho \"$#\"     # 2\nfor name in \"$@\"; do echo \"$name\"; done\n\nls /nothing\necho \"$?\"     # 0 以外（失敗した）",
        "note": "引数をほかのコマンドに渡すときは \"$@\" のように \" \" で囲む。"
      },
      "shSubst": {
        "title": "$(コマンド) コマンド置換",
        "desc": "$( ) の中のコマンドを動かし、その出力（画面に出る文字）に置き換える。古い書き方では `コマンド`（バッククォート）とも書く。",
        "why": "コマンドの結果を変数に入れたり、ほかのコマンドの引数にしたりするときに使う。",
        "example": "TODAY=\"$(date +%F)\"           # 今日の日付が入る\nBRANCH=\"$(git rev-parse --abbrev-ref HEAD)\"\necho \"今日は $(date +%A)\""
      },
      "shPipe": {
        "title": "| パイプ",
        "desc": "左のコマンドの出力を、右のコマンドの入力に渡す。いくつでもつなげられる。",
        "why": "小さなコマンドを組み合わせて、1 つの処理にするときに使う。",
        "example": "git ls-files | grep \"\\.ts$\" | wc -l\n# ① 管理しているファイルの一覧を出す\n# ② その中から .ts で終わる行だけ残す\n# ③ 行の数を数える",
        "note": "| が 2 つの || は「失敗したら」という別の意味。"
      },
      "shAndOr": {
        "title": "&& / ||（成功したら・失敗したら）",
        "desc": "A && B は「A が成功したら B を動かす」、A || B は「A が失敗したら B を動かす」。成功・失敗はコマンドの終了コード（0 が成功）で決まる。",
        "equiv": "A && B\n# ↑ は ↓ とほぼ同じ\nif A; then B; fi",
        "example": "mkdir -p out && cd out          # 作れたら移動する\ngrep -q foo file || echo \"無い\" # 見つからなければ表示\ncommand -v docker >/dev/null || { echo \"docker が要ります\"; exit 1; }",
        "note": "TypeScript の && や || と違い、true か false ではなく、コマンドが成功したか（終了コードが 0 か）で決まる。例の { …; } は、いくつかのコマンドを 1 つにまとめる書き方。"
      },
      "shRedirect": {
        "title": "> >> < 2>&1（リダイレクト）",
        "desc": "コマンドの入力や出力の行き先を変える。> は出力をファイルに書く（上書き）、>> は追記、< はファイルを入力にする、2> はエラーの出力（標準エラー）の行き先、2>&1 はエラーの出力も、ふつうの出力と同じ行き先にする。/dev/null は書いたものを捨てる特別なファイル。",
        "example": "echo \"a\" > out.txt          # out.txt を a だけにする\necho \"b\" >> out.txt         # 後ろに b を足す\ncommand > log.txt 2>&1      # 出力もエラーも log.txt に\ncommand >/dev/null 2>&1     # 何も表示しない（捨てる）",
        "note": "2>&1 は > の後ろに書く（順番に意味がある）。"
      },
      "shHeredoc": {
        "title": "<<EOF ヒアドキュメント",
        "desc": "<<目印 から、次に目印だけの行が来るまでの複数行を、コマンドの入力として渡す。",
        "example": "cat > config.txt <<EOF\nname=$NAME\nport=4317\nEOF\n# config.txt に 2 行を書く。$NAME は値に置き換わる",
        "note": "<<'EOF' と ' ' で囲むと、$ が置き換わらずにそのまま書かれる。"
      },
      "shTest": {
        "title": "[ ] / [[ ]] / test（条件を調べる）",
        "desc": "[ 条件 ] は、条件を調べて成功（真）か失敗（偽）を返すコマンド。if と組み合わせて使う。-f はファイルがあるか、-d はフォルダがあるか、-z は文字が空か、-n は空でないか、= は文字が同じか、-eq は数が同じか、-gt は数が大きいか。",
        "example": "if [ -f .env ]; then echo \".env がある\"; fi\nif [ -z \"$TOKEN\" ]; then echo \"TOKEN が空\"; fi\nif [ \"$MODE\" = \"dev\" ]; then echo \"開発\"; fi\nif [ \"$COUNT\" -gt 3 ]; then echo \"3 より多い\"; fi  # -gt は「より大きい」",
        "note": "[ と ] の内側には必ず空白を入れる（[\"$a\"] はエラー）。[ ] の中の変数は \" \" で囲む。[[ ]] は bash の書き方で、sh では使えない。[ ] の中で > と書くと、比べるのではなく出力をファイルに書く意味（リダイレクト）になるので、数を比べるときは -gt などを使う。[ ] の中の = は「同じか」を調べる。変数に入れる NAME=値 の = とは別もの。"
      },
      "shIf": {
        "title": "if / then / elif / else / fi",
        "desc": "if コマンド; then … fi で、コマンドが成功したら then の後ろを動かす。elif で次の条件、else でどれにも当てはまらないとき。fi（if の逆さま）で終わる。",
        "example": "if [ -f package.json ]; then\n  echo \"Node のプロジェクト\"\nelif [ -f pyproject.toml ]; then\n  echo \"Python のプロジェクト\"\nelse\n  echo \"わからない\"\nfi",
        "note": "if の後ろに書くのは「コマンド」。[ ] もコマンドの 1 つ。grep -q などの結果でも分けられる。"
      },
      "shFor": {
        "title": "for / while / do / done（繰り返し）",
        "desc": "for 変数 in 一覧; do … done で、一覧の要素を 1 つずつ変数に入れて繰り返す。while 条件; do … done は、条件が成功するあいだ繰り返す。",
        "example": "for f in *.sh; do\n  echo \"$f\"\ndone\n\nwhile read -r line; do   # ファイルを 1 行ずつ読む\n  echo \"$line\"\ndone < list.txt"
      },
      "shCase": {
        "title": "case / esac（場合分け）",
        "desc": "case 値 in パターン) … ;; esac で、値がどのパターンに当てはまるかで処理を分ける。それぞれの処理の終わりに ;; を書く。* はどれにも当てはまらないとき。esac（case の逆さま）で終わる。",
        "example": "case \"$1\" in\n  start) echo \"開始\" ;;\n  stop)  echo \"停止\" ;;\n  *)     echo \"使い方: $0 start|stop\" ;;\nesac"
      },
      "shExport": {
        "title": "export",
        "desc": "変数を環境変数にして、このスクリプトから動かすほかのプログラムにも見えるようにする。",
        "example": "export NODE_ENV=production\nnode app.js   # app.js の中で process.env.NODE_ENV が production になる",
        "note": "export しない変数は、そのスクリプトの中だけで使える。"
      },
      "shSet": {
        "title": "set -e / -u / -o pipefail",
        "desc": "シェルの動き方を変える。-e はコマンドが失敗したらすぐ止める、-u は値を入れていない変数を使ったらエラーにする、-o pipefail はパイプの途中のコマンドの失敗も失敗とみなす、-x は動かすコマンドを表示する。",
        "why": "失敗に気づかずに次の処理へ進んでしまうのを防ぐため、スクリプトの最初によく書く。",
        "example": "#!/bin/sh\nset -eu\n# これより下で、コマンドが失敗したり、値を入れていない変数を使ったりすると止まる"
      },
      "shLocal": {
        "title": "local",
        "desc": "関数の中で local 変数 と書くと、その変数は関数の中だけで使える（外の同じ名前の変数を上書きしない）。",
        "example": "greet() {\n  local name=\"$1\"\n  echo \"こんにちは $name\"\n}"
      },
      "shFunc": {
        "title": "名前() { } 関数",
        "desc": "名前() { 処理 } で、シェルの関数を作る。呼ぶときは、コマンドと同じように「名前 引数」と書く。関数の中では、$1 などで引数を受け取る。",
        "example": "log() {\n  echo \"[$(date +%T)] $*\"  # $* は引数すべて\n}\nlog \"始めます\"   # [12:00:00] 始めます"
      },
      "shSource": {
        "title": "source / .（読み込む）",
        "desc": "ほかのシェルのファイルを、今のシェルの中で読み込んで動かす。そのファイルで作った変数や関数が、こちらでも使えるようになる。",
        "example": ". ./lib.sh          # lib.sh の関数が使えるようになる\nsource ./env.sh     # bash ではこうも書ける",
        "note": "sh では source ではなく . を使う。"
      },
      "shExit": {
        "title": "exit / return",
        "desc": "exit 数 でスクリプトを終わらせる。数は終了コードで、0 は成功、それ以外は失敗。関数の中から抜けるときは return を使う。",
        "example": "if [ ! -f .env ]; then          # ! は「〜でない」。.env が無ければ\n  echo \".env がありません\" >&2  # >&2 はエラーの出力に書く\n  exit 1\nfi"
      },
      "shEcho": {
        "title": "echo / printf（表示）",
        "desc": "echo は後ろの文字を表示して改行する。printf は形を指定して表示する（%s に文字、%d に数が入る。改行は \\n と書く）。",
        "example": "echo \"こんにちは\"\nprintf '%s は %d 歳\\n' \"太郎\" 20"
      },
      "shQuote": {
        "title": "\"...\" と '...'（引用符）",
        "desc": "\" \" で囲むと、中の $変数 や $(コマンド) は値に置き換わる。' ' で囲むと、中身はそのままの文字になる（何も置き換わらない）。",
        "example": "NAME=太郎\necho \"$NAME\"   # 太郎\necho '$NAME'   # $NAME（そのまま）",
        "note": "空白を含む値を 1 つの引数として渡すには、引用符で囲む。"
      },
      "shCont": {
        "title": "\\ 行の続き",
        "desc": "行の最後の \\ は「次の行に続く」という意味。長いコマンドを読みやすく複数行に分けるときに使う。",
        "example": "docker run \\\n  --rm \\\n  -p 8080:80 \\\n  nginx\n# ↑ は docker run --rm -p 8080:80 nginx と同じ",
        "note": "\\ の後ろに空白があると、続きの意味にならない。"
      },
      "shTrap": {
        "title": "trap",
        "desc": "trap '処理' シグナル で、スクリプトが終わるときや、Ctrl+C で止められたときに動かす処理を決める。シグナルは、プログラムに外から送られる合図。EXIT は終わるとき、INT は Ctrl+C、TERM は外から止められたとき。",
        "example": "tmp=\"$(mktemp)\"\ntrap 'rm -f \"$tmp\"' EXIT   # 終わるときに一時ファイルを消す"
      }
    }
  },
  {
    "lang": "py",
    "label": "Python",
    "entries": {
      "pyBlock": {
        "title": ": と字下げ（ブロック）",
        "desc": "Python では、行の最後の : の次の行から、字下げ（ふつうは空白 4 つ）された行が、そのブロック（if・for・def などの中身）になる。字下げが戻ったところでブロックが終わる。{ } は使わない。",
        "example": "if count > 3:\n    print(\"多い\")    # if の中\n    count = 0\nprint(\"終わり\")      # 字下げが戻ったので if の外",
        "note": "字下げがずれるとエラーになったり、別のブロックに入ったりする。空白とタブを混ぜない。: はほかの場所でも使う。{\"a\": 1} の : はキーと値の区切り、name: str の : は型ヒント、s[1:3] の : は範囲。行の最後の : だけがブロックの始まり。"
      },
      "pyDef": {
        "title": "def 関数の定義",
        "desc": "def 名前(引数): で関数を作る。中身は字下げして書き、return で結果を返す。",
        "example": "def add(a, b):\n    return a + b\n\nadd(1, 2)  # 3\n\ndef greet(name=\"ゲスト\"):  # 引数の初期値\n    print(f\"こんにちは {name}\")"
      },
      "pyHint": {
        "title": "型ヒント（: 型 / -> 型）",
        "desc": "引数の後ろの : 型 と、関数の ) の後ろの -> 型 は、型ヒント。「この引数はこの型、戻り値はこの型」という目印で、動きには影響しない。",
        "example": "def add(a: int, b: int) -> int:\n    return a + b\n\nname: str = \"太郎\"\nitems: list[str] = []",
        "note": "TypeScript の型注釈に近いが、Python は型が違っても実行時にエラーにならない（mypy などの道具でチェックする）。戻り値の -> は、TypeScript のアロー関数の => とは別もの。"
      },
      "pyClass": {
        "title": "class クラス",
        "desc": "class 名前: でクラス（オブジェクトの設計図）を作る。中に def でメソッド（クラスの中の関数）を書く。名前(引数) で実体（インスタンス）を作る（new は書かない）。",
        "example": "class Counter:\n    def __init__(self, step):   # 作るときに最初に動く。self は作られたインスタンス自身\n        self.count = 0\n        self.step = step\n\n    def increment(self):\n        self.count += self.step\n\nc = Counter(2)\nc.increment()  # c.count は 2"
      },
      "pySelf": {
        "title": "self",
        "desc": "メソッドの最初の引数 self は、そのメソッドを呼んだインスタンス自身。self.名前 でインスタンスのデータを読み書きする。TypeScript の this にあたる。",
        "example": "class User:\n    def __init__(self, name):\n        self.name = name     # インスタンスに name を持たせる\n\n    def hello(self):\n        return f\"{self.name} です\"\n\nUser(\"太郎\").hello()  # self は自動で渡される",
        "note": "呼ぶときは self を渡さない。定義するときだけ最初に書く。"
      },
      "pyInit": {
        "title": "__init__（初期化）",
        "desc": "__init__ は、インスタンスを作ったときに最初に動く特別なメソッド。TypeScript の constructor にあたる。前後に _ が 2 つずつ付いた名前は、Python が特別な意味で使う。",
        "example": "class Point:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n\np = Point(1, 2)  # __init__ が呼ばれる"
      },
      "pyImport": {
        "title": "import / from ... import",
        "desc": "ほかのファイル（モジュール）やライブラリを読み込む。import モジュール なら モジュール.名前 で使い、from モジュール import 名前 なら 名前 だけで使える。as で別名を付けられる。",
        "example": "import json\njson.loads(\"{}\")\n\nfrom pathlib import Path\nPath(\"a.txt\")\n\nimport numpy as np"
      },
      "pyFstring": {
        "title": "f\"...\" f 文字列",
        "desc": "文字列の前に f を付けると、中の { 式 } が、その式の値に置き換わる。TypeScript のテンプレート文字列 `${ }` にあたる。",
        "example": "name = \"太郎\"\nage = 20\nprint(f\"{name} は {age} 歳\")        # 太郎 は 20 歳\nprint(f\"{age * 12} か月\")            # 計算もできる\nprint(f\"{3.14159:.2f}\")              # 3.14（: の後ろで形を指定）"
      },
      "pyComp": {
        "title": "[... for ... in ...] 内包表記",
        "desc": "[式 for 変数 in 一覧] で、一覧の要素を 1 つずつ変数に入れて式を計算し、その結果の新しいリストを作る。if を付けると、条件に合うものだけにできる。",
        "equiv": "doubled = [n * 2 for n in nums]\n# ↑ は ↓ と同じ\ndoubled = []\nfor n in nums:\n    doubled.append(n * 2)",
        "example": "nums = [1, 2, 3, 4]\ndoubled = [n * 2 for n in nums]          # [2, 4, 6, 8]\nevens = [n for n in nums if n % 2 == 0]  # [2, 4]\nnames = {u.id: u.name for u in users}    # { } なら辞書（キーと値の組の集まり）を作る"
      },
      "pySlice": {
        "title": "a[開始:終了] スライス",
        "desc": "リストや文字列の一部を取り出す。a[開始:終了] は「開始番号から、終了番号の手前まで」。省くと最初・最後まで。マイナスの番号は後ろから数える。a[開始:終了:幅] と 3 つ目を書くと、何個おきに取るかを決められる。",
        "example": "s = \"abcdef\"\ns[1:3]   # \"bc\"（1 番目から 3 番目の手前まで）\ns[:2]    # \"ab\"（最初から）\ns[-2:]   # \"ef\"（後ろから 2 つ）\ns[::-1]  # \"fedcba\"（幅 -1 で、後ろから 1 つずつ。逆順になる）"
      },
      "pyWith": {
        "title": "with 文",
        "desc": "with 式 as 変数: の中の処理が終わったら、ファイルを閉じるなどの後片付けを自動でしてくれる。",
        "why": "閉じ忘れや、エラーで後片付けが飛ばされるのを防ぐ。ファイル・ネットワークの接続・ロックなどで使う。",
        "example": "with open(\"data.txt\", encoding=\"utf-8\") as f:\n    text = f.read()\n# ここでは、ファイルは自動で閉じられている"
      },
      "pyTry": {
        "title": "try / except / finally / raise",
        "desc": "try の中でエラー（例外）が起きると except に移る。except の後ろに、受け取るエラーの種類を書ける。finally は必ず最後に動く。raise はエラーを発生させる。",
        "example": "try:\n    value = int(text)\nexcept ValueError as e:\n    print(\"数ではありません:\", e)\nfinally:\n    print(\"終わり\")\n\nif not path.exists():\n    raise FileNotFoundError(path)"
      },
      "pyDecorator": {
        "title": "@デコレーター",
        "desc": "関数やクラスの上の @名前 は、その関数（クラス）を別の関数に渡して、機能を足す仕組み。",
        "equiv": "@my_decorator\ndef f(): ...\n# ↑ は ↓ と同じ\ndef f(): ...\nf = my_decorator(f)",
        "example": "from dataclasses import dataclass\n\n@dataclass           # __init__ などを自動で作る\nclass User:\n    first: str\n    last: str\n\n    @property        # u.full_name と ( ) を付けずに読めるようにする\n    def full_name(self):\n        return f\"{self.first} {self.last}\""
      },
      "pyLambda": {
        "title": "lambda 無名関数",
        "desc": "lambda 引数: 式 で、名前の無い小さな関数を作る。式の値がそのまま戻り値になる。TypeScript のアロー関数にあたる。",
        "example": "double = lambda x: x * 2\ndouble(3)  # 6\n\nusers.sort(key=lambda u: u.age)  # 年齢の順に並べる",
        "note": "lambda x: の : はブロックの始まりではない。: の後ろには式を 1 つだけ書く。"
      },
      "pyArgs": {
        "title": "*args / **kwargs",
        "desc": "引数の前の * は、名前を付けずに渡された残りの引数を、まとめてタプル（書き換えられないリスト）で受け取る。** は、名前=値 の形で渡された残りの引数を、まとめて辞書（キーと値の組の集まり）で受け取る。呼ぶ側で * や ** を付けると、逆にばらして渡す。",
        "example": "def log(*args, **kwargs):\n    print(args, kwargs)\n\nlog(1, 2, level=\"info\")  # (1, 2) {'level': 'info'}\n\nnums = [1, 2]\nadd(*nums)               # add(1, 2) と同じ"
      },
      "pyNone": {
        "title": "None / True / False",
        "desc": "None は「値が無い」ことを表す（TypeScript の null にあたる）。True と False は真偽値で、先頭が大文字。",
        "example": "result = None\nif result is None:     # None かどうかは is で比べる\n    print(\"まだ無い\")\n\nok = True"
      },
      "pyBool": {
        "title": "and / or / not",
        "desc": "and は「かつ」、or は「または」、not は「〜でない」。TypeScript の && ・ || ・ ! にあたる。",
        "example": "if age >= 18 and has_ticket:\n    print(\"入れます\")\nif not items:          # リストが空なら\n    print(\"空です\")"
      },
      "pyMain": {
        "title": "if __name__ == \"__main__\":",
        "desc": "このファイルを直接動かしたとき（python file.py）だけ、中の処理を動かす。__name__ は Python が用意する変数で、直接動かしたときは \"__main__\" になる。ほかのファイルから import されたときは動かない。",
        "why": "ファイルを「部品として読み込む」ことと「スクリプトとして動かす」ことの両方に使えるようにするため。",
        "example": "def main():\n    print(\"動きました\")\n\nif __name__ == \"__main__\":\n    main()"
      },
      "pyAsync": {
        "title": "async def / await",
        "desc": "async def で作った関数の中で、await を使って時間のかかる処理の結果を待てる。TypeScript の async / await にあたる。",
        "example": "import asyncio\n\nasync def main():\n    await asyncio.sleep(1)   # 1 秒待つ（その間ほかの処理は動ける）\n    print(\"1 秒たった\")\n\nasyncio.run(main())"
      },
      "pyFor": {
        "title": "for ... in ...",
        "desc": "for 変数 in 一覧: で、一覧の要素を 1 つずつ変数に入れて繰り返す。",
        "example": "for name in [\"a\", \"b\"]:\n    print(name)\n\nfor i, name in enumerate(names):  # 番号も一緒に\n    print(i, name)\n\nfor i in range(3):   # 0, 1, 2\n    print(i)"
      },
      "pyIf": {
        "title": "if / elif / else",
        "desc": "if 条件: で、条件が真のときだけブロックを動かす。elif は次の条件（else if）、else はどれにも当てはまらないとき。",
        "example": "if score >= 80:\n    print(\"A\")\nelif score >= 60:\n    print(\"B\")\nelse:\n    print(\"C\")",
        "note": "空のリスト・空の文字列・0・None は、条件の中では偽とみなされる。"
      },
      "pyReturn": {
        "title": "return",
        "desc": "関数の結果を返して、関数を終わらせる。return を書かない関数は None を返す。",
        "example": "def is_adult(age):\n    return age >= 18"
      }
    }
  },
  {
    "lang": "docker",
    "label": "Dockerfile",
    "entries": {
      "dFrom": {
        "title": "FROM（もとにするイメージ）",
        "desc": "そのイメージ（コンテナの元になる、OS とソフトを詰めたもの）を土台にして、上に積み重ねていく。Dockerfile は必ず FROM から始まる。",
        "example": "FROM node:24-slim          # Node.js 24 が入った軽い Linux を土台にする",
        "note": "FROM を何回も書くと、いくつかの段階に分けてイメージを作れる（マルチステージビルド。AS で段階に名前を付ける）。"
      },
      "dStage": {
        "title": "AS 名前（マルチステージ）",
        "desc": "FROM ... AS 名前 で、そこから次の FROM までの段階（ステージ）に名前を付ける。ほかのステージから COPY --from=名前 でファイルを持ってきたり、docker build --target 名前 でそこまでだけ作ったりできる。",
        "why": "ビルドに使った道具を本番のイメージに残さず、イメージを小さく安全にするため。",
        "example": "FROM node:24 AS build     # ビルド用（道具がそろった大きなイメージ）\nRUN pnpm build\n\nFROM node:24-slim AS runtime  # 本番用（小さなイメージ）\nCOPY --from=build /app/dist ./dist  # 作ったものだけを持ってくる"
      },
      "dRun": {
        "title": "RUN（コマンドを動かす）",
        "desc": "イメージを作るときに、後ろのシェルのコマンドを動かす。ソフトのインストールなどに使い、その結果がイメージに残る。",
        "example": "RUN apt-get update && apt-get install -y curl \\\n    && rm -rf /var/lib/apt/lists/*",
        "note": "RUN ごとにイメージの層（変更の差分を重ねたもの）が 1 つ増えるので、関係するコマンドは && でつないで 1 つの RUN にまとめることが多い。行の最後の \\ は次の行に続くという意味。"
      },
      "dCopy": {
        "title": "COPY（ファイルを入れる）",
        "desc": "手元（ビルドするフォルダ）のファイルを、イメージの中にコピーする。COPY 元 先 の形。--from=ステージ名 を付けると、ほかのステージからコピーする。",
        "example": "COPY package.json pnpm-lock.yaml ./   # 先に依存の一覧だけ入れる\nRUN pnpm install                      # （ここまでは変わらなければ再利用される）\nCOPY . .                              # そのあとでソースを入れる\nCOPY --from=build /app/dist ./dist",
        "note": ".dockerignore に書いたファイルはコピーされない。"
      },
      "dAdd": {
        "title": "ADD",
        "desc": "COPY と似ているが、URL からのダウンロードや、圧縮ファイルの展開もする。ふつうは COPY を使う。",
        "example": "ADD app.tar.gz /app/"
      },
      "dEnv": {
        "title": "ENV（環境変数）",
        "desc": "イメージの中の環境変数を決める。そのあとの RUN と、コンテナを動かしたときの両方で使える。",
        "example": "ENV NODE_ENV=production\nENV PORT=3000"
      },
      "dArg": {
        "title": "ARG（ビルドのときの引数）",
        "desc": "イメージを作るときに外から渡せる値。docker build --build-arg 名前=値 で渡す。ENV と違い、作り終えたイメージには残らない。",
        "example": "ARG NODE_VERSION=24\nFROM node:${NODE_VERSION}-slim\n# docker build --build-arg NODE_VERSION=22 . で変えられる",
        "note": "FROM の前に書いた ARG は FROM の中でだけ使える。ステージの中でも使うなら、FROM の後ろでもう一度 ARG 名前 と書く。"
      },
      "dWorkdir": {
        "title": "WORKDIR（作業フォルダ）",
        "desc": "そのあとの RUN・COPY・CMD などを動かすフォルダを決める。無ければ作られる。",
        "example": "WORKDIR /app\nCOPY . .        # /app にコピーされる\nRUN pnpm install  # /app で動く"
      },
      "dCmd": {
        "title": "CMD（起動するコマンド）",
        "desc": "コンテナを動かしたときに、ふつう動くコマンドを決める。docker run の後ろにコマンドを書くと、そちらに置き換わる。",
        "example": "CMD [\"node\", \"dist/index.js\"]",
        "note": "[\"…\", \"…\"] の形（exec 形式）で書くと、シェルを通さずに直接動く。止める合図（シグナル）が正しく届くので、こちらがおすすめ。"
      },
      "dEntrypoint": {
        "title": "ENTRYPOINT（入口のコマンド）",
        "desc": "コンテナを動かしたときに必ず動くコマンド。CMD は、ENTRYPOINT に渡す引数として使われる。",
        "example": "ENTRYPOINT [\"/entrypoint.sh\"]\nCMD [\"claude\"]\n# /entrypoint.sh claude が動く。docker run イメージ bash なら /entrypoint.sh bash"
      },
      "dExpose": {
        "title": "EXPOSE（使うポート）",
        "desc": "このコンテナが使うポートの番号を書く。説明のための目印で、これだけではポートは外に開かない（docker run -p や compose の ports で開く）。",
        "example": "EXPOSE 3000"
      },
      "dUser": {
        "title": "USER（動かすユーザー）",
        "desc": "そのあとのコマンドとコンテナを、どのユーザーで動かすかを決める。root（管理者）で動かさないようにして、安全にするために使う。",
        "example": "RUN useradd -m app\nUSER app"
      },
      "dVar": {
        "title": "${変数}（Dockerfile の中）",
        "desc": "ARG や ENV で決めた値に置き換わる。",
        "example": "ARG VERSION=1.0\nRUN echo \"version ${VERSION}\""
      },
      "dLabel": {
        "title": "LABEL / HEALTHCHECK / VOLUME / SHELL",
        "desc": "LABEL はイメージに説明を付ける。HEALTHCHECK はコンテナが正しく動いているかを調べるコマンド。VOLUME は、コンテナを消しても残したいデータを置く場所を示す。SHELL は RUN で使うシェルを変える。",
        "example": "HEALTHCHECK CMD curl -f http://localhost:3000/health || exit 1"
      }
    }
  },
  {
    "lang": "sql",
    "label": "SQL",
    "entries": {
      "sqlCreate": {
        "title": "CREATE TABLE（表を作る）",
        "desc": "新しい表（テーブル）を作る。( ) の中に、列（カラム）の名前・データの型・決まりごとを並べる。",
        "why": "手で書き換えず、schema.ts を直してから作り直す。",
        "example": "CREATE TABLE \"users\" (\n  \"id\" uuid PRIMARY KEY,       -- 1 行を見分ける番号\n  \"name\" text NOT NULL,        -- 空にできない文字列\n  \"created_at\" timestamp DEFAULT now()  -- 入れなければ今の時刻\n);"
      },
      "sqlAlter": {
        "title": "ALTER TABLE（表を変える）",
        "desc": "既にある表を変える。ADD COLUMN は列を足す、DROP COLUMN は列を消す、RENAME は名前を変える、ADD CONSTRAINT は決まりごとを足す。",
        "example": "ALTER TABLE \"users\" ADD COLUMN \"age\" integer;\nALTER TABLE \"users\" RENAME COLUMN \"name\" TO \"full_name\";"
      },
      "sqlPk": {
        "title": "PRIMARY KEY（主キー）",
        "desc": "その列（または列の組み合わせ）で、表の 1 行 1 行を必ず見分けられるようにする決まり。同じ値は入れられず、空にもできない。",
        "example": "\"id\" uuid PRIMARY KEY\n-- 2 つの列の組み合わせを主キーにする\nCONSTRAINT \"pk\" PRIMARY KEY(\"order_id\", \"seq\")"
      },
      "sqlFk": {
        "title": "FOREIGN KEY / REFERENCES（外部キー）",
        "desc": "その列の値が、ほかの表の列（ふつうは主キー）に必ずあることを保証する決まり。表と表のつながりを表す。",
        "example": "ALTER TABLE \"order_items\" ADD CONSTRAINT \"order_items_order_id_fk\"\n  FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\")\n  ON DELETE cascade;\n-- order_items.order_id には、orders.id にある値しか入れられない",
        "note": "ON DELETE cascade は「つながる先の行が消されたら、この行も一緒に消す」という意味。"
      },
      "sqlOnDelete": {
        "title": "ON DELETE / ON UPDATE",
        "desc": "外部キーでつながる先の行が消されたとき（変わったとき）に、この行をどうするかを決める。cascade は一緒に消す（変える）、set null は空にする、restrict や no action は消せないようにする。",
        "example": "FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE cascade ON UPDATE no action"
      },
      "sqlNotNull": {
        "title": "NOT NULL",
        "desc": "その列を空（NULL）にできないようにする決まり。値を入れずに行を足そうとするとエラーになる。",
        "example": "\"name\" text NOT NULL"
      },
      "sqlDefault": {
        "title": "DEFAULT（初期値）",
        "desc": "行を足すときに、その列の値を書かなかったら使う値。",
        "example": "\"created_at\" timestamp with time zone DEFAULT now() NOT NULL\n\"is_active\" boolean DEFAULT true"
      },
      "sqlUnique": {
        "title": "UNIQUE（重複なし）",
        "desc": "その列（または列の組み合わせ）に、同じ値が 2 回入らないようにする決まり。",
        "example": "CONSTRAINT \"users_email_unique\" UNIQUE(\"email\")"
      },
      "sqlIndex": {
        "title": "CREATE INDEX（索引）",
        "desc": "列に索引（本の索引のようなもの）を作って、その列での検索を速くする。",
        "example": "CREATE INDEX \"order_items_order_id_idx\" ON \"order_items\" (\"order_id\");"
      },
      "sqlEnum": {
        "title": "CREATE TYPE ... AS ENUM（列挙型）",
        "desc": "決まった値の一覧だけを入れられるデータの型を作る。",
        "example": "CREATE TYPE \"public\".\"channel_id_types\" AS ENUM('operator', 'caller');\n-- この型の列には 'operator' か 'caller' しか入れられない"
      },
      "sqlConstraint": {
        "title": "CONSTRAINT 名前（決まりごとに名前を付ける）",
        "desc": "主キー・外部キー・UNIQUE などの決まりごとに名前を付ける。名前があると、あとで消したり変えたりするときに指定できる。",
        "example": "CONSTRAINT \"users_pkey\" PRIMARY KEY(\"id\")"
      },
      "sqlIdentity": {
        "title": "GENERATED ... AS IDENTITY（自動の番号）",
        "desc": "行を足すたびに、自動で 1, 2, 3… と番号を振る列にする。START WITH は最初の番号、INCREMENT BY は増やす数、MINVALUE・MAXVALUE は範囲、CACHE は先に用意しておく番号の数。",
        "example": "\"id\" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY\n  (sequence name \"x_id_seq\" INCREMENT BY 1 MINVALUE 1 START WITH 1 CACHE 1)",
        "note": "ALWAYS は「自分で番号を入れられない」、BY DEFAULT は「入れなければ自動」。"
      },
      "sqlComment": {
        "title": "COMMENT ON ... IS（説明を付ける）",
        "desc": "表や列に、説明の文を付ける。DB の中に説明が残るので、あとで DB を見る人の助けになる。",
        "example": "COMMENT ON COLUMN \"orders\".\"warehouse_id\" IS '倉庫の番号';"
      },
      "sqlRename": {
        "title": "RENAME ... TO（名前を変える）",
        "desc": "表や列の名前を変える。",
        "example": "ALTER TABLE \"a\" RENAME TO \"b\";\nALTER TABLE \"b\" RENAME COLUMN \"x\" TO \"y\";"
      },
      "sqlSelect": {
        "title": "SELECT / FROM / WHERE（読む）",
        "desc": "SELECT 列 FROM 表 WHERE 条件 で、表から条件に合う行の、指定した列を読む。",
        "example": "SELECT \"id\", \"name\" FROM \"users\" WHERE \"age\" >= 18 ORDER BY \"name\";"
      },
      "sqlInsert": {
        "title": "INSERT INTO ... VALUES（行を足す）",
        "desc": "表に新しい行を足す。",
        "example": "INSERT INTO \"users\" (\"id\", \"name\") VALUES ('1', '太郎');"
      },
      "sqlUpdate": {
        "title": "UPDATE ... SET（行を変える）",
        "desc": "条件に合う行の値を変える。",
        "example": "UPDATE \"users\" SET \"name\" = '花子' WHERE \"id\" = '1';",
        "note": "WHERE を忘れると、全部の行が変わってしまう。SQL では = を 2 つの意味で使う。SET の後ろの = は「入れる」、WHERE の後ろの = は「同じか比べる」。"
      },
      "sqlDelete": {
        "title": "DELETE FROM（行を消す）",
        "desc": "条件に合う行を消す。",
        "example": "DELETE FROM \"users\" WHERE \"id\" = '1';",
        "note": "WHERE を忘れると、全部の行が消えてしまう。"
      },
      "sqlTypes": {
        "title": "データの型（text・integer など）",
        "desc": "列に入れられる値の種類。text は文字列、integer は整数（bigint はもっと大きな整数）、boolean は真偽、timestamp は日時（with time zone なら時差付き）、uuid は重ならない ID、jsonb は JSON のデータ、serial は自動で増える整数、varchar(n) は長さの上限付きの文字列。",
        "example": "\"name\" text\n\"count\" integer\n\"done\" boolean\n\"created_at\" timestamp with time zone\n\"items\" jsonb"
      },
      "sqlQuoted": {
        "title": "\"名前\"（二重引用符）",
        "desc": "表や列の名前を \" \" で囲むと、大文字と小文字を区別したり、予約語（SQL のキーワード）と同じ名前を使ったりできる。文字列の値は ' ' で囲む。",
        "example": "SELECT \"name\" FROM \"users\" WHERE \"name\" = '太郎';\n--       ↑ 列の名前             ↑ 文字列の値"
      },
      "sqlBreakpoint": {
        "title": "--> statement-breakpoint",
        "desc": "Drizzle が入れる区切りの目印。マイグレーションを動かすとき、ここで SQL を 1 文ずつに分けて流す。-- から後ろは SQL のコメント。",
        "example": "CREATE TABLE \"a\" (...);\n--> statement-breakpoint\nCREATE TABLE \"b\" (...);"
      }
    }
  },
  {
    "lang": "yaml",
    "label": "YAML",
    "entries": {
      "yamlKey": {
        "title": "キー: 値",
        "desc": "YAML は「キー: 値」の組を並べてデータを書く。: の後ろには空白を 1 つ入れる。字下げ（空白）で入れ子を表し、同じ字下げのキーは同じ階層になる。",
        "example": "server:\n  port: 8080        # server の中の port\n  host: localhost   # server の中の host\ndebug: true         # 一番外の debug",
        "note": "字下げには空白を使い、タブは使えない。字下げの数がずれると、別の階層になる。"
      },
      "yamlList": {
        "title": "- リスト",
        "desc": "行の頭の - （ハイフンと空白）は、リスト（配列）の 1 つの要素。",
        "equiv": "fruits:\n  - apple\n  - banana\n# ↑ は JSON で書くと ↓ と同じ\n{ \"fruits\": [\"apple\", \"banana\"] }",
        "example": "fruits:\n  - apple\n  - banana\n\nservices:\n  - name: api      # 要素がオブジェクトのとき\n    port: 3000"
      },
      "yamlBlock": {
        "title": "| と >（複数行の文字列）",
        "desc": "キー: | の次の行から、字下げした複数行を、改行もそのままの文字列にする。> にすると、改行が空白につながって 1 行になる。",
        "example": "script: |\n  echo \"1 行目\"\n  echo \"2 行目\"\n# script は 2 行の文字列になる"
      },
      "yamlAnchor": {
        "title": "&名前・*名前・<<:（アンカーと参照）",
        "desc": "&名前 で中身に名前を付け、*名前 でその中身を使い回す。<<: *名前 は、その中身のキーをここに取り込む。",
        "example": ".defaults: &defaults\n  image: node:24\n  tags: [docker]\n\ntest:\n  <<: *defaults      # image と tags を引き継ぐ\n  script: pnpm test"
      },
      "yamlStr": {
        "title": "\"...\" と '...'（YAML の文字列）",
        "desc": "YAML では、ふつう文字列を引用符で囲まなくてよい。ただし、: や # を含むときや、true・1.0 のように別の型に読まれる値を文字列にしたいときは、引用符で囲む。",
        "example": "version: \"1.0\"    # 囲まないと数の 1.0 になる\nmessage: 'a: b'  # : を含むので囲む\nenabled: true    # 真偽値（囲むと文字列の \"true\"）"
      },
      "yamlVar": {
        "title": "${変数}（YAML の中の変数）",
        "desc": "compose.yaml や .gitlab-ci.yml では、${変数} や $変数 が、環境変数（GitLab CI では CI の変数）の値に置き換わる。compose では ${変数:-初期値} で、空のときの値も決められる。",
        "example": "# compose.yaml\nimage: \"node:${NODE_VERSION:-24}\"   # 無ければ 24\n\n# .gitlab-ci.yml\nscript:\n  - echo \"$CI_COMMIT_BRANCH\"   # GitLab が用意する変数",
        "note": ".gitlab-ci.yml の中では :- の初期値の書き方は使えない（script の中のシェルのコマンドでは使える）。"
      }
    }
  },
  {
    "lang": "compose",
    "label": "compose.yaml",
    "entries": {
      "cServices": {
        "title": "services（compose）",
        "desc": "一緒に動かすコンテナ（サービス）の一覧。ここに並べた名前ごとに 1 つのコンテナが動き、同じネットワークの中では、その名前でお互いにつながれる（api から db という名前で DB につなぐ、など）。",
        "why": "docker compose up -d で全部が起動する。",
        "example": "services:\n  api:        # api という名前のコンテナ\n    build: ./app/api\n  db:         # db という名前のコンテナ\n    image: postgres:17"
      },
      "cImage": {
        "title": "image（compose）",
        "desc": "そのサービスで使うイメージの名前。Docker Hub などから取ってくる。build と一緒に書くと、作ったイメージに付ける名前になる。",
        "example": "image: postgres:17   # postgres の 17 版"
      },
      "cBuild": {
        "title": "build（compose）",
        "desc": "Dockerfile からイメージを作って使う。context は Dockerfile を探すフォルダ（とコピーできるファイルの範囲）、dockerfile はファイル名、target は Dockerfile のどのステージまで作るか。",
        "example": "build:\n  context: ./app/api\n  dockerfile: Dockerfile\n  target: dev     # Dockerfile の dev ステージを使う"
      },
      "cPorts": {
        "title": "ports（compose）",
        "desc": "コンテナのポートを、手元（ホスト）のポートにつなぐ。\"ホストのポート:コンテナのポート\" の形。",
        "example": "ports:\n  - \"5432:5432\"          # 手元の 5432 → コンテナの 5432\n  - \"127.0.0.1:3000:3000\" # 手元からだけつなげる",
        "note": "前にホストの IP を書くと、そこからだけつなげる。書かないと、同じネットワークのほかの PC からもつなげる。"
      },
      "cEnvironment": {
        "title": "environment（compose）",
        "desc": "コンテナの中の環境変数。プログラムは process.env.名前 などで読む。",
        "example": "environment:\n  DATABASE_URL: postgres://postgres:postgres@db:5432/app\n  LOG_LEVEL: ${LOG_LEVEL:-info}   # 手元の環境変数を使い、無ければ info"
      },
      "cEnvFile": {
        "title": "env_file（compose）",
        "desc": "環境変数をファイル（.env など）から読み込む。",
        "example": "env_file:\n  - .env"
      },
      "cVolumes": {
        "title": "volumes（compose）",
        "desc": "コンテナの外のフォルダやボリューム（Docker が管理するデータの置き場）を、コンテナの中のパスにつなぐ。\"外:中\" の形。コンテナを消してもデータが残る。",
        "example": "volumes:\n  - ./app/api:/app          # 手元のフォルダをつなぐ（書き換えるとすぐ反映）\n  - pgdata:/var/lib/postgresql/data  # 名前付きボリューム\n  - ./config:/config:ro     # :ro は読み取り専用",
        "note": "一番外（services と同じ階層）の volumes: は、名前付きボリュームの一覧。"
      },
      "cDependsOn": {
        "title": "depends_on（compose）",
        "desc": "このサービスより先に起動しておくサービス。condition: service_healthy を付けると、そのサービスの healthcheck が成功するまで待つ。",
        "example": "depends_on:\n  db:\n    condition: service_healthy   # DB が使える状態になるまで待つ\n  migrate:\n    condition: service_completed_successfully  # 終わるまで待つ"
      },
      "cCondition": {
        "title": "condition（depends_on の中）",
        "desc": "先に起動するサービスが、どうなるまで待つか。service_started は起動したら、service_healthy は healthcheck が成功したら、service_completed_successfully は正常に終わったら。",
        "example": "depends_on:\n  db:\n    condition: service_healthy"
      },
      "cHealthcheck": {
        "title": "healthcheck（compose）",
        "desc": "コンテナが正しく動いているかを調べるコマンド。test が調べるコマンド、interval は調べる間隔、timeout は待つ時間、retries は失敗を何回まで許すか。",
        "example": "healthcheck:\n  test: [\"CMD\", \"pg_isready\", \"-U\", \"postgres\"]\n  interval: 5s\n  timeout: 3s\n  retries: 10"
      },
      "cHealthSub": {
        "title": "test / interval / timeout / retries（healthcheck の中）",
        "desc": "test は調べるコマンド（成功すれば正常）。先頭が \"CMD\" なら後ろのコマンドをそのまま動かし、\"CMD-SHELL\" ならシェルを通して動かす（|| などが使える）。interval は何秒ごとに調べるか、timeout は 1 回で何秒まで待つか、retries は何回続けて失敗したら異常とするか。",
        "example": "test: [\"CMD-SHELL\", \"curl -f http://localhost:3000/health || exit 1\"]"
      },
      "cProfiles": {
        "title": "profiles（compose）",
        "desc": "このサービスを、指定したときだけ起動するようにする。docker compose --profile 名前 up で起動する。",
        "example": "mail-ui:\n  profiles: [ui]   # ふだんは起動しない。--profile ui のときだけ起動"
      },
      "cCommand": {
        "title": "command（compose）",
        "desc": "コンテナを動かしたときのコマンド。Dockerfile の CMD を置き換える。",
        "example": "command: [\"pnpm\", \"dev\"]"
      },
      "cNetworks": {
        "title": "networks（compose）",
        "desc": "サービスをつなぐネットワーク。同じネットワークのコンテナ同士は、サービス名でつながれる。external: true は、compose の外で作った既存のネットワークを使う。",
        "example": "networks:\n  default:\n    name: my-network\n    external: true"
      },
      "cRestart": {
        "title": "restart（compose）",
        "desc": "コンテナが止まったときに、もう一度起動するか。no は起動しない、always はいつでも、unless-stopped は自分で止めたとき以外、on-failure は失敗で止まったとき。",
        "example": "restart: unless-stopped"
      },
      "cSecurity": {
        "title": "cap_add / cap_drop / security_opt（compose）",
        "desc": "コンテナの中のプログラムが使える権限を細かく決める。Linux の管理者の権限は、ケーパビリティという小さな単位に分かれている。cap_drop: [ALL] でそれを全部外し、cap_add で必要なものだけ足す。security_opt: [no-new-privileges:true] で、あとから権限を増やせないようにする。",
        "why": "コンテナの中で何か起きても、被害を小さくするため。",
        "example": "cap_drop: [ALL]\ncap_add: [CHOWN, SETUID, SETGID]\nsecurity_opt:\n  - no-new-privileges:true"
      },
      "cInit": {
        "title": "init（compose）",
        "desc": "true にすると、コンテナの中で小さな管理用のプログラム（init プロセス）が最初に動き、止める合図（シグナル）を正しく伝えたり、終わったプロセスを片付けたりする。",
        "example": "init: true"
      },
      "cName": {
        "title": "name（compose）",
        "desc": "一番外の name: は、compose のプロジェクトの名前。ネットワークの中の name: は、そのネットワークの実際の名前。",
        "example": "name: my-app"
      }
    }
  },
  {
    "lang": "gitlab",
    "label": ".gitlab-ci.yml",
    "entries": {
      "gStages": {
        "title": "stages（GitLab CI）",
        "desc": "パイプライン（MR（マージリクエスト）や push のときに自動で動く処理の流れ）の段階の順番。同じ段階のジョブ（パイプラインの 1 つの作業）は同時に動き、前の段階が全部成功したら次の段階に進む。",
        "example": "stages:\n  - test\n  - deploy"
      },
      "gStage": {
        "title": "stage（GitLab CI）",
        "desc": "このジョブ（パイプラインの 1 つの作業）が、どの段階で動くか。",
        "example": "lint:\n  stage: test\n  script: pnpm lint"
      },
      "gJob": {
        "title": "ジョブ名（GitLab CI）",
        "desc": "一番外の、予約された名前以外のキーは、ジョブ（パイプラインの 1 つの作業）の名前。名前が . で始まるジョブは動かず、extends で中身を使い回すためのひな形になる。",
        "example": "test:api:            # test:api というジョブ\n  stage: test\n  script: pnpm test:api\n\n.node:               # . で始まるのはひな形（動かない）\n  image: node:24"
      },
      "gImage": {
        "title": "image（GitLab CI）",
        "desc": "そのジョブを動かすコンテナのイメージ。entrypoint で、イメージの入口のコマンドを変えられる。",
        "example": "image: node:24-slim"
      },
      "gScript": {
        "title": "script / before_script / after_script（GitLab CI）",
        "desc": "script はジョブで動かすシェルのコマンドの一覧。上から順に動き、1 つでも失敗するとジョブは失敗。before_script は script の前、after_script は後に動く。",
        "example": "before_script:\n  - corepack enable\n  - pnpm install --frozen-lockfile\nscript:\n  - pnpm lint\n  - pnpm test"
      },
      "gRules": {
        "title": "rules（GitLab CI）",
        "desc": "このジョブを、どんなときに動かすかの条件の一覧。上から順に調べて、最初に当てはまったものが使われる。if は条件の式、changes はそのファイルが変わったとき、when は動かし方。",
        "example": "rules:\n  - if: $CI_PIPELINE_SOURCE == \"merge_request_event\"   # MR のとき\n    changes: [infra/**/*]                              # infra/ が変わったら\n  - when: manual                                       # それ以外は手で動かす",
        "note": "どの条件にも当てはまらなければ、ジョブは動かない。"
      },
      "gIf": {
        "title": "if（rules の中）",
        "desc": "ジョブを動かす条件の式。$CI_ で始まる、GitLab が用意する変数をよく使う。$CI_PIPELINE_SOURCE はパイプラインのきっかけ（merge_request_event・push・schedule など）、$CI_MERGE_REQUEST_DRAFT は MR がドラフトかどうか。",
        "example": "- if: $CI_PIPELINE_SOURCE == \"schedule\"\n- if: $CI_MERGE_REQUEST_DRAFT == \"false\""
      },
      "gChanges": {
        "title": "changes（rules の中）",
        "desc": "そのファイルが変わったときだけ、ジョブを動かす。compare_to は、どのブランチと比べて「変わった」とするか。",
        "example": "changes:\n  paths: [infra/**/*]\n  compare_to: refs/heads/develop"
      },
      "gWhen": {
        "title": "when（GitLab CI）",
        "desc": "ジョブの動かし方。on_success は前が成功したら（ふつう）、manual は手でボタンを押したら、always はいつでも、never は動かさない。",
        "example": "when: manual"
      },
      "gNeeds": {
        "title": "needs（GitLab CI）",
        "desc": "段階の順番を待たずに、ここに書いたジョブが終わったらすぐ動く。",
        "example": "deploy:\n  needs: [build]   # build が終われば、ほかの test を待たずに動く"
      },
      "gVariables": {
        "title": "variables（GitLab CI）",
        "desc": "ジョブの中で使う変数（環境変数）。一番外に書くと全部のジョブで使える。",
        "example": "variables:\n  NODE_ENV: test"
      },
      "gArtifacts": {
        "title": "artifacts（GitLab CI）",
        "desc": "ジョブが作ったファイルを保存して、あとのジョブや画面で使えるようにする。paths は保存するファイル、reports はテストの結果（junit など）を MR の画面に出すため。",
        "example": "artifacts:\n  paths: [dist/]\n  reports:\n    junit: junit.xml"
      },
      "gCache": {
        "title": "cache（GitLab CI）",
        "desc": "依存のインストール結果などを、次のパイプラインで使い回して速くする。key はキャッシュの名前（変わると作り直し）、paths は残すフォルダ。",
        "example": "cache:\n  key:\n    files: [pnpm-lock.yaml]   # ロックファイルが変わったら作り直す\n  paths: [.pnpm-store]"
      },
      "gServices": {
        "title": "services（GitLab CI）",
        "desc": "ジョブと一緒に動かすコンテナ（DB など）。alias で、ジョブからつなぐときの名前を決める。",
        "example": "services:\n  - name: postgres:17\n    alias: db"
      },
      "gTags": {
        "title": "tags（GitLab CI）",
        "desc": "このジョブを動かす Runner（ジョブを実際に動かすマシン）を、タグで選ぶ。",
        "example": "tags: [docker]"
      },
      "gInclude": {
        "title": "include（GitLab CI）",
        "desc": "ほかのファイルや、ほかのプロジェクトの CI の設定を読み込む。project と file でほかのリポジトリのファイル、ref でそのブランチ、component で共有の部品（inputs で値を渡す）を読み込む。",
        "example": "include:\n  - project: group/ci-templates\n    ref: main\n    file: /node.yml"
      },
      "gExtends": {
        "title": "extends（GitLab CI）",
        "desc": "ほかのジョブ（ふつうは . で始まるひな形）の中身を引き継ぐ。",
        "example": ".node:\n  image: node:24\n\ntest:\n  extends: .node\n  script: pnpm test"
      },
      "gDefault": {
        "title": "default（GitLab CI）",
        "desc": "全部のジョブで使う設定（image・before_script・interruptible など）をまとめて書く。",
        "example": "default:\n  image: node:24\n  interruptible: true"
      },
      "gInterruptible": {
        "title": "interruptible（GitLab CI）",
        "desc": "true にすると、同じブランチに新しい push が来たとき、古いパイプラインのこのジョブを止められる。",
        "example": "interruptible: true"
      },
      "gResourceGroup": {
        "title": "resource_group（GitLab CI）",
        "desc": "同じ名前の resource_group を持つジョブが、同時に 1 つしか動かないようにする。デプロイが重ならないようにするために使う。",
        "example": "deploy:\n  resource_group: production"
      },
      "gIdTokens": {
        "title": "id_tokens / aud（GitLab CI）",
        "desc": "ジョブの中で、GitLab が発行する ID トークン（このジョブが本物であることの証明）を使えるようにする。aud はトークンを渡す相手。AWS などに、鍵を保存せずにログインするのに使う（OIDC）。",
        "example": "id_tokens:\n  AWS_TOKEN:\n    aud: https://gitlab.com"
      },
      "gEnvironment": {
        "title": "environment（GitLab CI）",
        "desc": "このジョブがデプロイする先の環境の名前。GitLab の画面で、環境ごとのデプロイの記録が見られる。",
        "example": "environment: production"
      },
      "gAllowFailure": {
        "title": "allow_failure（GitLab CI）",
        "desc": "true にすると、このジョブが失敗しても、パイプライン全体は失敗にしない。",
        "example": "allow_failure: true"
      }
    }
  },
  {
    "lang": "pkg",
    "label": "package.json",
    "entries": {
      "pName": {
        "title": "name（package.json）",
        "desc": "パッケージの名前。",
        "example": "\"name\": \"api\""
      },
      "pPrivate": {
        "title": "private（package.json）",
        "desc": "true にすると、npm に間違って公開できなくなる。公開しないアプリでは true にする。",
        "example": "\"private\": true"
      },
      "pType": {
        "title": "type（package.json）",
        "desc": "\"module\" にすると、.js のファイルを ES モジュール（import / export の書き方）として扱う。書かないと、古い CommonJS（require の書き方）になる。",
        "example": "\"type\": \"module\""
      },
      "pScripts": {
        "title": "scripts（package.json）",
        "desc": "よく使うコマンドに名前を付けて登録する。pnpm 名前（または pnpm run 名前）で動かす。",
        "example": "\"scripts\": {\n  \"dev\": \"vite\",            // pnpm dev で vite が動く\n  \"test\": \"vitest run\",     // pnpm test\n  \"lint\": \"biome check\"\n}",
        "note": "本物の package.json には // のコメントを書けない。ここの // は説明のために足したもの。"
      },
      "pScriptName": {
        "title": "スクリプトの名前（package.json）",
        "desc": "scripts の中の各キーは、自分で決めたコマンドの名前。pnpm 名前 で、右側のコマンドが動く。",
        "example": "\"db:migrate\": \"tsx src/db/migrate.ts\"\n// pnpm db:migrate で tsx src/db/migrate.ts が動く"
      },
      "pDeps": {
        "title": "dependencies（package.json）",
        "desc": "動かすときに要るライブラリと、そのバージョンの範囲。pnpm add 名前 で足される。",
        "example": "\"dependencies\": {\n  \"hono\": \"4.6.0\",       // ちょうどこの版\n  \"zod\": \"^3.23.0\",      // ^ は 3.23.0 以上 4.0.0 未満なら新しい版を使ってよい\n  \"common\": \"workspace:*\" // 同じリポジトリの common パッケージ\n}"
      },
      "pDevDeps": {
        "title": "devDependencies（package.json）",
        "desc": "開発のときだけ要るライブラリ（テスト・型・ビルドの道具など）。pnpm add -D 名前 で足される。本番のイメージには入れないことが多い。",
        "example": "\"devDependencies\": {\n  \"typescript\": \"5.9.3\",\n  \"vitest\": \"3.0.0\"\n}"
      },
      "pWorkspace": {
        "title": "workspace:*（package.json）",
        "desc": "pnpm のワークスペースの中にある、同じリポジトリのパッケージを使うという意味。npm から取ってくるのではなく、手元の packages/common などをつなぐ。",
        "example": "\"common\": \"workspace:*\""
      },
      "pPackageManager": {
        "title": "packageManager（package.json）",
        "desc": "そのプロジェクトで使うパッケージマネージャー（pnpm など）と、そのバージョン。corepack（Node.js に付いてくる、パッケージマネージャーの版をそろえる道具）が、この版を使うようにしてくれる。",
        "example": "\"packageManager\": \"pnpm@11.28.6\""
      },
      "pExports": {
        "title": "exports（package.json）",
        "desc": "このパッケージを import したときに、どのファイルを読ませるかを決める。条件（import・types・独自の名前など）ごとに、別のファイルを指定できる。",
        "example": "\"exports\": {\n  \".\": {\n    \"my-app-source\": \"./src/index.ts\", // この条件ならソースを\n    \"default\": \"./dist/index.js\"                  // ふつうはビルド結果を\n  }\n}",
        "note": "tsconfig の customConditions と組み合わせる。"
      },
      "pFiles": {
        "title": "files（package.json）",
        "desc": "パッケージとして公開・配布するときに含めるファイルの一覧。",
        "example": "\"files\": [\"dist\"]"
      },
      "pVersion": {
        "title": "version（package.json）",
        "desc": "パッケージのバージョン。",
        "example": "\"version\": \"1.0.0\""
      },
      "pnpmPackages": {
        "title": "packages（pnpm-workspace.yaml）",
        "desc": "pnpm のワークスペースに入れるフォルダの一覧。ここに入ったフォルダは、1 つのリポジトリの中の別々のパッケージとして扱われ、お互いを workspace:* で使える（モノレポ）。",
        "example": "packages:\n  - app/*\n  - infra"
      }
    }
  },
  {
    "lang": "tsconfig",
    "label": "tsconfig.json",
    "entries": {
      "tExtends": {
        "title": "extends（tsconfig）",
        "desc": "ほかの tsconfig の設定を引き継ぐ。",
        "example": "\"extends\": \"../../tsconfig-common.json\""
      },
      "tCompilerOptions": {
        "title": "compilerOptions（tsconfig）",
        "desc": "TypeScript のチェックや変換の仕方の設定をまとめたもの。",
        "example": "\"compilerOptions\": {\n  \"strict\": true,\n  \"target\": \"ES2022\"\n}"
      },
      "tInclude": {
        "title": "include / exclude（tsconfig）",
        "desc": "include は TypeScript でチェックするファイルやフォルダ、exclude はそこから外すもの。",
        "example": "\"include\": [\"src\", \"tests\"],\n\"exclude\": [\"dist\"]"
      },
      "tStrict": {
        "title": "strict（tsconfig）",
        "desc": "true にすると、厳しいチェックをまとめて有効にする。たとえば、null かもしれない値をそのまま使うことや、引数に型を書かずに何でも受け取れる状態（any）にすることを、エラーにする。",
        "why": "バグになりやすい書き方を、動かす前に見つけるため。",
        "example": "\"strict\": true"
      },
      "tTarget": {
        "title": "target（tsconfig）",
        "desc": "どの版の JavaScript に変換するか。新しい版ほど、新しい書き方がそのまま残る。",
        "example": "\"target\": \"ES2022\""
      },
      "tModule": {
        "title": "module（tsconfig）",
        "desc": "import / export を、どの形のモジュールとして出力するか。ESNext や NodeNext などがある。",
        "example": "\"module\": \"NodeNext\""
      },
      "tModuleResolution": {
        "title": "moduleResolution（tsconfig）",
        "desc": "import \"…\" と書いたとき、どのファイルを探すかのルール。NodeNext は Node.js と同じルール、Bundler は Vite などのバンドラー（ファイルをまとめる道具）と同じルール。",
        "example": "\"moduleResolution\": \"Bundler\""
      },
      "tLib": {
        "title": "lib（tsconfig）",
        "desc": "使える組み込みの型の一覧。DOM を入れるとブラウザの document や window の型が使える。",
        "example": "\"lib\": [\"ES2022\", \"DOM\", \"DOM.Iterable\"]"
      },
      "tJsx": {
        "title": "jsx（tsconfig）",
        "desc": "JSX（React の HTML のような書き方）を、どう変換するか。react-jsx は新しい変換の仕方で、ファイルごとに import React を書かなくてよい。",
        "example": "\"jsx\": \"react-jsx\""
      },
      "tPaths": {
        "title": "paths（tsconfig）",
        "desc": "import で使う、パスの別名を決める。",
        "example": "\"paths\": {\n  \"@/*\": [\"./src/*\"]\n}\n// import { x } from \"@/lib/logger\" が src/lib/logger を指す",
        "note": "web では Vite の設定にも同じ別名を書いて、動かすときにも同じように解決させている。"
      },
      "tNoEmit": {
        "title": "noEmit（tsconfig）",
        "desc": "true にすると、チェックだけして JavaScript のファイルを出力しない。変換は Vite や tsx などの別の道具に任せるときに使う。",
        "example": "\"noEmit\": true"
      },
      "tIsolatedModules": {
        "title": "isolatedModules（tsconfig）",
        "desc": "true にすると、ファイルを 1 つずつ別々に変換しても問題ない書き方だけを許す。Vite などは 1 ファイルずつ変換するので、そのために有効にする。",
        "example": "\"isolatedModules\": true"
      },
      "tTypes": {
        "title": "types（tsconfig）",
        "desc": "自動で読み込む型の一覧。書くと、ここに書いたものだけを読み込む。",
        "example": "\"types\": [\"vite/client\"]   // import.meta.env などの型"
      },
      "tOutDir": {
        "title": "outDir / rootDir（tsconfig）",
        "desc": "outDir は変換した JavaScript を出力するフォルダ、rootDir は変換するソースの一番上のフォルダ。",
        "example": "\"rootDir\": \"src\",\n\"outDir\": \"dist\"   // src/a/b.ts → dist/a/b.js"
      },
      "tSkipLibCheck": {
        "title": "skipLibCheck（tsconfig）",
        "desc": "true にすると、ライブラリの型定義ファイル（.d.ts）のチェックを飛ばす。チェックが速くなり、ライブラリどうしの型の食い違いでエラーにならない。",
        "example": "\"skipLibCheck\": true"
      },
      "tDeclaration": {
        "title": "declaration（tsconfig）",
        "desc": "true にすると、変換するときに型定義ファイル（.d.ts）も出力する。ほかのパッケージから型を使えるようにするため。",
        "example": "\"declaration\": true"
      },
      "tCustomConditions": {
        "title": "customConditions（tsconfig）",
        "desc": "package.json の exports で、自分で決めた条件の名前を、型を探すときにも使う。",
        "example": "\"customConditions\": [\"my-app-source\"]\n// common の exports の my-app-source（ソース）を見る"
      },
      "tEsModuleInterop": {
        "title": "esModuleInterop（tsconfig）",
        "desc": "CommonJS のライブラリを、import x from \"…\" の形で読み込めるようにする。",
        "example": "\"esModuleInterop\": true"
      },
      "tResolveJson": {
        "title": "resolveJsonModule（tsconfig）",
        "desc": "JSON のファイルを import できるようにする。",
        "example": "\"resolveJsonModule\": true"
      },
      "tVerbatim": {
        "title": "verbatimModuleSyntax（tsconfig）",
        "desc": "import と import type を、書いたとおりに残す。型だけの import には import type を書く必要がある。",
        "example": "\"verbatimModuleSyntax\": true"
      }
    }
  },
  {
    "lang": "md",
    "label": "Markdown",
    "entries": {
      "mdHeading": {
        "title": "# 見出し（Markdown）",
        "desc": "行の頭の # の数で見出しの大きさが決まる。# が一番大きく、## ・### と小さくなる。",
        "example": "# 大見出し\n## 中見出し\n### 小見出し"
      },
      "mdList": {
        "title": "- リスト（Markdown）",
        "desc": "行の頭の - や 1. で、箇条書きや番号付きの一覧になる。字下げで入れ子にできる。",
        "example": "- りんご\n- みかん\n  - 字下げで入れ子\n1. 1 番目\n2. 2 番目"
      },
      "mdCode": {
        "title": "``` コードブロック（Markdown）",
        "desc": "``` で囲んだ部分は、コードとしてそのまま表示される。``` の後ろに言語の名前（ts・sh など）を書くと、色が付く。`…` で囲むと、文の中の短いコードになる。mermaid と書くと図になる。",
        "example": "```ts\nconst x = 1;\n```\n\n文の中の `コード`"
      },
      "mdLink": {
        "title": "[文字](URL) リンク（Markdown）",
        "desc": "[ ] の中が表示する文字、( ) の中がリンク先。リンク先には、ほかのファイルへの相対パスも書ける。",
        "example": "[設計書](docs/spec/feature-23.md)\n[公式サイト](https://example.com)"
      },
      "mdTable": {
        "title": "| 表（Markdown）",
        "desc": "| で区切って表を書く。2 行目の --- の行で、見出しの行と中身を分ける。",
        "example": "| 名前 | 役割 |\n| --- | --- |\n| api | バックエンド |"
      },
      "mdBold": {
        "title": "**太字**（Markdown）",
        "desc": "** で囲むと太字、* で囲むと斜体になる。",
        "example": "**大事なこと**"
      }
    }
  },
  {
    "lang": "html",
    "label": "HTML",
    "entries": {
      "html:doctype": {
        "title": "<!doctype html>（HTML の宣言）",
        "desc": "このファイルが今の HTML（HTML5）で書かれていることを、ブラウザに伝える 1 行目の決まり文句。タグではない。",
        "example": "<!doctype html>\n<html lang=\"ja\">…</html>",
        "note": "大文字の <!DOCTYPE html> と同じ。書かないと、ブラウザが古い表示のしかたで描くことがある。"
      },
      "html:comment": {
        "title": "<!-- -->（コメント）",
        "desc": "<!-- から --> までは、画面に出ないメモ（コメント）。",
        "example": "<!-- ここは画面に出ない -->"
      },
      "html:tagMark": {
        "title": "< > </ />（タグの印）",
        "desc": "< と > で囲んだものがタグ。<名前> が始まり、</名前> が終わりで、その間が中身になる。中身を持たないタグ（<meta> など）は <名前 /> と 1 つで書く。",
        "example": "<title>マイアプリ</title>   <!-- 始まり・中身・終わり -->\n<meta charset=\"UTF-8\" />  <!-- 中身を持たないタグ -->",
        "note": "カッコと同じく、始まりのタグにマウスを置くと、組になる終わりのタグが光る。"
      },
      "html:tagAny": {
        "title": "タグ",
        "desc": "< > で囲んだものがタグで、画面の部品の種類を表す。<名前 属性=\"値\"> の形で書く。",
        "example": "<div id=\"root\"></div>"
      },
      "html:text": {
        "title": "中身の文字",
        "desc": "タグの間に書いた文字は、そのまま画面（<title> ならタブ）に出る。",
        "example": "<title>マイアプリ</title>  <!-- 「マイアプリ」がタブに出る -->"
      },
      "html:scriptBody": {
        "title": "<script> の中（JavaScript）",
        "desc": "<script> と </script> の間は HTML ではなく JavaScript として動く。",
        "example": "<script>\n  console.log(\"読み込んだ\");\n</script>"
      },
      "html:styleBody": {
        "title": "<style> の中（CSS）",
        "desc": "<style> と </style> の間は HTML ではなく CSS（見た目の決まり）として読まれる。",
        "example": "<style>\n  body { margin: 0; }\n</style>"
      },
      "html:attrValue": {
        "title": "属性の値",
        "desc": "= の右の \" \" の中が、その属性の値。",
        "example": "<html lang=\"ja\">  <!-- lang 属性の値が ja -->"
      },
      "html:tag:html": {
        "title": "<html>（ページ全体）",
        "desc": "ページ全体を囲むいちばん外側のタグ。中に <head>（ページの情報）と <body>（画面に出る中身）を 1 つずつ置く。lang 属性でページの言語を書く。",
        "example": "<html lang=\"ja\">\n  <head>…</head>\n  <body>…</body>\n</html>"
      },
      "html:tag:head": {
        "title": "<head>（ページの情報）",
        "desc": "画面には出ない、ページについての情報を書く所。文字コード（meta charset）、タブに出る題名（title）、アイコン（link）、読み込む CSS や JavaScript などを置く。",
        "example": "<head>\n  <meta charset=\"UTF-8\" />\n  <title>マイアプリ</title>\n</head>"
      },
      "html:tag:body": {
        "title": "<body>（画面に出る中身）",
        "desc": "ブラウザの画面に出る中身を書く所。React の画面（SPA）では、ここには土台の <div id=\"root\"> だけを置き、中身は JavaScript が描く。",
        "example": "<body>\n  <div id=\"root\"></div>\n</body>"
      },
      "html:tag:meta": {
        "title": "<meta>（ページの設定）",
        "desc": "ページについての設定を 1 つ書くタグ。charset は文字コード、name と content の組で「名前: 値」の設定（viewport はスマホでの表示の幅、robots は検索サイトに載せるか）を書く。",
        "example": "<meta charset=\"UTF-8\" />\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />",
        "note": "中身を持たないタグなので、閉じタグ（</meta>）は無い。最後の /> の / は、あっても無くても同じ。"
      },
      "html:tag:link": {
        "title": "<link>（ほかのファイルとのつながり）",
        "desc": "ページと、ほかのファイルとのつながりを書く。rel でつながりの種類（icon はタブのアイコン、stylesheet は CSS）、href でファイルの場所を指す。",
        "example": "<link rel=\"icon\" href=\"/favicon.ico\" />\n<link rel=\"stylesheet\" href=\"/style.css\" />",
        "note": "中身を持たないタグなので、閉じタグは無い。"
      },
      "html:tag:title": {
        "title": "<title>（タブに出る題名）",
        "desc": "ブラウザのタブや、ブックマークに出るページの題名。",
        "example": "<title>マイアプリ</title>"
      },
      "html:tag:script": {
        "title": "<script>（JavaScript を動かす）",
        "desc": "JavaScript を読み込んで動かすタグ。src で読み込むファイルを指す。type=\"module\" は、中で import / export を使える新しい形で読み込む指定。",
        "example": "<script type=\"module\" src=\"/src/main.tsx\"></script>",
        "note": "src で読み込むときも、閉じタグ </script> が要る（<script /> とは書けない）。"
      },
      "html:tag:style": {
        "title": "<style>（CSS を書く）",
        "desc": "このページの見た目（CSS）を、ページの中に直接書くタグ。",
        "example": "<style>\n  body { margin: 0; }\n</style>"
      },
      "html:tag:div": {
        "title": "<div>（かたまり）",
        "desc": "中身をまとめる、意味を持たない箱。id や class を付けて、JavaScript や CSS から指す目印にすることが多い。",
        "example": "<div id=\"root\"></div>"
      },
      "html:tag:span": {
        "title": "<span>（文の中の一部）",
        "desc": "文の中の一部を囲む、意味を持たない箱。色を変えるなど、一部だけに CSS を当てるときに使う。",
        "example": "<p>状態: <span class=\"ok\">正常</span></p>"
      },
      "html:tag:p": {
        "title": "<p>（段落）",
        "desc": "1 つの段落（文のまとまり）。",
        "example": "<p>説明の文。</p>"
      },
      "html:tag:a": {
        "title": "<a>（リンク）",
        "desc": "押すと別のページへ移るリンク。href で行き先を書く。",
        "example": "<a href=\"/clients\">クライアント一覧</a>"
      },
      "html:tag:img": {
        "title": "<img>（画像）",
        "desc": "画像を出す。src で画像のファイル、alt で画像が出ないときや読み上げのときの説明を書く。",
        "example": "<img src=\"/logo.png\" alt=\"ロゴ\" />",
        "note": "中身を持たないタグなので、閉じタグは無い。"
      },
      "html:tag:br": {
        "title": "<br>（改行）",
        "desc": "文の途中で改行する。",
        "example": "1 行目<br />2 行目"
      },
      "html:tag:hr": {
        "title": "<hr>（区切り線）",
        "desc": "話題の区切りの横線。",
        "example": "<hr />"
      },
      "html:tag:h6": {
        "title": "<h1>〜<h6>（見出し）",
        "desc": "見出し。数が小さいほど大きな見出し（h1 がいちばん上）。",
        "example": "<h1>クライアント一覧</h1>"
      },
      "html:tag:li": {
        "title": "<ul> / <ol> / <li>（箇条書き）",
        "desc": "箇条書き。<ul> は点の付いた並び、<ol> は番号の付いた並びで、中の 1 つ 1 つを <li> で囲む。",
        "example": "<ul>\n  <li>一つ目</li>\n  <li>二つ目</li>\n</ul>"
      },
      "html:tag:tbody": {
        "title": "<table>（表）",
        "desc": "表。<tr> が 1 行、<th> が見出しのセル、<td> がふつうのセル。",
        "example": "<table>\n  <tr><th>名前</th><th>状態</th></tr>\n  <tr><td>A</td><td>正常</td></tr>\n</table>"
      },
      "html:tag:button": {
        "title": "<button>（ボタン）",
        "desc": "押せるボタン。押したときの動きは JavaScript で決める。",
        "example": "<button type=\"button\">保存</button>"
      },
      "html:tag:option": {
        "title": "<input>（入力欄）",
        "desc": "文字などを入力する欄。type で種類（text・number・checkbox など）を決める。",
        "example": "<input type=\"text\" name=\"phrase\" />",
        "note": "中身を持たないタグなので、閉じタグは無い。"
      },
      "html:tag:form": {
        "title": "<form>（入力のまとまり）",
        "desc": "入力欄とボタンをまとめたもの。送ると中の入力をまとめて送る。",
        "example": "<form>\n  <input name=\"q\" />\n  <button>検索</button>\n</form>"
      },
      "html:tag:label": {
        "title": "<label>（入力欄の名前）",
        "desc": "入力欄の名前。押すと、つながっている入力欄にカーソルが移る。",
        "example": "<label for=\"q\">検索語</label><input id=\"q\" />"
      },
      "html:tag:aside": {
        "title": "<section> などの区画",
        "desc": "<section>（ひとまとまりの内容）、<header>（上の部分）、<footer>（下の部分）、<main>（主な内容）、<nav>（移動のためのリンクの並び）は、どれも中身をまとめる箱。<div> と違い、何の部分かという意味を持つ。",
        "example": "<main>\n  <section>…</section>\n</main>"
      },
      "html:tag:code": {
        "title": "<pre> / <code>（コード）",
        "desc": "<pre> は空白や改行をそのまま出す。<code> はコードの一部であることを示す。",
        "example": "<pre><code>const a = 1;</code></pre>"
      },
      "html:tag:b": {
        "title": "<strong> / <em>（強調）",
        "desc": "<strong> は強い強調（太字で出ることが多い）、<em> は軽い強調（斜体で出ることが多い）。",
        "example": "<p><strong>注意</strong>: 戻せません。</p>"
      },
      "html:tag:noscript": {
        "title": "<noscript>（JavaScript が動かないとき）",
        "desc": "JavaScript を切っているブラウザでだけ出す中身。",
        "example": "<noscript>JavaScript を有効にしてください。</noscript>"
      },
      "html:tag:template": {
        "title": "<template>（ひな形）",
        "desc": "画面には出さないひな形。JavaScript で複製して使う。",
        "example": "<template id=\"row\"><li></li></template>"
      },
      "html:tag:iframe": {
        "title": "<iframe>（ページの中のページ）",
        "desc": "ページの中に、別のページを埋め込んで出す。",
        "example": "<iframe src=\"/report.html\"></iframe>"
      },
      "html:tag:svg": {
        "title": "<svg>（図）",
        "desc": "線や図形で描く図（SVG）。拡大してもぼやけない。",
        "example": "<svg width=\"10\" height=\"10\"><circle cx=\"5\" cy=\"5\" r=\"4\" /></svg>"
      },
      "html:attr:lang": {
        "title": "lang（言語）",
        "desc": "中身の言語。ja は日本語、en は英語。読み上げや、ブラウザの翻訳の判断に使われる。",
        "example": "<html lang=\"ja\">"
      },
      "html:attr:charset": {
        "title": "charset（文字コード）",
        "desc": "このファイルの文字コード（文字を数字で表すときの決まり）。今はほぼ UTF-8。違うと日本語が文字化けする。",
        "example": "<meta charset=\"UTF-8\" />"
      },
      "html:attr:name": {
        "title": "name（名前）",
        "desc": "<meta> では設定の名前（viewport・robots など）、入力欄では送るときの項目の名前。",
        "example": "<meta name=\"robots\" content=\"noindex, nofollow\" />",
        "note": "name=\"viewport\" はスマホでの表示の幅、name=\"robots\" は検索サイトへの指示（noindex は検索結果に載せない、nofollow はリンク先をたどらない）。"
      },
      "html:attr:content": {
        "title": "content（値）",
        "desc": "<meta> の name で決めた設定の値。",
        "example": "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />",
        "note": "width=device-width は「画面の幅を端末の幅に合わせる」、initial-scale=1.0 は「最初は拡大しない」。"
      },
      "html:attr:rel": {
        "title": "rel（つながりの種類）",
        "desc": "<link> で、ほかのファイルとのつながりの種類。icon はタブのアイコン、apple-touch-icon は iPhone でホーム画面に置いたときのアイコン、stylesheet は CSS。",
        "example": "<link rel=\"icon\" href=\"/favicon.ico\" />"
      },
      "html:attr:href": {
        "title": "href（行き先・ファイルの場所）",
        "desc": "リンクの行き先や、読み込むファイルの場所。/ で始まるのはサイトのいちばん上からの場所。",
        "example": "<a href=\"/clients\">一覧</a>\n<link rel=\"icon\" href=\"/favicon.ico\" />"
      },
      "html:attr:src": {
        "title": "src（読み込むファイル）",
        "desc": "読み込むファイル（スクリプト・画像など）の場所。",
        "example": "<script type=\"module\" src=\"/src/main.tsx\"></script>",
        "note": "開発中は Vite が .tsx をその場で JavaScript に変えて渡す。ビルドすると、まとめた .js のファイル名に書き換わる。"
      },
      "html:attr:type": {
        "title": "type（種類）",
        "desc": "<script> では読み込み方（module は import / export を使える形）、<input> では入力欄の種類、<button> ではボタンの種類（button・submit）。",
        "example": "<script type=\"module\" src=\"/src/main.tsx\"></script>"
      },
      "html:attr:id": {
        "title": "id（目印の名前）",
        "desc": "そのタグに付ける、ページの中で 1 つだけの名前。JavaScript や CSS から、この名前で指せる。",
        "example": "<div id=\"root\"></div>\n// JavaScript から: document.getElementById(\"root\")",
        "note": "React の画面は、ふつう id=\"root\" の <div> の中に描かれる（main.tsx で指定している）。"
      },
      "html:attr:class": {
        "title": "class（見た目の分類）",
        "desc": "CSS の見た目を当てるための分類の名前。空白で区切っていくつでも付けられる。",
        "example": "<div class=\"card wide\">…</div>",
        "note": "JSX（React）では className と書く。"
      },
      "html:attr:style": {
        "title": "style（その場の見た目）",
        "desc": "そのタグだけに当てる CSS を直接書く。",
        "example": "<p style=\"color: red\">注意</p>"
      },
      "html:attr:alt": {
        "title": "alt（画像の説明）",
        "desc": "画像が出ないときや、読み上げのときに使う説明の文。",
        "example": "<img src=\"/logo.png\" alt=\"ロゴ\" />"
      },
      "html:attr:title": {
        "title": "title（補足）",
        "desc": "マウスを置いたときに出る補足の文。",
        "example": "<button title=\"保存する\">💾</button>"
      },
      "html:attr:sizes": {
        "title": "sizes（アイコンの大きさ）",
        "desc": "<link rel=\"icon\"> で、ファイルに入っているアイコンの大きさ。空白で区切っていくつでも書ける。",
        "example": "<link rel=\"icon\" href=\"/favicon.ico\" sizes=\"16x16 32x32 48x48\" />"
      },
      "html:attr:async": {
        "title": "defer / async（読み込みのタイミング）",
        "desc": "<script> の読み込みのタイミング。defer はページを読み終えてから順に動かし、async は読み込めたものから動かす。type=\"module\" は defer と同じ動きになる。",
        "example": "<script defer src=\"/app.js\"></script>"
      },
      "html:attr:hidden": {
        "title": "hidden（隠す）",
        "desc": "そのタグを画面に出さない。",
        "example": "<div hidden>…</div>"
      },
      "html:attr:disabled": {
        "title": "disabled（押せなくする）",
        "desc": "ボタンや入力欄を、押せない・入力できない状態にする。値は書かなくてよい。",
        "example": "<button disabled>保存</button>"
      },
      "html:attr:target": {
        "title": "target（開き方）",
        "desc": "リンクの開き方。_blank は新しいタブで開く。",
        "example": "<a href=\"https://…\" target=\"_blank\">外のページ</a>"
      },
      "html:attr:role": {
        "title": "role（役割）",
        "desc": "読み上げソフトなどに、そのタグの役割を伝える。",
        "example": "<div role=\"button\">…</div>"
      },
      "html:attr:for": {
        "title": "for（つながる入力欄）",
        "desc": "<label> がどの入力欄の名前かを、その入力欄の id で書く。",
        "example": "<label for=\"q\">検索語</label><input id=\"q\" />"
      },
      "html:attr:data": {
        "title": "data-〜（自由な目印）",
        "desc": "data- で始まる名前は、自分で決めてよい属性。JavaScript から値を読む目印に使う。",
        "example": "<button data-id=\"12\">削除</button>\n// JavaScript から: button.dataset.id"
      },
      "html:attr:aria": {
        "title": "aria-〜（読み上げ向けの情報）",
        "desc": "aria- で始まる属性は、読み上げソフトなどに伝える情報（名前・状態・説明している見出しなど）。画面の見た目は変わらない。",
        "example": "<section aria-labelledby=\"summary-title\">\n  <h2 id=\"summary-title\">要約</h2>\n</section>"
      },
      "html:attr:on": {
        "title": "on〜（押したときなどの処理）",
        "desc": "onclick などの on で始まる属性に、そのとき動かす JavaScript を書く。今はふつう JavaScript の側で addEventListener を使う。",
        "example": "<button onclick=\"save()\">保存</button>"
      },
      "html:attr:any": {
        "title": "属性",
        "desc": "タグに付ける設定。名前=\"値\" の形で、タグの名前の後ろに空白で区切って並べる。",
        "example": "<link rel=\"icon\" href=\"/favicon.ico\" />\n<!-- rel と href が属性。= の右の \" \" の中が値 -->"
      }
    }
  },
  {
    "lang": "pkg",
    "label": "renovate.json",
    "entries": {
      "renovate:extends": {
        "title": "extends（Renovate）",
        "desc": "あらかじめ用意された設定（プリセット）を引き継ぐ。config:recommended は Renovate のおすすめの設定。",
        "example": "\"extends\": [\"config:recommended\"]"
      },
      "renovate:schedule": {
        "title": "schedule（Renovate）",
        "desc": "更新の MR を作る時間帯。この時間の外では MR を作らない。",
        "example": "\"schedule\": [\"before 9am on monday\"]"
      },
      "renovate:timezone": {
        "title": "timezone（Renovate）",
        "desc": "schedule の時刻を、どの時間帯（タイムゾーン）で数えるか。",
        "example": "\"timezone\": \"Asia/Tokyo\""
      },
      "renovate:labels": {
        "title": "labels（Renovate）",
        "desc": "Renovate が作る MR に付けるラベル。",
        "example": "\"labels\": [\"dependencies\"]"
      },
      "renovate:prHourlyLimit": {
        "title": "prHourlyLimit（Renovate）",
        "desc": "1 時間に作る MR の数の上限。0 は上限なし。",
        "example": "\"prHourlyLimit\": 5"
      },
      "renovate:packageRules": {
        "title": "packageRules（Renovate）",
        "desc": "パッケージごとの決まりの一覧。match〜 で当てはまるパッケージを選び、そのほかのキーで動きを変える（まとめる・止める・待つなど）。上から順に当てはめ、後ろの決まりが前を上書きする。",
        "example": "\"packageRules\": [\n  {\n    \"matchPackageNames\": [\"react\", \"react-dom\"],\n    \"groupName\": \"react\"     // 2 つを 1 つの MR にまとめる\n  }\n]",
        "note": "JSON のファイルには、ふつう // のコメントを書けない。ここの // は説明のために足したもの。"
      },
      "renovate:matchPackageNames": {
        "title": "matchPackageNames（Renovate）",
        "desc": "この決まりを当てはめるパッケージの名前。/…/ で囲むと正規表現になる。",
        "example": "\"matchPackageNames\": [\"/^@types\\//\"]"
      },
      "renovate:matchDepTypes": {
        "title": "matchDepTypes（Renovate）",
        "desc": "この決まりを当てはめる依存の種類（dependencies・devDependencies など）。",
        "example": "\"matchDepTypes\": [\"devDependencies\"]"
      },
      "renovate:matchUpdateTypes": {
        "title": "matchUpdateTypes（Renovate）",
        "desc": "この決まりを当てはめる更新の種類。major は大きな変更（壊れるかもしれない）、minor は機能の追加、patch は修正。",
        "example": "\"matchUpdateTypes\": [\"minor\", \"patch\"]"
      },
      "renovate:groupName": {
        "title": "groupName（Renovate）",
        "desc": "当てはまったパッケージの更新を、1 つの MR にまとめるときの名前。",
        "example": "\"groupName\": \"vitest\""
      },
      "renovate:enabled": {
        "title": "enabled（Renovate）",
        "desc": "false にすると、当てはまったパッケージの更新の MR を作らない。",
        "example": "\"enabled\": false"
      },
      "renovate:minimumReleaseAge": {
        "title": "minimumReleaseAge（Renovate）",
        "desc": "公開されてから、この期間がたった版だけを使う。公開直後の版に混ざっているかもしれない問題（壊れた版や悪意のある版）を避けるため。",
        "why": "サプライチェーン攻撃（ライブラリに悪いコードを混ぜる攻撃）への対策。",
        "example": "\"minimumReleaseAge\": \"7 days\""
      },
      "renovate:ignoreDeps": {
        "title": "ignoreDeps（Renovate）",
        "desc": "更新しないパッケージの名前の一覧。",
        "example": "\"ignoreDeps\": [\"node\"]"
      },
      "renovate:lockFileMaintenance": {
        "title": "lockFileMaintenance（Renovate）",
        "desc": "ロックファイル（pnpm-lock.yaml）を定期的に作り直して、間接的な依存も新しくする MR を作る。",
        "example": "\"lockFileMaintenance\": { \"enabled\": true }"
      },
      "renovate:customManagers": {
        "title": "customManagers（Renovate）",
        "desc": "Renovate が自分では見つけられないバージョンの書き方（Dockerfile の中の ARG など）を、正規表現で見つけて更新する決まり。",
        "example": "\"customManagers\": [{\n  \"customType\": \"regex\",\n  \"managerFilePatterns\": [\"/Dockerfile$/\"],\n  \"matchStrings\": [\"ARG NODE_VERSION=(?<currentValue>.*)\"],\n  \"datasourceTemplate\": \"node-version\",\n  \"depNameTemplate\": \"node\"\n}]"
      },
      "renovate:customType": {
        "title": "customType（Renovate）",
        "desc": "customManagers の種類。regex は正規表現で見つける。",
        "example": "\"customType\": \"regex\""
      },
      "renovate:managerFilePatterns": {
        "title": "managerFilePatterns（Renovate）",
        "desc": "この決まりで調べるファイルのパターン。",
        "example": "\"managerFilePatterns\": [\"/(^|/)Dockerfile$/\"]"
      },
      "renovate:matchStrings": {
        "title": "matchStrings（Renovate）",
        "desc": "バージョンが書いてある場所を見つける正規表現。(?<currentValue>…) の部分が今のバージョンとして読まれ、更新するときに書き換えられる。",
        "example": "\"matchStrings\": [\"ARG PNPM_VERSION=(?<currentValue>\\\\S+)\"]"
      },
      "renovate:datasourceTemplate": {
        "title": "datasourceTemplate（Renovate）",
        "desc": "新しいバージョンを、どこに調べに行くか（npm・docker・github-releases など）。",
        "example": "\"datasourceTemplate\": \"npm\""
      },
      "renovate:depNameTemplate": {
        "title": "depNameTemplate（Renovate）",
        "desc": "調べるパッケージの名前。",
        "example": "\"depNameTemplate\": \"pnpm\""
      },
      "renovate:internalChecksFilter": {
        "title": "internalChecksFilter（Renovate）",
        "desc": "minimumReleaseAge などの条件を満たさない版を、どう扱うか。strict にすると、条件を満たすまで MR を作らない。",
        "example": "\"internalChecksFilter\": \"strict\""
      },
      "renovate:description": {
        "title": "description",
        "desc": "その決まりの説明の文。動きには影響しない。",
        "example": "\"description\": \"React はまとめて更新する\""
      }
    }
  },
  {
    "lang": "pkg",
    "label": "biome.jsonc",
    "entries": {
      "biome:$schema": {
        "title": "$schema",
        "desc": "この設定ファイルの形を決めた JSON Schema の場所。エディタが、書けるキーの候補や間違いを教えてくれるようになる。",
        "example": "\"$schema\": \"https://biomejs.dev/schemas/2.0.0/schema.json\""
      },
      "biome:vcs": {
        "title": "vcs（Biome）",
        "desc": "git との連携。useIgnoreFile を true にすると、.gitignore に書いたファイルを対象から外す。",
        "example": "\"vcs\": { \"enabled\": true, \"clientKind\": \"git\", \"useIgnoreFile\": true }"
      },
      "biome:files": {
        "title": "files（Biome）",
        "desc": "Biome が対象にするファイル。includes に書いたものだけが対象になる（! で始めると外す）。",
        "example": "\"files\": { \"includes\": [\"app/**\", \"!**/routeTree.gen.ts\"] }"
      },
      "biome:includes": {
        "title": "includes（Biome）",
        "desc": "対象にするファイルのパターン。! で始めると対象から外す。overrides の中では、その決まりを当てはめるファイル。",
        "example": "\"includes\": [\"app/web/**\"]"
      },
      "biome:formatter": {
        "title": "formatter（Biome）",
        "desc": "コードの見た目（字下げ・1 行の長さ・引用符など）をそろえる設定。pnpm lint:fix で直る。",
        "example": "\"formatter\": { \"indentStyle\": \"space\", \"lineWidth\": 120 }"
      },
      "biome:indentStyle": {
        "title": "indentStyle（Biome）",
        "desc": "字下げに空白（space）とタブ（tab）のどちらを使うか。",
        "example": "\"indentStyle\": \"space\""
      },
      "biome:lineWidth": {
        "title": "lineWidth（Biome）",
        "desc": "1 行の長さの上限（文字数）。これを超えると、フォーマッターが行を折り返す。",
        "example": "\"lineWidth\": 120"
      },
      "biome:linter": {
        "title": "linter（Biome）",
        "desc": "バグになりやすい書き方や、決まりに合わない書き方を見つける設定（lint）。rules で、どの決まりを使うかを選ぶ。",
        "example": "\"linter\": { \"enabled\": true, \"rules\": { \"recommended\": true } }"
      },
      "biome:rules": {
        "title": "rules（Biome）",
        "desc": "lint の決まりの一覧。style・nursery などのグループごとに、決まりの名前と、その強さ（level）を書く。",
        "example": "\"rules\": {\n  \"recommended\": true,\n  \"style\": { \"noRestrictedImports\": \"error\" }\n}"
      },
      "biome:style": {
        "title": "style（Biome）",
        "desc": "書き方のそろえ方に関する決まりのグループ。",
        "example": "\"style\": { \"useConsistentTypeDefinitions\": \"error\" }"
      },
      "biome:nursery": {
        "title": "nursery（Biome）",
        "desc": "まだ試している段階の新しい決まりのグループ。",
        "example": "\"nursery\": { \"useConsistentFunctionStyle\": \"error\" }"
      },
      "biome:level": {
        "title": "level（Biome）",
        "desc": "決まりの強さ。error は CI で失敗にする、warn は警告だけ、off は使わない。",
        "example": "\"level\": \"error\""
      },
      "biome:options": {
        "title": "options（Biome）",
        "desc": "その決まりの細かい設定。",
        "example": "\"options\": { \"patterns\": [...] }"
      },
      "biome:noRestrictedImports": {
        "title": "noRestrictedImports（Biome）",
        "desc": "import してはいけないもの（パス・パッケージ）を決める決まり。",
        "why": "違反すると pnpm lint がエラーになる。",
        "example": "\"noRestrictedImports\": {\n  \"level\": \"error\",\n  \"options\": { \"patterns\": [{ \"group\": [\"**/db/**\"], \"message\": \"routes から db を直接使わない\" }] }\n}"
      },
      "biome:patterns": {
        "title": "patterns（Biome）",
        "desc": "noRestrictedImports で止める import のパターンの一覧。group に止めるパス、message にエラーのときに出す説明を書く。",
        "example": "\"patterns\": [{ \"group\": [\"**/infrastructures/**\"], \"message\": \"…\" }]"
      },
      "biome:group": {
        "title": "group（Biome）",
        "desc": "止める import のパスのパターン。",
        "example": "\"group\": [\"**/db/**\", \"!**/db/schema\"]"
      },
      "biome:message": {
        "title": "message（Biome）",
        "desc": "決まりに違反したときに出す説明の文。",
        "example": "\"message\": \"services から routes を import しない\""
      },
      "biome:overrides": {
        "title": "overrides（Biome）",
        "desc": "一部のファイルだけ、設定を変える。includes に当てはめるファイル、そのほかのキーに変える設定を書く。",
        "example": "\"overrides\": [{\n  \"includes\": [\"app/api/src/routes/**\"],\n  \"linter\": { \"rules\": { … } }\n}]"
      },
      "biome:css": {
        "title": "css（Biome）",
        "desc": "CSS ファイルの扱いの設定。parser で Tailwind などの書き方を読めるようにする。",
        "example": "\"css\": { \"parser\": { \"tailwindDirectives\": true } }"
      },
      "biome:parser": {
        "title": "parser（Biome）",
        "desc": "ファイルの読み方の設定。",
        "example": "\"parser\": { \"tailwindDirectives\": true }"
      },
      "biome:useConsistentFunctionStyle": {
        "title": "useConsistentFunctionStyle（Biome）",
        "desc": "関数の書き方（function か、アロー関数か）をそろえる決まり。",
        "example": "\"useConsistentFunctionStyle\": \"error\""
      },
      "biome:useConsistentTypeDefinitions": {
        "title": "useConsistentTypeDefinitions（Biome）",
        "desc": "オブジェクトの型を type と interface のどちらで書くかをそろえる決まり。",
        "example": "\"useConsistentTypeDefinitions\": { \"level\": \"error\", \"options\": { \"style\": \"type\" } }"
      },
      "biome:useReactFunctionComponentDefinition": {
        "title": "useReactFunctionComponentDefinition（Biome）",
        "desc": "React のコンポーネントの書き方（function か、アロー関数か）をそろえる決まり。",
        "example": "\"useReactFunctionComponentDefinition\": \"error\""
      },
      "biome:preset": {
        "title": "preset（Biome）",
        "desc": "あらかじめ用意された決まりの組み合わせ。",
        "example": "\"preset\": \"…\""
      }
    }
  },
  {
    "lang": "pkg",
    "label": "devcontainer.json",
    "entries": {
      "devcontainer:name": {
        "title": "name（Dev Containers）",
        "desc": "VSCode に出る、このコンテナの名前。",
        "example": "\"name\": \"claude\""
      },
      "devcontainer:dockerComposeFile": {
        "title": "dockerComposeFile（Dev Containers）",
        "desc": "コンテナを起動するのに使う compose のファイル。",
        "example": "\"dockerComposeFile\": \"compose.yaml\""
      },
      "devcontainer:service": {
        "title": "service（Dev Containers）",
        "desc": "compose のサービスのうち、VSCode がつなぐもの。",
        "example": "\"service\": \"claude\""
      },
      "devcontainer:workspaceFolder": {
        "title": "workspaceFolder（Dev Containers）",
        "desc": "コンテナの中で、VSCode が開くフォルダ。",
        "example": "\"workspaceFolder\": \"/workspace\""
      },
      "devcontainer:initializeCommand": {
        "title": "initializeCommand（Dev Containers）",
        "desc": "コンテナを作る前に、ホスト（手元の Mac）で動かすコマンド。",
        "example": "\"initializeCommand\": \"sh .devcontainer/init.sh\""
      },
      "devcontainer:overrideCommand": {
        "title": "overrideCommand（Dev Containers）",
        "desc": "true にすると、コンテナの起動のコマンドを、VSCode が「待つだけ」のコマンドに置き換える。false なら、イメージや compose のコマンドのまま。",
        "example": "\"overrideCommand\": false"
      },
      "devcontainer:shutdownAction": {
        "title": "shutdownAction（Dev Containers）",
        "desc": "VSCode を閉じたときに、コンテナをどうするか。stopCompose は compose のコンテナを止める、none は止めない。",
        "example": "\"shutdownAction\": \"stopCompose\""
      },
      "devcontainer:remoteUser": {
        "title": "remoteUser（Dev Containers）",
        "desc": "VSCode がコンテナの中で使うユーザー。",
        "example": "\"remoteUser\": \"node\""
      },
      "devcontainer:updateRemoteUserUID": {
        "title": "updateRemoteUserUID（Dev Containers）",
        "desc": "true にすると、コンテナの中のユーザーの番号（UID）を、ホストのユーザーに合わせる。ファイルの持ち主がずれないようにするため。",
        "example": "\"updateRemoteUserUID\": true"
      },
      "devcontainer:customizations": {
        "title": "customizations（Dev Containers）",
        "desc": "道具ごとの設定。vscode の中に、入れる拡張や VSCode の設定を書く。",
        "example": "\"customizations\": { \"vscode\": { \"extensions\": [\"anthropic.claude-code\"] } }"
      },
      "devcontainer:vscode": {
        "title": "vscode（Dev Containers）",
        "desc": "VSCode 向けの設定。extensions に自動で入れる拡張、settings にコンテナの中での VSCode の設定を書く。",
        "example": "\"vscode\": { \"extensions\": [...], \"settings\": {...} }"
      },
      "devcontainer:extensions": {
        "title": "extensions（Dev Containers）",
        "desc": "コンテナを開いたときに自動で入れる VSCode の拡張の一覧（発行者.名前）。",
        "example": "\"extensions\": [\"anthropic.claude-code\"]"
      },
      "devcontainer:settings": {
        "title": "settings（Dev Containers）",
        "desc": "コンテナの中で使う VSCode の設定。",
        "example": "\"settings\": { \"remote.autoForwardPorts\": false }"
      },
      "devcontainer:remote.autoForwardPorts": {
        "title": "remote.autoForwardPorts（VSCode）",
        "desc": "コンテナの中で開いたポートを、VSCode が自動でホストに転送するか。",
        "example": "\"remote.autoForwardPorts\": false"
      }
    }
  },
  {
    "lang": "pkg",
    "label": "launch.json",
    "entries": {
      "launch:version": {
        "title": "version（launch.json）",
        "desc": "この設定ファイルの形の版。0.2.0 と書く決まり。",
        "example": "\"version\": \"0.2.0\""
      },
      "launch:configurations": {
        "title": "configurations（launch.json）",
        "desc": "デバッグの起動の仕方の一覧。VSCode の「実行とデバッグ」の画面で、ここに書いたものを選んで始める。",
        "example": "\"configurations\": [{ \"type\": \"node\", \"request\": \"launch\", \"name\": \"api\" }]"
      },
      "launch:type": {
        "title": "type（launch.json）",
        "desc": "どのデバッガーを使うか。node は Node.js、chrome はブラウザ。",
        "example": "\"type\": \"node\""
      },
      "launch:request": {
        "title": "request（launch.json）",
        "desc": "launch はプログラムを起動してデバッグする、attach はもう動いているプログラムにつなぐ。",
        "example": "\"request\": \"attach\""
      },
      "launch:name": {
        "title": "name（launch.json）",
        "desc": "デバッグの画面に出る名前。",
        "example": "\"name\": \"api に接続\""
      },
      "launch:program": {
        "title": "program（launch.json）",
        "desc": "起動するプログラムのファイル。",
        "example": "\"program\": \"${workspaceFolder}/app/api/src/index.ts\""
      },
      "launch:args": {
        "title": "args（launch.json）",
        "desc": "プログラムに渡す引数。",
        "example": "\"args\": [\"--debug\"]"
      },
      "launch:cwd": {
        "title": "cwd（launch.json）",
        "desc": "プログラムを動かすフォルダ。",
        "example": "\"cwd\": \"${workspaceFolder}/app/api\""
      },
      "launch:port": {
        "title": "port（launch.json）",
        "desc": "attach でつなぐデバッガーのポート。Node.js を --inspect で起動すると 9229 で待つ。",
        "example": "\"port\": 9229"
      },
      "launch:address": {
        "title": "address（launch.json）",
        "desc": "attach でつなぐ相手のアドレス。",
        "example": "\"address\": \"localhost\""
      },
      "launch:localRoot": {
        "title": "localRoot / remoteRoot（launch.json）",
        "desc": "手元のフォルダ（localRoot）と、コンテナの中のフォルダ（remoteRoot）の対応。コンテナの中で動くプログラムを、手元のファイルでデバッグするために書く。",
        "example": "\"localRoot\": \"${workspaceFolder}/app/api\",\n\"remoteRoot\": \"/app\""
      },
      "launch:remoteRoot": {
        "title": "remoteRoot（launch.json）",
        "desc": "コンテナの中で動くプログラムのフォルダ。localRoot と対応させる。",
        "example": "\"remoteRoot\": \"/app\""
      },
      "launch:skipFiles": {
        "title": "skipFiles（launch.json）",
        "desc": "ステップ実行で中に入らないファイル。Node.js の内部（<node_internals>）などを飛ばす。",
        "example": "\"skipFiles\": [\"<node_internals>/**\"]"
      },
      "launch:restart": {
        "title": "restart（launch.json）",
        "desc": "true にすると、つないでいたプログラムが再起動したときに、自動でつなぎ直す。",
        "example": "\"restart\": true"
      },
      "launch:console": {
        "title": "console（launch.json）",
        "desc": "プログラムの出力をどこに出すか。integratedTerminal は VSCode のターミナル。",
        "example": "\"console\": \"integratedTerminal\""
      },
      "launch:compounds": {
        "title": "compounds（launch.json）",
        "desc": "複数のデバッグの設定を、まとめて同時に始める組み合わせ。",
        "example": "\"compounds\": [{ \"name\": \"api と web\", \"configurations\": [\"api\", \"web\"] }]"
      },
      "launch:stopAll": {
        "title": "stopAll（launch.json）",
        "desc": "true にすると、compounds の 1 つを止めたときに、ほかも全部止める。",
        "example": "\"stopAll\": true"
      },
      "launch:presentation": {
        "title": "presentation（launch.json）",
        "desc": "デバッグの画面での並び順やグループ。",
        "example": "\"presentation\": { \"group\": \"api\", \"order\": 1 }"
      },
      "launch:serverReadyAction": {
        "title": "serverReadyAction（launch.json）",
        "desc": "プログラムの出力に pattern の文字が出たら、action（ブラウザを開くなど）をする。uriFormat は開く URL の形。",
        "example": "\"serverReadyAction\": {\n  \"pattern\": \"Local: +(https?://\\\\S+)\",\n  \"uriFormat\": \"%s\",\n  \"action\": \"openExternally\"\n}"
      },
      "launch:pattern": {
        "title": "pattern（launch.json）",
        "desc": "serverReadyAction で待つ出力の正規表現。",
        "example": "\"pattern\": \"listening on (\\\\d+)\""
      },
      "launch:uriFormat": {
        "title": "uriFormat（launch.json）",
        "desc": "serverReadyAction で開く URL の形。%s に pattern で見つけた値が入る。",
        "example": "\"uriFormat\": \"http://localhost:%s\""
      },
      "launch:action": {
        "title": "action（launch.json）",
        "desc": "serverReadyAction でする動き。openExternally はブラウザで開く。",
        "example": "\"action\": \"openExternally\""
      }
    }
  },
  {
    "lang": "pkg",
    "label": "cdk.json",
    "entries": {
      "cdk:app": {
        "title": "app（cdk.json）",
        "desc": "cdk deploy などのときに、CDK のアプリ（インフラを定義したコード）を動かすコマンド。",
        "example": "\"app\": \"npx tsx bin/app.ts\""
      },
      "cdk:watch": {
        "title": "watch（cdk.json）",
        "desc": "cdk watch（ファイルの変更を見て自動でデプロイ）で見張るファイル。include に見るもの、exclude に見ないものを書く。",
        "example": "\"watch\": { \"include\": [\"**\"], \"exclude\": [\"node_modules\"] }"
      },
      "cdk:include": {
        "title": "include（cdk.json）",
        "desc": "watch で見張るファイルのパターン。",
        "example": "\"include\": [\"**\"]"
      },
      "cdk:context": {
        "title": "context（cdk.json）",
        "desc": "CDK の動きを変えるフラグや、アプリに渡す値。",
        "example": "\"context\": { \"@aws-cdk/core:...\": true }"
      }
    }
  },
  {
    "lang": "yaml",
    "label": "mise.toml",
    "entries": {
      "mise:tools": {
        "title": "[tools]（mise）",
        "desc": "そのプロジェクトで使う道具と、そのバージョン。mise install で、ここに書いた版が入り、このフォルダの中ではその版が使われる。",
        "why": "人によって Node.js などの版が違うと、動きが変わることがあるので、版をそろえる。",
        "example": "[tools]\nnode = \"24.11.1\"\npnpm = \"11.28.6\""
      },
      "mise:node": {
        "title": "node（mise）",
        "desc": "使う Node.js（JavaScript をサーバーや手元で動かすためのもの）のバージョン。",
        "example": "node = \"24.11.1\""
      },
      "mise:pnpm": {
        "title": "pnpm（mise）",
        "desc": "使う pnpm（パッケージマネージャー。ライブラリを入れたり、スクリプトを動かしたりする）のバージョン。package.json の packageManager と同じ版にする。",
        "example": "pnpm = \"11.28.6\""
      },
      "mise:gitleaks": {
        "title": "gitleaks（mise）",
        "desc": "使う gitleaks（パスワードなどの秘密の情報が、コミットに混ざっていないかを調べる道具）のバージョン。",
        "example": "gitleaks = \"8.21.0\""
      }
    }
  }
];

/** HTML のタグ・属性の名前 → 早見表の項目の名前（同じ説明を使うもの） */
export const HTML_ALIAS: Record<string, string> = {
  "html:tag:h1": "html:tag:h6",
  "html:tag:ul": "html:tag:li",
  "html:tag:table": "html:tag:tbody",
  "html:tag:input": "html:tag:option",
  "html:tag:section": "html:tag:aside",
  "html:tag:pre": "html:tag:code",
  "html:tag:strong": "html:tag:b",
  "html:tag:h2": "html:tag:h6",
  "html:tag:h3": "html:tag:h6",
  "html:tag:h4": "html:tag:h6",
  "html:tag:h5": "html:tag:h6",
  "html:tag:ol": "html:tag:li",
  "html:tag:tr": "html:tag:tbody",
  "html:tag:td": "html:tag:tbody",
  "html:tag:th": "html:tag:tbody",
  "html:tag:thead": "html:tag:tbody",
  "html:tag:header": "html:tag:aside",
  "html:tag:footer": "html:tag:aside",
  "html:tag:main": "html:tag:aside",
  "html:tag:nav": "html:tag:aside",
  "html:tag:article": "html:tag:aside",
  "html:tag:em": "html:tag:b",
  "html:tag:textarea": "html:tag:option",
  "html:tag:select": "html:tag:option",
  "html:attr:defer": "html:attr:async"
};
