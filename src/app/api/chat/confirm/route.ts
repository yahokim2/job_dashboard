import { NextRequest, NextResponse } from "next/server";
import { callAgent, isAgentMode } from "@/lib/agent";

// 상태 변경 확인/취소 → Agent의 /chat/confirm으로 전달해 멈춰 있던 그래프를 재개
// 요청 {thread_id, approved} → 응답은 /api/chat과 같은 형식 (다시 pending_action이 올 수도 있음)
export async function POST(request: NextRequest) {
  if (!isAgentMode()) {
    return NextResponse.json({ error: "rag 모드에서는 상태 변경 기능이 없습니다." }, { status: 400 });
  }

  let threadId: unknown;
  let approved: unknown;
  try {
    ({ thread_id: threadId, approved } = (await request.json()) as {
      thread_id?: unknown;
      approved?: unknown;
    });
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (typeof threadId !== "string" || !threadId || typeof approved !== "boolean") {
    return NextResponse.json({ error: "thread_id와 approved(true/false)가 필요합니다." }, { status: 400 });
  }

  return callAgent("/chat/confirm", { thread_id: threadId, approved });
}
