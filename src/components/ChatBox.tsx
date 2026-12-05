"use client";

import { useState } from "react";
import { STATUS_LABEL } from "@/lib/status";

type Source = { id: number; title: string | null; detail_url: string | null };
type ToolCall = { name: string; args?: Record<string, unknown> };
// Agent가 상태 변경 직전에 멈추고 돌려준 확인 요청 (agent/api.py PendingAction)
type PendingAction = { id: number; title: string | null; current_status: string; new_status: string };
type ChatMessage = {
  role: "user" | "assistant";
  text: string;
  sources?: Source[];
  toolCalls?: ToolCall[];
  pendingAction?: PendingAction; // 있으면 이 메시지가 확인 질문
  decision?: "approved" | "cancelled"; // 확인 질문에 사용자가 고른 답 (버튼 대신 표시)
};
type ChatResponse = {
  answer?: string;
  error?: string;
  thread_id?: string;
  sources?: Source[];
  tool_calls?: ToolCall[];
  pending_action?: PendingAction | null;
};

// Agent 도구 이름 → 화면 표시용 한글 이름 (매핑에 없으면 원래 이름 표시)
const TOOL_LABELS: Record<string, string> = {
  search_postings: "의미 검색",
  filter_postings: "조건 조회",
  get_posting_detail: "상세 조회",
  update_posting_status: "상태 변경",
};

// 마지막 글자 받침에 맞춰 조사 선택 (한글이 아니면 "을(를)"처럼 둘 다 표시)
function josa(word: string, withBatchim: string, without: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${withBatchim}(${without})`;
  const jong = code % 28;
  // "으로/로"는 ㄹ 받침(8)도 "로"
  if (withBatchim === "으로" && jong === 8) return without;
  return jong ? withBatchim : without;
}

function confirmText(a: PendingAction): string {
  const title = a.title ?? "(제목 없음)";
  const label = STATUS_LABEL[a.new_status] ?? a.new_status;
  const current = STATUS_LABEL[a.current_status] ?? a.current_status;
  return (
    `공고 #${a.id} ${title}${josa(title, "을", "를")} '${label}'${josa(label, "으로", "로")} 바꿀까요?\n` +
    `(현재 상태: ${current})`
  );
}

function toMessage(data: ChatResponse): ChatMessage {
  const pending = data.pending_action ?? undefined;
  return {
    role: "assistant",
    text: pending ? confirmText(pending) : data.answer ?? data.error ?? "오류가 발생했습니다.",
    sources: pending ? undefined : data.sources,
    toolCalls: data.tool_calls,
    pendingAction: pending,
  };
}

type Props = {
  // 상태 변경을 승인해 실행된 뒤 호출 → 대시보드가 공고 목록을 다시 불러옴
  onStatusChanged?: () => void;
};

export default function ChatBox({ onStatusChanged }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  // Agent가 발급한 대화 id. 다음 요청에 같이 보내서 이전 대화를 이어감 (rag 모드에선 항상 없음)
  const [threadId, setThreadId] = useState<string | null>(null);
  // 확인을 기다리는 상태 변경. 있는 동안은 새 질문을 막음 (Agent도 409로 거부함)
  const [pending, setPending] = useState<PendingAction | null>(null);

  function handleNewChat() {
    if (loading) return;
    setMessages([]);
    setThreadId(null);
    setPending(null); // 새 thread로 넘어가므로 이전 대화의 확인 요청은 버림 (실행되지 않음)
  }

  async function handleConfirm(approved: boolean) {
    if (!pending || !threadId || loading) return;
    setLoading(true);
    // 확인 질문 메시지의 버튼을 사용자가 고른 답으로 바꿈
    setMessages((prev) =>
      prev.map((m) =>
        m.pendingAction === pending ? { ...m, decision: approved ? "approved" : "cancelled" } : m
      )
    );

    try {
      const res = await fetch("/api/chat/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: threadId, approved }),
      });
      const data: ChatResponse = await res.json();
      // 409(대기 중인 작업 없음, 예: Agent 재시작)·오류면 확인 상태를 풀어 다시 질문할 수 있게 함
      setPending(res.ok ? data.pending_action ?? null : null);
      setMessages((prev) => [...prev, toMessage(data)]);
      if (res.ok && approved) onStatusChanged?.();
    } catch {
      setMessages((prev) => [...prev, { role: "assistant", text: "요청 중 오류가 발생했습니다." }]);
    } finally {
      setLoading(false);
    }
  }

  async function handleSend() {
    const question = input.trim();
    if (!question || loading || pending) return;

    setMessages((prev) => [...prev, { role: "user", text: question }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, thread_id: threadId }),
      });
      const data: ChatResponse = await res.json();
      if (res.ok && data.thread_id) setThreadId(data.thread_id);
      if (res.ok) setPending(data.pending_action ?? null);
      setMessages((prev) => [...prev, toMessage(data)]);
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
            {m.pendingAction && (
              <div className="mt-1 flex gap-2 text-xs">
                {m.decision ? (
                  <span className="text-gray-500">
                    {m.decision === "approved" ? "확인함" : "취소함"}
                  </span>
                ) : m.pendingAction === pending ? (
                  <>
                    <button
                      onClick={() => handleConfirm(true)}
                      disabled={loading}
                      className="px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      확인
                    </button>
                    <button
                      onClick={() => handleConfirm(false)}
                      disabled={loading}
                      className="px-3 py-1 rounded border bg-white hover:bg-gray-100 disabled:opacity-50"
                    >
                      취소
                    </button>
                  </>
                ) : null}
              </div>
            )}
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
          disabled={pending !== null}
          placeholder={pending ? "위의 상태 변경을 확인하거나 취소해 주세요" : "예: 여의도 Java 프로젝트 있어? / 174번 관심으로 바꿔줘"}
          className="flex-1 border rounded px-3 py-2 text-sm"
        />
        <button
          onClick={handleSend}
          disabled={loading || pending !== null}
          className="px-4 py-2 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          전송
        </button>
      </div>
    </div>
  );
}
