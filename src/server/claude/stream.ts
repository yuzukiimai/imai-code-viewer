// claude の --output-format stream-json の 1 行を読み、画面に出す途中経過と、最後の結果に分ける。

export type StreamResult = { result: string; session_id: string; is_error?: boolean };

export type StreamUpdate =
  | { kind: "reset" }
  | { kind: "text"; text: string }
  | { kind: "activity"; activity: string }
  | { kind: "result"; result: StreamResult }
  /** 使用量（usage.ts で覚える） */
  | { kind: "usage"; info: unknown };

type ToolUse = { type: "tool_use"; name: string; input?: Record<string, unknown> };

export function describeTool(tool: ToolUse, root: string): string {
  const rel = (p: unknown) => String(p ?? "").replace(`${root}/`, "");
  const input = tool.input ?? {};
  if (tool.name === "Read") return `${rel(input.file_path)} を読んでいます`;
  if (tool.name === "Grep") return `「${String(input.pattern ?? "")}」を検索しています`;
  if (tool.name === "Glob") return `${String(input.pattern ?? "")} に合うファイルを探しています`;
  return `${tool.name} を使っています`;
}

export function parseStreamLine(line: string, root: string): StreamUpdate | null {
  let j: any;
  try {
    j = JSON.parse(line);
  } catch {
    return null;
  }
  if (j.type === "stream_event") {
    const e = j.event;
    // 道具を使う前の前置きと、最後の回答は別のメッセージになる。新しいメッセージが始まったら途中経過を消す
    if (e?.type === "message_start") return { kind: "reset" };
    if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") return { kind: "text", text: String(e.delta.text) };
    return null;
  }
  if (j.type === "assistant") {
    const content: unknown[] = j.message?.content ?? [];
    const tool = content.findLast((c): c is ToolUse => (c as ToolUse)?.type === "tool_use");
    return tool ? { kind: "activity", activity: describeTool(tool, root) } : null;
  }
  if (j.type === "result") return { kind: "result", result: j as StreamResult };
  if (j.type === "rate_limit_event") return { kind: "usage", info: j.rate_limit_info };
  return null;
}
