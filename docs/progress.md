# 진행 기록 (대시보드)

전체 흐름(1~2-2단계: Agent 구현·서비스화)은 `../job_email_agent/docs/progress.md` 참고.

---

## 3단계: 대시보드 챗봇을 LangGraph Agent에 연결 (2026-12-03)

### 설계 요약
- `CHAT_MODE=agent|rag` (기본 agent, 알 수 없는 값도 agent)
  - agent: `${AGENT_URL}/chat`에 `{message, thread_id}` 전달, 응답(`answer, thread_id, sources, tool_calls`)을 그대로 반환 + `mode`
  - rag: 기존 고정 RAG 코드 유지 (Workflow vs Agent 비교 데모용)
- `AGENT_URL`: 컨테이너 `http://agent:8000`(compose에서 주입), 로컬 `npm run dev`는 `.env.local`의 `http://localhost:8000` (미설정 시 기본값도 동일)
- 오류: Agent 연결 실패·타임아웃(60초)·5xx → 502 + 일반 메시지. 빈 질문·잘못된 JSON → 400
- compose: `dashboard.depends_on.agent`는 `service_started` + `required: false` → 기동 순서용. agent가 죽어도 공고 목록은 뜨고 챗봇만 502

### 변경 파일
| 파일 | 내용 |
|---|---|
| `src/app/api/chat/route.ts` | `handleAgent()` 추가, 기존 RAG는 `handleRag()`로 이동, `POST`는 입력 검증 후 모드 분기 |
| `src/components/ChatBox.tsx` | `threadId` 상태 + "새 대화" 버튼, 답변 아래 "사용한 도구: 조건 조회 → 상세 조회"(한글 매핑), `detail_url` null 출처는 제목만 표시, 한글 IME 조합 중 Enter 중복 전송 방지 |
| `../job_email_agent/docker-compose.yml` | dashboard에 `CHAT_MODE`, `AGENT_URL`, `depends_on.agent` 추가 (Agent 저장소에서 별도 커밋) |
| `.env.local` (git 미추적) | `CHAT_MODE=agent`, `AGENT_URL=http://localhost:8000`, DB를 Docker DB(5433)로 변경 |

### 테스트 결과
curl (로컬 dev :3001 → Agent :8000, 컨테이너 :3000 → agent:8000)

| 테스트 | 결과 |
|---|---|
| "모집 중인 Java 공고 몇 개야?" → 같은 thread "그 중 첫 번째 공고 담당 업무는?" | thread_id 유지, `filter_postings` → `get_posting_detail(199)` |
| 컨테이너 "월 단가 높은 순 3개" → "그 중 두 번째 근무지는?" | 190·186·175, 후속은 도구 없이 186 수원 |
| 빈 메시지 / 잘못된 JSON | 400 / 400 |
| agent 컨테이너 정지 | 공고 목록 200, 챗봇 502 "Agent 서버에 연결할 수 없습니다…". dashboard 재시작해도 정상 기동 |
| 컨테이너 `CHAT_MODE=rag` "여의도 Java 프로젝트 있어?" | mode=rag, thread_id·tool_calls 없음, sources 5건. "검색된 5건 중 여의도 Java 없음"이라고 답함 (Agent는 조건 조회로 195번을 찾음 → 비교 데모 소재) |

브라우저 (Chrome, 컨테이너 :3000)
- "로보어드바이저 IRP 공고" → 사용한 도구: 의미 검색, 출처 id 36(detail_url null)은 링크 없이 제목만
- "모집 중인 Java 공고 중 첫 번째 것의 담당 업무는?" → 사용한 도구: 조건 조회 → 상세 조회, 출처 링크 표시
- 이어서 "그 공고 근무지는?" → 199번 근무지 답변 (대화 유지)
- "새 대화" 후 같은 질문 → "이전 대화 내용에 언급된 공고가 없다"고 답함 (thread 초기화)

### 테스트 중 발견한 것
- `.env.local`이 옛 Homebrew DB(5432, `deleted_at` 없음)를 가리켜 로컬 rag 모드가 500 → Docker DB(5433)로 변경. DB 설정을 바꾸면 pg Pool이 캐시돼 있어 dev 서버 재시작 필요
- `.env.local`의 `ANTHROPIC_API_KEY`가 무효(401) → 로컬 rag 모드는 아직 실패. 컨테이너는 Agent 저장소 `.env` 키를 써서 정상. 키 교체는 사용자 작업
- Voyage 무료 한도(3 RPM) 때문에 연속 테스트 시 429 발생 가능
- 이미지 빌드 시 `docker-credential-desktop`이 응답 없이 멈춤(키체인 대기 추정) → 자격 증명 헬퍼 없는 임시 `DOCKER_CONFIG`로 빌드함
- 브라우저 테스트 중 확장 연결이 끊긴 순간 요청 1건이 "요청 중 오류가 발생했습니다"로 표시됨. 서버 로그에는 해당 요청이 없어 클라이언트 측 중단으로 판단, 재시도는 정상

---

## 4단계: 상태 변경 확인 버튼 + 대시보드 변경 기록 (2026-12-06)

Agent 쪽(도구·interrupt·/chat/confirm·기록 테이블)은 `../job_email_agent/docs/progress.md` 4단계 참고.

### 설계 요약
- `pending_action`이 오면 ChatBox가 "공고 #id 제목을 '관심'으로 바꿀까요? (현재 상태: 미검토) [확인] [취소]" 표시 (조사는 받침에 맞춰 선택)
  - 대기 중에는 입력창·전송 비활성. 누른 뒤에는 버튼 자리에 "확인함/취소함"
  - 승인되면 `onStatusChanged` → `page.tsx`가 공고 목록을 다시 불러옴
- `POST /api/chat/confirm {thread_id, approved}` → Agent `/chat/confirm` 전달 (rag 모드면 400). 409는 Agent 메시지 그대로 전달
- 대시보드 PATCH도 기록: 상태 UPDATE(FOR UPDATE로 이전 값 획득)와 `posting_status_log` INSERT(`changed_via='dashboard'`)를 한 트랜잭션으로. 값이 바뀐 경우만 기록

### 변경 파일
| 파일 | 내용 |
|---|---|
| `src/lib/agent.ts` (새 파일) | Agent 호출 공용 `callAgent()`, `isAgentMode()` (route.ts에서 이동) |
| `src/app/api/chat/route.ts` | `callAgent("/chat")` 사용 |
| `src/app/api/chat/confirm/route.ts` (새 파일) | 확인/취소 전달, 입력 검증 |
| `src/app/api/postings/[id]/route.ts` | PATCH 트랜잭션 + 기록, 숫자 아닌 id → 404, 잘못된 JSON → 400 |
| `src/lib/status.ts` (새 파일) | `STATUS_LABEL`·`STATUS_COLOR` (page.tsx에서 이동) |
| `src/components/ChatBox.tsx` | 확인 버튼, 대기 중 입력 잠금, "상태 변경" 도구 라벨 |
| `src/app/page.tsx` | `loadPostings`를 ChatBox에 전달해 승인 후 목록 갱신 |

### 테스트 결과
- `tsc --noEmit`, `eslint src` 통과
- curl: PATCH 상태 변경 → 기록 1행(dashboard), 같은 값 PATCH → 기록 없음, `abc`·없는 id → 404, 잘못된 JSON → 400, confirm `approved:"yes"` → 400
- 브라우저(컨테이너 :3000): 확인 버튼 표시 → 확인 → "확인함", 목록 배지 보류→관심 (새로고침 없이). 이어서 "거절로" → 취소 → "취소함", 배지 관심 유지

### 참고
- 화면이 다크 모드일 때 챗봇 말풍선 글자가 흐리게 보임 (기존부터 있던 색 문제, 이번 범위 밖)
