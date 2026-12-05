import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";

const ALLOWED_STATUSES = ["new", "interested", "hold", "rejected"];

// 상태 변경 (관심/보류/거절)
// 상태 UPDATE와 기록(posting_status_log, changed_via='dashboard') INSERT를 한 트랜잭션으로 실행.
// Agent의 update_posting_status(agent/tools.py)와 같은 방식: 하위 쿼리에서 행을 FOR UPDATE로 잠그고
// 바꾸기 직전 상태를 RETURNING으로 받아, 실제로 값이 바뀐 경우만 기록한다.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  let status: string | undefined;
  try {
    ({ status } = (await request.json()) as { status?: string });
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  if (!status || !ALLOWED_STATUSES.includes(status)) {
    return NextResponse.json({ error: "잘못된 상태값입니다." }, { status: 400 });
  }
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "해당 공고를 찾을 수 없습니다." }, { status: 404 });
  }

  // 트랜잭션은 같은 연결에서 실행해야 하므로 pool.query가 아니라 연결을 하나 빌려 씀
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE job_postings AS p
       SET status = $1, status_updated_at = NOW()
       FROM (SELECT id, status FROM job_postings
             WHERE id = $2 AND deleted_at IS NULL FOR UPDATE) AS old
       WHERE p.id = old.id
       RETURNING p.id, p.status, old.status AS old_status`,
      [status, id]
    );
    if (result.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "해당 공고를 찾을 수 없습니다." }, { status: 404 });
    }
    const row = result.rows[0];
    if (row.old_status !== row.status) {
      await client.query(
        `INSERT INTO posting_status_log (posting_id, old_status, new_status, changed_via)
         VALUES ($1, $2, $3, 'dashboard')`,
        [row.id, row.old_status, row.status]
      );
    }
    await client.query("COMMIT");
    return NextResponse.json({ id: row.id, status: row.status });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(err);
    return NextResponse.json({ error: "상태 업데이트에 실패했습니다." }, { status: 500 });
  } finally {
    client.release();
  }
}

// 삭제: 행을 지우지 않고 deleted_at만 기록(소프트 삭제).
// 이유: 행이 남아 있어야 같은 메일을 다시 처리해도 ingest.py의 중복 방지(ON CONFLICT)가
// 작동해서, 한번 삭제한 공고가 되살아나지 않는다.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const result = await pool.query(
      `UPDATE job_postings
       SET deleted_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id`,
      [id]
    );
    if (result.rowCount === 0) {
      return NextResponse.json({ error: "해당 공고를 찾을 수 없습니다." }, { status: 404 });
    }
    return NextResponse.json({ id: result.rows[0].id, deleted: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "삭제에 실패했습니다." }, { status: 500 });
  }
}
