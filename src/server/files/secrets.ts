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
 * .gitignore で外したファイルに、足して当てる決まり。
 * 外したファイルには、名前が決まっていない秘匿情報（手元だけの設定・鍵の置き場所など）が入りやすいので、広めに隠す。
 */
const IGNORED_SECRET_NAME = [/\.env(rc)?(\.|$)/i, /\.tfstate(\.|$)/i, /\.tfvars(\.json)?$/i, /_history$/i, /^id_[a-z0-9]+$/i];
/** 名前にこの言葉があれば隠す。ただし、ビルドしたコード（tokenizer.js・password-reset.html など）は隠さない */
const SECRET_WORD = /secret|credential|passwd|password|token/i;
const CODE_NAME = /\.([cm]?[jt]sx?|css|html?|map|py|go|rs|java|class|md)$/i;
const SECRET_DIR = /^(\.ssh|\.aws|\.gnupg|\.kube|\.docker|secrets?)$/i;

export function isIgnoredSecretPath(relPath: string): boolean {
  const parts = relPath.split("/");
  const name = parts.pop() ?? "";
  if (parts.some((d) => SECRET_DIR.test(d))) return true;
  if (isSecretPath(relPath) || isSecretPath(relPath.toLowerCase())) return true;
  if (SAMPLE.test(name)) return false;
  return IGNORED_SECRET_NAME.some((re) => re.test(name)) || (SECRET_WORD.test(name) && !CODE_NAME.test(name));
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
