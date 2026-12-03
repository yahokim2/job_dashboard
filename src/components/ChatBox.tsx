"use client";

import { useState } from "react";

type Source = { id: number; title: string | null; detail_url: string | null };
type ToolCall = { name: string; args?: Record<string, unknown> };
type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  sources?: Source[];
  toolCalls?: ToolCall[];
};

// Agent 도구 이름 → 화면 표시용 한글 이름 (매핑에 없으면 원래 이름 표시)
const TOOL_LABELS: Record<string, string> = {
  search_postings: "의미 검색",
  filter_postings: "조건 조회",
  get_posting_detail: "상세 조회",
};

export default function ChatBox() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  // Agent가 발급한 대화 id. 다음 요청에 같이 보내서 이전 대화를 이어감 (rag 모드에선 항상 없음)
  const [threadId, setThreadId] = useState<string | null>(null);

  function handleNewChat() {
    if (loading) return;
    setMessages([]);
    setThreadId(null);
  }

  async function handleSend() {
    const question = input.trim();
    if (!question || loading) return;

    setMessages((prev) => [...prev, { role: "user", text: question }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, thread_id: threadId }),
      });
      const data = await res.json();
      if (res.ok && data.thread_id) setThreadId(data.thread_id);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer ?? data.error ?? "오류가 발생했습니다.",
          sources: data.sources,
          toolCalls: data.tool_calls,
        },
      ]);
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", text: "요청 중 오류가 발생했습니다." }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="border rounded-lg p-4 mb-8 bg-gray-50">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">공고 QA 챗봇</h2>
        <button
          onClick={handleNewChat}
          disabled={loading || messages.length === 0}
          className="px-3 py-1 text-xs rounded border bg-white hover:bg-gray-100 disabled:opacity-50"
        >
          새 대화
        </button>
      </div>

      <div className="space-y-3 mb-3 max-h-96 overflow-y-auto">
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : "text-left"}>
            <div
              className={`inline-block px-3 py-2 rounded-lg text-sm max-w-[85%] whitespace-pre-wrap ${
                m.role === "user" ? "bg-blue-600 text-white" : "bg-white border"
              }`}
            >
              {m.text}
            </div>
            {m.toolCalls && m.toolCalls.length > 0 && (
              <div className="mt-1 text-xs text-gray-400">
                사용한 도구: {m.toolCalls.map((t) => TOOL_LABELS[t.name] ?? t.name).join(" → ")}
              </div>
            )}
            {m.sources && m.sources.length > 0 && (
              <div className="mt-1 text-xs text-gray-500 space-y-0.5">
                {m.sources.map((s) => {
                  const title = s.title ?? `공고 #${s.id}`;
                  return (
                    <div key={s.id}>
                      {s.detail_url ? (
                        <a href={s.detail_url} target="_blank" rel="noreferrer" className="underline">
                          {title}
                        </a>
                      ) : (
                        <span>{title}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {loading && <div className="text-sm text-gray-400">답변 생성 중...</div>}
      </div>

      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && handleSend()}
          placeholder="예: 여의도 Java 프로젝트 있어?"
          className="flex-1 border rounded px-3 py-2 text-sm"
        />
        <button
          onClick={handleSend}
          disabled={loading}
          className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          전송
        </button>
      </div>
    </div>
  );
}
