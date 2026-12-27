/** 사용자 프로필 */
export interface UserProfile {
  user_id: string;
  email: string;
  display_name?: string;
  role: 'user' | 'admin' | 'expert';
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  daily_crawl_quota: number;
  daily_export_quota: number;
  approved_until?: string | null;
  last_login_at?: string;
  login_count: number;
  /** 회원가입 마케팅 수신 동의 (V028, BE deps.py 자동 저장) */
  agree_marketing?: boolean;
  created_at: string;
  updated_at?: string;
}

/** 감사 로그 */
export interface AuditLog {
  id: number;
  user_id?: string;
  action: string;
  target_type?: string;
  target_id?: string;
  details?: Record<string, unknown>;
  ip_address?: string;
  created_at: string;
}

/** 관리자 설정 — 화면·API 는 세션 419(2026-09-26)에 삭제됐다.
 *  e2e/fixtures/admin-mocks.ts 의 옛 mock 이 아직 이 타입을 import 해서만 남겨 둔다(후속 정리 대상). */
export interface AdminSetting {
  key: string;
  value: unknown;
  updated_by?: string;
  updated_at?: string;
}

/** 크롤 작업 상세 (관리자용) */
export interface CrawlJobDetail {
  id: number;
  job_type: string;
  target_id?: string;
  status: string;
  total_items: number;
  processed_items: number;
  error_message?: string;
  /** error_message 를 쉬운 우리말 한 줄로 바꾼 값 (BE explain_stored_error, 세션 418).
   *  옵셔널 — 재시작 전 옛 백엔드는 안 보낸다. 없으면 화면에 오류 줄을 그리지 않는다. */
  error_plain?: string | null;
  started_at?: string;
  completed_at?: string;
  created_at: string;
}

/** 상세 DB 통계 (관리자용) */
export interface DetailedStats {
  complex_count: number;
  article_count: number;
  active_article_count: number;
  user_count: number;
  today_crawl_count: number;
  recent_crawl_jobs: CrawlJobDetail[];
  last_crawl_at?: string;
  error_count_24h: number;
  total_article_count?: number;
  /** 채움률 3건 (PR 6a). 0건 모집단 = null (FE "—" 표시), 0% 채움률 = 0 (FE "0.00%" 표시) */
  complex_detail_fill_rate?: number | null;
  article_detail_fill_rate?: number | null;
  complex_metric_fill_rate?: number | null;
}

/** 사용자 역할/상태 업데이트 */
export interface UserUpdatePayload {
  role?: 'user' | 'admin' | 'expert';
  status?: 'pending' | 'approved' | 'rejected' | 'suspended';
  approved_until?: string | null;
  daily_crawl_quota?: number;
  daily_export_quota?: number;
}

/** 페이지네이션 응답 */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

/** 스케줄러 작업 마지막 실행 정보 */
export interface SchedulerLastRun {
  status: string;
  started_at?: string;
  completed_at?: string;
  duration_seconds?: number;
  total_items: number;
  processed_items: number;
  error_message?: string;
  /** error_message 를 쉬운 우리말 한 줄로 바꾼 값 (BE 생성, 세션 411).
   *  옵셔널 — 옛 백엔드가 아직 안 보내면 화면이 원문으로 폴백한다. */
  error_plain?: string | null;
}

/** 스케줄러 작업별 상태 */
export interface SchedulerJobStatus {
  scheduler_job_id: string;
  name: string;
  schedule: string;
  enabled: boolean;
  /** 이 서버는 예약을 껐고 다른 컴퓨터(맥미니)가 돌리는 일 — 옛 백엔드는 안 보낸다(그땐 「꺼짐」) */
  elsewhere?: boolean;
  last_run: SchedulerLastRun | null;
  next_run_at?: string;
  stats_24h: { runs: number; failures: number };
  /** 이 데이터가 어느 기관/API 에서 오는지 (세션 402, 옵셔널 — 하위호환) */
  source?: string | null;
  /** source 의 실제 호출 엔드포인트 URL (없으면 null) */
  source_url?: string | null;
}

/** 스케줄러 모니터링 응답 */
export interface SchedulerStatusResponse {
  jobs: SchedulerJobStatus[];
  summary: {
    total_runs_today: number;
    failures_today: number;
  };
}

/** 스케줄러 캘린더 단일 이벤트 (FullCalendar 가 그대로 파싱 가능한 형태) */
export interface SchedulerCalendarEvent {
  scheduler_job_id: string;
  name: string;
  /** KST iso 문자열 (예: "2026-05-15T12:00:00+09:00") */
  start: string;
  /** past 이면 CrawlJob.status, upcoming 이면 "upcoming" */
  status: "completed" | "failed" | "running" | "paused" | "pending" | "cancelled" | "upcoming";
  kind: "past" | "upcoming";
}

/** 스케줄러 캘린더 응답 */
export interface SchedulerCalendarResponse {
  year: number;
  month: number;
  mode: "past" | "upcoming" | "both";
  events: SchedulerCalendarEvent[];
  /** 안전 상한 (5만 이벤트) 도달로 잘려 반환됐는지 */
  truncated: boolean;
}

/** 공인중개사 검증 신청 */
export interface AgentVerification {
  id: number;
  user_id: string;
  email?: string;
  license_number?: string;
  business_number?: string;
  office_name?: string;
  representative_name: string;
  phone?: string;
  business_verified: boolean;
  broker_verified?: boolean; // V-WORLD 중개사무소 매칭+영업중 (BE admin/users.py 짝꿍, V034)
  broker_jurirno?: string | null; // 매칭된 국토부 등록번호
  broker_status?: string | null; // 영업상태명 또는 미매칭 사유
  license_verified: boolean;
  license_doc_url?: string;
  verification_status: "pending" | "approved" | "rejected";
  rejection_reason?: string;
  reviewed_by?: string;
  submitted_at: string;
  reviewed_at?: string;
}

/** 검증 상태 조회 응답 */
export interface VerificationStatusResponse {
  submitted: boolean;
  verification_status?: "pending" | "approved" | "rejected";
  business_verified?: boolean;
  broker_verified?: boolean; // V-WORLD 중개사 매칭+영업중 (BE verify.py 짝꿍, V034)
  broker_status?: string | null; // 미매칭 사유 — 재방문 pending 안내
  license_doc_uploaded?: boolean;
  rejection_reason?: string;
  phone?: string;
  submitted_at?: string;
  reviewed_at?: string;
}

/** 검증 신청 응답 */
export interface VerifySubmitResponse {
  status: "approved" | "pending" | "rejected";
  business_verified: boolean;
  business_message: string;
  business_status_code?: string | null; // 국세청 영업상태 "01"/"02"/"03"/"" 또는 null(조회실패)
  auto_approved: boolean;
}

/** 자격증 서류 업로드 응답 */
export interface LicenseUploadResponse {
  uploaded: boolean;
  path: string;
}

/** 데이터 신선도 — 마지막 수집 작업 메타 */
export interface DataFreshnessJob {
  started_at: string | null;
  completed_at: string | null;
  processed_items: number;
  total_items: number;
}

/** 데이터 신선도 — 종목 1건 */
export interface DataFreshnessItem {
  key: string;
  label: string;
  count: number;
  last_updated: string | null;
  expected_interval_seconds: number;
  /** paused = 일부러 꺼 둔 수집(BE config/crawl_switches.py) — 정상·지연 어느 쪽으로도 세지 않는다 */
  status: "green" | "yellow" | "red" | "unknown" | "paused";
  /** 헛바퀴 의심 여부 (작업 돌았는데 신규 행 0 또는 processed 0) */
  spinning: boolean;
  /** 마지막 수집 작업 — 정기 job 없는 종목은 null */
  last_job: DataFreshnessJob | null;
  /** 작업 시작 후 신규 행 수 — 측정 불가 종목은 null */
  new_rows: number | null;
}

/** 데이터 신선도 응답 */
export interface DataFreshnessResponse {
  items: DataFreshnessItem[];
  generated_at: string;
  /** 손으로 적는 법정 비율(BE config/legal_rates.py, 세션 473) — 옛 캐시 응답엔 없을 수 있다 */
  legal_rates?: {
    bok_base_rate: number;
    bok_base_rate_date: string;
    legal_rent_conversion_cap: number;
  };
}

/** 공공데이터 API 쿼터 현황 (오늘) — BE `crawler/quota_db.py:62~89` 답습 */
export interface QuotaStatus {
  api_name: string;
  date: string;
  count: number;
  limit: number;
  remaining: number;
  utilization_pct: number;
}
