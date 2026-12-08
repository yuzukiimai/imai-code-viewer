// 秘匿情報らしいファイル。ファイルの一覧に出さず、claude にも読ませない。
// git の管理外のフォルダも開けるので、「git に入っていないから安全」には頼らない。

const SECRET_NAME = [
  /^\.env(\..*)?$/,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /^\.(npmrc|netrc|pypirc|git-credentials)$/,
  /credentials/i,
  /secrets?\.(json|ya?ml|toml)$/i,
];

/** `.env.example` のような、見本のファイルは秘匿情報ではない */
const SAMPLE = /\.(example|sample|template)$/i;

export function isSecretPath(relPath: string): boolean {
  const name = relPath.split("/").at(-1) ?? "";
  if (SAMPLE.test(name)) return false;
  return SECRET_NAME.some((re) => re.test(name));
}

/**
 * claude の --disallowedTools に渡す、読ませない場所。
 * 決まりの書き方: 「//」で始めると絶対パス、「~/」はホーム、「/」1 つだと絶対パスにならない（設定のファイルからの場所になる）。
 * 保存データの場所は、質問・メモなどの記録（projects/ と *.json）だけを読ませない。
 * worktrees/ は取り出したブランチ・PR/MR のコードで、claude が読むフォルダそのものなので、読ませないと答えられない。
 */
export function denyReadRules(dataHome: string): string[] {
  const abs = `/${dataHome.replace(/\\/g, "/").replace(/^\/*/, "/")}`;
  return [
    "**/.env*",
    "**/*.pem",
    "**/*.key",
    "**/id_rsa*",
    "**/id_ed25519*",
    "**/.npmrc",
    "**/.netrc",
    "**/.git-credentials",
    "**/*credentials*",
    "~/.ssh/**",
    "~/.aws/**",
    "~/.config/**",
    "~/.docker/**",
    "~/.claude.json",
    "~/.*_history",
    `${abs}/projects/**`,
    `${abs}/*.json`,
  ].map((g) => `Read(${g})`);
}
