"use client";

/** 자동 작업 현황 — 작업별 실행 이력 + 다음 실행 시각 테이블 */

const HELP_TEXT =
  "자동으로 돌아가는 수집 작업들이 마지막에 언제 실행됐고, 다음에 언제 또 돌아갈지 보여줘요. 빨간색은 실패한 작업이에요. 작업이 돌긴 돌았는데 데이터가 진짜 들어왔는지는 아래 '데이터 신선도' 절에서 확인할 수 있어요. '처리' 열은 (처리한 건수)/(할 일 건수) 예요 — 0/0건은 그날 할 일이 없었다는 뜻이라 문제가 아니에요. '맥미니가 맡음'은 다른 컴퓨터(맥미니)가 돌리는 작업이에요 — 맥미니가 켜져 있는지는 이 표로 알 수 없으니 마지막 실행 시각을 보세요";

/** 우리말 번역(error_plain)이 없을 때 본문에 보이는 문구 — 원문은 바로 아래 RawDetail('자세한 내용 보기')로 펼친다
 *  (휴대폰엔 마우스가 없으므로 문구에서 마우스 언급을 뺐다 — 세션 465 B6) */
export const UNKNOWN_ERROR_TEXT = "알 수 없는 오류 (아래 '자세한 내용 보기'를 누르면 원래 기록이 보여요)";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getSchedulerStatus } from "@/lib/api";
import type { SchedulerJobStatus } from "@/types/admin";
import {
  JOB_STATUS_STYLES,
  FALLBACK_CHIP,
  type JobStatus,
} from "@/lib/admin/job-status-styles";
import AdminCard from "./AdminCard";
import RawDetail from "./RawDetail";

/** 상대 시간 포맷 (예: "2시간 전") */
function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "방금 전";
  if (mins < 60) return `${mins}분 전`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}

/** 소요시간 포맷 (예: "1분 23초") */
function formatDuration(seconds: number | undefined | null): string {
  if (seconds == null) return "-";
  if (seconds < 60) return `${seconds}초`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}분 ${s}초` : `${m}분`;
}

/** 한국 시간 짧은 시각 (예: "09-27 06:20") — 브라우저 시간대와 무관하게 Asia/Seoul 고정 */
export function formatKstShort(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 폰에서 작업 이름 아래 한 줄 — "매일 06:20 · 다음 09-27 06:20" / 꺼진 잡은 "다음 실행 없음" */
export function mobileScheduleLine(job: Pick<SchedulerJobStatus, "schedule" | "next_run_at" | "elsewhere">): string {
  // 다른 컴퓨터가 돌리는 일은 이 서버가 다음 시각을 모른다 — 「다음 실행 없음」이라 하면 거짓이다(B92)
  if (job.elsewhere && !job.next_run_at) return job.schedule;
  const next = job.next_run_at ? formatKstShort(job.next_run_at) : null;
  return `${job.schedule} · ${next ? `다음 ${next}` : "다음 실행 없음"}`;
}

interface Props {
  token: string;
  /** true 면 카드 제목을 숨긴다 — 대시보드 접힌 절 안에서 절 제목과 두 줄로 겹치지 않게 (AdminCard.hideTitle) */
  hideTitle?: boolean;
}

export default function SchedulerMonitor({ token, hideTitle = false }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.admin.schedulerStatus(),
    queryFn: () => getSchedulerStatus(token),
    enabled: !!token,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  if (isLoading) {
    return (
      <AdminCard hideTitle={hideTitle} title="자동 작업 현황" help={HELP_TEXT}>
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-8 bg-gray-100 rounded animate-pulse" />
          ))}
        </div>
      </AdminCard>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
        자동 작업 현황을 불러오지 못했어요.
      </div>
    );
  }

  if (!data) return null;

  const { jobs, summary } = data;

  const summaryAction = (
    <span className="text-xs text-gray-500">
      오늘 {summary.total_runs_today}회 실행
      {summary.failures_today > 0 && (
        <span className="text-red-600 ml-1">/ {summary.failures_today}건 실패</span>
      )}
    </span>
  );

  return (
    <AdminCard hideTitle={hideTitle} title="자동 작업 현황" help={HELP_TEXT} action={summaryAction}>
      {/* 테이블 */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-gray-500">
              <th className="pb-2 pr-3 font-medium">작업</th>
              <th className="pb-2 pr-3 font-medium hidden sm:table-cell">주기</th>
              <th className="pb-2 pr-3 font-medium">상태</th>
              <th className="pb-2 pr-3 font-medium hidden md:table-cell">마지막 실행</th>
              <th className="pb-2 pr-3 font-medium hidden md:table-cell">소요시간</th>
              <th className="pb-2 pr-3 font-medium hidden lg:table-cell">처리</th>
              <th className="pb-2 font-medium hidden sm:table-cell">다음 실행</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <JobRow
                key={job.scheduler_job_id}
                job={job}
                expanded={expandedId === job.scheduler_job_id}
                onToggle={() =>
                  setExpandedId(
                    expandedId === job.scheduler_job_id ? null : job.scheduler_job_id
                  )
                }
              />
            ))}
          </tbody>
        </table>
      </div>

      {jobs.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-4">등록된 자동 작업이 없습니다</p>
      )}
    </AdminCard>
  );
}

/** 작업 행 컴포넌트 — 클릭 시 에러 메시지 펼침 */
function JobRow({
  job,
  expanded,
  onToggle,
}: {
  job: SchedulerJobStatus;
  expanded: boolean;
  onToggle: () => void;
}) {
  const isFailed = job.last_run?.status === "failed";
  const hasError = !!job.last_run?.error_message;
  const rowBg = isFailed ? "bg-red-50" : "";

  return (
    <>
      <tr
        className={`border-b last:border-b-0 ${rowBg} ${hasError ? "cursor-pointer hover:bg-gray-50" : ""}`}
        onClick={hasError ? onToggle : undefined}
      >
        {/* 작업명 + 활성화 여부 + 출처 (한 줄 보조 텍스트, 세션 402) */}
        <td className="py-2 pr-3">
          <div>
            <span className="text-gray-800">{job.name}</span>
            {!job.enabled && (
              <span className="ml-1 text-[10px] text-gray-400 border border-gray-200 rounded px-1 whitespace-nowrap">
                {job.elsewhere ? "맥미니가 맡음" : "꺼짐"}
              </span>
            )}
          </div>
          {/* 폰(sm 미만)에서는 주기·다음 실행 칸이 숨으므로 이름 아래 한 줄로 보인다. sm 이상은 숨김 */}
          <span data-testid="mobile-schedule-line" className="block text-[11px] text-gray-400 sm:hidden">
            {mobileScheduleLine(job)}
          </span>
          {/* 출처 주소 원문은 마우스를 올리거나(데스크톱) 출처 글자를 누르면(휴대폰) 보인다.
              누름은 행 펼침(onToggle)으로 올라가지 않는다(RawDetail 이 막는다) */}
          {job.source && (
            <RawDetail raw={job.source_url ?? ""}>
              <span
                className="block text-[11px] text-gray-400 truncate max-w-55"
                title={job.source_url ?? job.source}
              >
                자료 출처: {job.source}
              </span>
            </RawDetail>
          )}
        </td>

        {/* 스케줄 */}
        <td className="py-2 pr-3 text-gray-500 hidden sm:table-cell">{job.schedule}</td>

        {/* 상태 뱃지 */}
        <td className="py-2 pr-3">
          {job.last_run ? (
            <span
              className={`inline-block text-xs px-1.5 py-0.5 rounded ${JOB_STATUS_STYLES[job.last_run.status as JobStatus]?.chip ?? FALLBACK_CHIP}`}
            >
              {JOB_STATUS_STYLES[job.last_run.status as JobStatus]?.label ?? job.last_run.status}
            </span>
          ) : (
            <span className="text-xs text-gray-400">-</span>
          )}
        </td>

        {/* 마지막 실행 (상대시간) */}
        <td className="py-2 pr-3 text-gray-500 hidden md:table-cell">
          {job.last_run?.started_at ? relativeTime(job.last_run.started_at) : "-"}
        </td>

        {/* 소요시간 */}
        <td className="py-2 pr-3 text-gray-500 hidden md:table-cell">
          {formatDuration(job.last_run?.duration_seconds)}
        </td>

        {/* 처리 건수 */}
        <td className="py-2 pr-3 text-gray-500 hidden lg:table-cell">
          {job.last_run
            ? `${(job.last_run.processed_items ?? 0).toLocaleString()}/${(job.last_run.total_items ?? 0).toLocaleString()}건`
            : "-"}
        </td>

        {/* 다음 실행 */}
        <td className="py-2 text-gray-500 hidden sm:table-cell">
          {job.next_run_at ? new Date(job.next_run_at).toLocaleString("ko") : "-"}
        </td>
      </tr>

      {/* 에러 메시지 펼침 영역 */}
      {expanded && job.last_run?.error_message && (
        <tr>
          {/* 보여주는 건 쉬운 우리말, 원문은 title 로 남긴다 (세션 411).
              error_plain 이 없거나 빈 문자열이면(옛 백엔드·번역 결과 없음) 영어 원문을 본문에
              그대로 두지 않고 고정 문구로 바꾼다(세션 419, 원칙 3) — `??` 를 쓰면 빈 문자열이
              통과해 화면이 비어 버리므로 `||` 를 유지한다. */}
          <td
            colSpan={7}
            className="px-3 py-2 bg-red-50 text-xs text-red-700 whitespace-pre-wrap"
            title={job.last_run.error_message}
          >
            {job.last_run.error_plain || UNKNOWN_ERROR_TEXT}
            {/* 휴대폰에는 마우스가 없으므로 원문은 눌러서 펼친다 */}
            <RawDetail raw={job.last_run.error_message} className="mt-1" />
          </td>
        </tr>
      )}
    </>
  );
}
