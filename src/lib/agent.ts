import { NextResponse } from "next/server";

// Python LangGraph Agent 서버 호출 공용 함수 (/api/chat, /api/chat/confirm에서 사용)
// AGENT_URL: 컨테이너에선 http://agent:8000, 로컬 npm run dev에선 http://localhost:8000
const AGENT_TIMEOUT_MS = 60_000; // 도구를 여러 번 호출하면 오래 걸릴 수 있음

export async function callAgent(path: string, body: unknown): Promise<NextResponse> {
  const baseUrl = (process.env.AGENT_URL || "http://localhost:8000").replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (err) {
    // 연결 거부·DNS 실패·타임아웃 → Agent가 꺼져 있어도 대시보드는 살아 있고 챗봇만 502
    console.error("Agent 호출 실패:", err);
    return NextResponse.json(
      { error: "Agent 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요." },
      { status: 502 }
    );
  }

  if (res.status === 409) {
    // 확인 대기 중인데 새 질문을 보냄 / 대기 중인 작업이 없는데 확인을 보냄 → Agent 메시지를 그대로 전달
    const data = await res.json().catch(() => null);
    return NextResponse.json(
      { error: typeof data?.detail === "string" ? data.detail : "요청을 처리할 수 없는 상태입니다." },
      { status: 409 }
    );
  }

  if (!res.ok) {
    console.error(`Agent 응답 오류: ${res.status} ${await res.text().catch(() => "")}`);
    const status = res.status >= 500 ? 502 : res.status;
    return NextResponse.json({ error: "Agent가 답변을 생성하지 못했습니다." }, { status });
  }

  try {
    const data = await res.json(); // {answer, thread_id, sources, tool_calls, pending_action}
    return NextResponse.json({ ...data, mode: "agent" });
  } catch (err) {
    console.error("Agent 응답 JSON 파싱 실패:", err);
    return NextResponse.json({ error: "Agent 응답 형식이 올바르지 않습니다." }, { status: 502 });
  }
}

export function isAgentMode(): boolean {
  return process.env.CHAT_MODE !== "rag";
}
