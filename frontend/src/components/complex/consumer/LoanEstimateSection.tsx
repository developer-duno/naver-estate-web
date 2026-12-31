"use client";

import { useId, useState, type ReactNode } from "react";
import type { AreaPrice } from "@/types";
import BrandCard from "@/components/brand/BrandCard";
import { formatKoreanPrice } from "@/lib/format";
import { LOAN_RULES_BASIS, isMetroRegion } from "@/lib/loan/loanRules";
import { metroSidoOf } from "@/lib/loan/regulation-codes";
import { livingFundCapApplies, secondLienLimit, type LoanMode, type SecondLienResult } from "@/lib/loan/secondLien";
import LoadRetry from "./LoadRetry";
import { AreaChips, hasAreaChips } from "./PriceRangeSection";
import { priceStage, topicParticle } from "./consumer-format";

interface Props {
  areaPrices: AreaPrice[];
  /** 최근 2년 중개 거래가 있는 면적 — 6개월 범위가 없어도 누를 수 있게(세션 600) */
  tradeAreas?: number[];
  selected: number | null;
  onSelect: (area: number) => void;
  zone: "overheated" | "normal" | null;
  sido: string | null | undefined;
  /** 시군구 이름(규제 문구용) */
  regionLabel: string | null | undefined;
  /** 선택 면적의 2년 범위(B1 two_year) — 6개월 범위가 없을 때 집값 칩(결정 12) */
  twoYear?: { min: number; max: number } | null;
  /** 2년 기록 답을 받았나 — 받는 중이거나 못 받았으면 「거래가 없어」라고 하지 않는다 */
  twoYearReady?: boolean;
  /** 공시가격(만원) — 직접 입력 단계의 참고 글자만(값으로 채우지 않는다) */
  officialManwon?: number | null;
  /** 집값 단계에 쓰는 자료를 불러오지 못했으면 다시 시도(보완 A-4) */
  onRetry?: () => void;
}

/** 금액 표시 — 0 은 "0원"(formatKoreanPrice 는 0 을 "-" 로 낸다) */
function money(n: number): string {
  return n > 0 ? formatKoreanPrice(n) : "0원";
}

/** 입력 글자 → 숫자(빈칸 = null). 금액은 숫자만, 금리는 소수점 허용 */
function toNumber(v: string): number | null {
  const n = Number(v.replace(/[^\d.]/g, ""));
  return v.trim() === "" || !Number.isFinite(n) ? null : n;
}

function Field({ id, label, value, onChange, unit, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; unit: string; placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-brand-muted mb-1">{label}</label>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-full rounded-lg border border-brand-line px-2.5 text-sm"
        />
        <span className="text-xs text-brand-muted shrink-0">{unit}</span>
      </div>
    </div>
  );
}

function Row({ label, value, strong, tail }: { label: string; value: string; strong?: boolean; tail?: string }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "text-base" : "text-xs"}`}>
      <span className={strong ? "font-bold" : ""}>
        {label}
        {tail && <span className="text-xs font-normal text-brand-muted"> {tail}</span>}
      </span>
      <b className={`shrink-0 whitespace-nowrap ${strong ? "text-brand-orange-text" : ""}`}>{value}</b>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-8 px-3 rounded-full border text-xs ${on ? "bg-brand-navy text-white border-brand-navy" : "bg-white text-brand-navy border-brand-line"}`}
    >
      {children}
    </button>
  );
}

/**
 * 지역 규칙 글자 — 구입 모드에서 수도권·규제지역은 가격별 상한까지 적는다(보완 F7 · 비규제 수도권은 세션 581).
 * 지역 이름이 없으면 "이 단지 지역은" · 구역을 모르면 규제지역일 때 한도가 정말 줄 때만(lowerIfRegulated) 그렇다고 적는다.
 */
function ruleTextOf(
  mode: LoanMode, zone: Props["zone"], metro: boolean, regionLabel: string | null | undefined, lowerIfRegulated: boolean,
): string {
  const place = regionLabel || "이 단지 지역";
  const tiers = mode === "buy" && (zone === "overheated" || metro) ? ", 15억 초과는 4억·25억 초과는 2억까지" : "";
  if (zone === "overheated") return `${place}${topicParticle(place)} 규제지역 — 담보가치의 40%${tiers}`;
  if (zone === "normal") return `${place} 비규제 · 담보가치의 70%${tiers}`;
  return `담보가치의 70%${tiers}${lowerIfRegulated ? " · 규제지역이면 40%로 줄어요" : ""}`;
}

/**
 * 판 큰 줄과 결과 칸 굵은 줄이 같이 쓰는 글자(세션 524 B40 PR 1 · 설계 D8) — 숫자가 둘로 갈리지 않게 한 곳에서 만든다.
 * 소득을 넣으면 「둘 중 작은 값」이 굵은 줄이라 큰 줄도 그 값을 따른다.
 */
export function loanHeadline(r: SecondLienResult | null, own: boolean): { label: string; value: string | null } {
  if (r == null) return { label: "집값을 넣으면 한도를 계산해요", value: null };
  if (r.available <= 0) return { label: "지금은 담보 여력이 없어요", value: null };
  const label = own ? "추가로 가능한 담보대출" : "구입 담보대출 한도";
  if (r.incomeLimit != null) return { label, value: r.loan > 0 ? `약 ${money(r.loan)}` : "0원" };
  return { label, value: `약 ${formatKoreanPrice(r.available)}` };
}

/**
 * S4 · 이 집을 담보로(옛 「내 돈으로 가능한가」 · 참고 계산) — 두 모드(결정 11: 기본 '이미 가진 집') · 집값 단계(결정 12: 6개월 → 2년 → 직접 입력).
 * 입력은 화면 상태에만 있고 저장·전송하지 않는다. 금융사·상품·금리 숫자 표시 0.
 * 세션 524 B40 PR 1: 위쪽 주황 판(큰 줄·기준·전제·고지·펼침 단추)은 늘 보이고, 계산기는 hidden 속성으로 접는다
 * (조건부 렌더가 아니라서 접어도 입력값이 남고 큰 줄은 지금 입력을 따라간다).
 */
export default function LoanEstimateSection({
  areaPrices, tradeAreas, selected, onSelect, zone, sido, regionLabel, twoYear, twoYearReady = true, officialManwon, onRetry,
}: Props) {
  const uid = useId();
  const [mode, setMode] = useState<LoanMode>("own");
  const [priceChoice, setPriceChoice] = useState<"min" | "max">("min");
  const [manualPrice, setManualPrice] = useState("");
  const [firstLien, setFirstLien] = useState("");
  const [deposit, setDeposit] = useState("");
  const [income, setIncome] = useState("");
  const [existing, setExisting] = useState("");
  const [rate, setRate] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);

  const ap = areaPrices.find((a) => a.area_m2 === selected);
  const stage = priceStage(ap, twoYear);
  const price =
    stage.kind === "manual" ? toNumber(manualPrice) ?? 0 : priceChoice === "max" ? stage.max : stage.min;
  const ratePct = toNumber(rate);
  const own = mode === "own";
  const limitIn = (z: Props["zone"]) => secondLienLimit({
    mode, price, zone: z, sido,
    firstLien: toNumber(firstLien), deposit: toNumber(deposit),
    income: toNumber(income), existingMonthly: toNumber(existing), ratePct,
  });
  const r = price > 0 ? limitIn(zone) : null;
  // 구역을 모를 때 — 규제지역이라고 보고 다시 계산해 한도가 정말 줄 때만 「더 낮아요」라고 말한다(수도권 15억 초과는 규제지역도 같은 4억·2억)
  // 규칙 글은 담보 기준(available), 큰 줄은 소득까지 본 값(loan)끼리 견준다 — 소득이 더 작으면 규제지역이어도 큰 줄은 그대로다
  const regulated = zone == null && r != null ? limitIn("overheated") : null;
  const ruleLower = regulated != null && r != null && regulated.available < r.available;
  const headLower = regulated != null && r != null && regulated.loan < r.loan;
  const lien = own ? toNumber(firstLien) ?? 0 : 0;
  const dep = toNumber(deposit) ?? 0;
  const metro = isMetroRegion(metroSidoOf(sido));
  const ruleText = ruleTextOf(mode, zone, metro, regionLabel, ruleLower);
  const capApplies = livingFundCapApplies(zone, sido);
  const used = r ? Math.max(0, r.regionLimit - r.afterLiens) : 0;
  const barTotal = r ? used + r.available : 0;
  const basisText = own
    ? `생활안정자금 기준 · 1주택자 · 수도권·규제지역은 최대 1억(금융위 2025-06-28) · 은행 기준 · ${LOAN_RULES_BASIS} 규정 · 입력값은 저장되지 않아요`
    : `무주택 구입 기준 · 은행 기준 · ${LOAN_RULES_BASIS} 규정 · 입력값은 저장되지 않아요`;
  const head = loanHeadline(r, own);
  // 기준 줄 「전용 39㎡ · 집값 6,000만 기준」 — 지역(규제 여부)을 모르면 끝에 한 마디(옛 머리 요약 꼬리표)
  const target = [
    selected != null ? `전용 ${selected}㎡` : null,
    price > 0 ? `집값 ${formatKoreanPrice(price)} 기준` : null,
    headLower ? "규제지역이면 더 낮아요" : null,
  ].filter(Boolean).join(" · ");
  const calcId = `${uid}-calc`;

  return (
    <BrandCard as="section" className="overflow-hidden" aria-labelledby="consumer-q4" data-testid="consumer-loan">
      {/* 늘 보이는 위쪽 판 — 계산 전제(1주택자·2주택 금지 등)는 접혀도 보인다(맹점🟠3 · 설계 D9) */}
      <div className="bg-brand-orange-soft p-4 sm:p-5 space-y-2">
        <h2 id="consumer-q4" className="text-[13px] font-bold text-brand-orange-text">이 집을 담보로</h2>
        <p className="text-[19px] font-black leading-snug tracking-tight text-brand-navy sm:text-[22px]" data-testid="consumer-loan-headline">
          {head.label}
          {head.value && <span className="whitespace-nowrap"> {head.value}</span>}
        </p>
        {target && <p className="text-xs text-brand-navy" data-testid="consumer-loan-target">{target}</p>}
        <p className="text-xs text-brand-muted" data-testid="consumer-loan-basis">{basisText}</p>
        {own && (metro || zone !== "normal") && (
          <p className="text-xs text-brand-muted">수도권·규제지역 2주택 이상은 취급 금지</p>
        )}
        <p className="text-xs text-brand-muted" data-testid="consumer-loan-notice">
          {stage.kind === "manual" ? "입력하신 집값으로 계산한 참고 예시입니다" : "최근 실거래가로 계산한 참고 예시입니다"}
        </p>
        {onRetry && <LoadRetry onRetry={onRetry} />}
        <button
          type="button"
          aria-expanded={calcOpen}
          aria-controls={calcId}
          onClick={() => setCalcOpen((v) => !v)}
          className="no-print !mt-3 flex min-h-12 w-full items-center justify-between rounded-[10px] bg-brand-navy px-4 text-[15px] font-bold text-white"
          data-testid="consumer-loan-toggle"
        >
          <span>{calcOpen ? "계산기 접기" : "내 조건으로 계산하기"}</span>
          <span aria-hidden="true">{calcOpen ? "▴" : "→"}</span>
        </button>
      </div>
      <div id={calcId} hidden={!calcOpen} className="p-4 sm:p-5 space-y-3" data-testid="consumer-loan-calc">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="계산 기준 고르기">
        <Chip on={own} onClick={() => setMode("own")}>이미 가진 집으로</Chip>
        <Chip on={!own} onClick={() => setMode("buy")}>이 집을 사려고</Chip>
      </div>
      {hasAreaChips(areaPrices, tradeAreas) && (
        <AreaChips areaPrices={areaPrices} tradeAreas={tradeAreas} selected={selected} onSelect={onSelect} label="계산할 면적" />
      )}
      {stage.kind === "manual" ? (
        <div data-testid="consumer-loan-manual">
          <Field
            id={`${uid}-price`}
            label={twoYearReady ? "집값 (최근 2년 중개 거래가 없어 직접 입력)" : "집값 (직접 입력)"}
            value={manualPrice}
            onChange={setManualPrice}
            unit="만원"
            placeholder="예: 30000"
          />
          {officialManwon != null && officialManwon > 0 && (
            <p className="mt-1 text-xs text-brand-muted">공시가격 {formatKoreanPrice(officialManwon)} · 시세보다 낮을 수 있어요</p>
          )}
        </div>
      ) : (
        <div>
          <span className="block text-xs text-brand-muted mb-1">
            집값으로 볼 금액 ({stage.kind === "2y" ? "최근 2년" : "최근 6개월"} 거래 범위에서 고르기)
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="집값 고르기">
            {(stage.min === stage.max ? (["min"] as const) : (["min", "max"] as const)).map((k) => (
              <Chip key={k} on={priceChoice === k || stage.min === stage.max} onClick={() => setPriceChoice(k)}>
                {k === "min" ? `보수적 ${formatKoreanPrice(stage.min)}` : formatKoreanPrice(stage.max)}
              </Chip>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
        {own && (
          <div>
            <Field id={`${uid}-first`} label="이미 있는 담보대출(선순위)" value={firstLien} onChange={setFirstLien} unit="만원" placeholder="0" />
            <p className="mt-1 text-xs text-brand-muted">선순위 대출의 월 상환액은 아래 &lsquo;기존 대출 월 상환&rsquo;에 넣어 주세요</p>
          </div>
        )}
        <Field id={`${uid}-dep`} label="임차보증금 (세입자가 있으면)" value={deposit} onChange={setDeposit} unit="만원" placeholder="0" />
        <Field id={`${uid}-inc`} label="연소득 (선택 · 넣으면 소득 기준도 계산)" value={income} onChange={setIncome} unit="만원" placeholder="예: 4800" />
        <Field id={`${uid}-ext`} label="기존 대출 월 상환 (선택)" value={existing} onChange={setExisting} unit="만원" placeholder="0" />
        <Field id={`${uid}-rate`} label="금리 (선택 · 넣으면 월 상환액)" value={rate} onChange={setRate} unit="연 %" placeholder="예: 4.0" />
      </div>
      <div className="rounded-lg bg-brand-bg p-3 space-y-1.5" data-testid="consumer-loan-result">
        {r == null ? (
          <p className="text-xs text-brand-muted">집값을 넣으면 계산해요</p>
        ) : (
          <>
            <Row label={`지역 규칙 · ${ruleText}${!own && metro ? " · 수도권 최대 6억" : ""}`} value={formatKoreanPrice(r.regionLimit)} />
            {lien > 0 && <Row label="− 선순위 대출" value={formatKoreanPrice(lien)} />}
            {dep > 0 && <Row label="− 임차보증금" value={formatKoreanPrice(dep)} />}
            {r.livingFundCap != null && <Row label="생활안정자금 상한 · 수도권·규제지역" value={`최대 ${formatKoreanPrice(r.livingFundCap)}`} />}
            {r.available > 0 ? (
              <Row
                label={own ? "추가로 가능한 담보대출(담보 기준)" : "구입 담보대출 한도(담보 기준)"}
                value={r.incomeLimit == null ? head.value ?? "" : `약 ${formatKoreanPrice(r.available)}`}
                strong={r.incomeLimit == null}
                tail={r.incomeLimit == null ? "(소득 확인 전)" : undefined}
              />
            ) : (
              <p className="text-sm font-bold">{head.label}</p>
            )}
            {own && !capApplies && <p className="text-xs text-brand-muted">지방 주택은 1억 상한 없이 은행마다 달라요</p>}
            {r.incomeSkip === "no-rate" && <p className="text-xs text-brand-muted">금리를 넣으면 소득 기준도 계산</p>}
            {r.incomeLimit != null && (
              <>
                <Row label={`소득 기준 · DSR 40% · 스트레스 금리 ${r.stressRate}% · 30년`} value={`약 ${money(r.incomeLimit)}`} />
                <Row label="둘 중 작은 값" value={head.value ?? "0원"} strong />
              </>
            )}
            {r.monthly != null && ratePct != null && (
              <Row label={`월 상환 · 30년 원리금균등 · 연 ${ratePct}%`} value={`약 ${formatKoreanPrice(r.monthly)}`} />
            )}
            {barTotal > 0 && (
              <div aria-hidden="true">
                <div className="flex h-3.5 rounded-full overflow-hidden bg-brand-line-soft">
                  <i className="bg-brand-navy-line" style={{ width: `${(used / barTotal) * 100}%` }} />
                  <i className="bg-brand-orange" style={{ width: `${(r.available / barTotal) * 100}%` }} />
                </div>
                <div className="mt-1 flex justify-between text-xs text-brand-muted">
                  <span>{own ? "선순위·보증금" : "보증금"} {money(used)}</span>
                  <span>{own ? "추가 가능" : "대출 가능"} {money(r.available)}</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {/* 금감원·은행연합회 안내 문단만 접어 둔다(기본 닫힘) — 같은 글이 단지마다 반복되므로 열었을 때만 그린다(결정 24) */}
      <button
        type="button"
        aria-expanded={notesOpen}
        onClick={() => setNotesOpen((v) => !v)}
        className="no-print text-xs text-brand-navy underline"
        data-testid="consumer-loan-notes-toggle"
      >
        {notesOpen ? "금융사 조건 비교 안내 접기" : "금융사 조건 비교 안내 보기"}
      </button>
      {notesOpen && (
        <div className="space-y-1" data-testid="consumer-loan-notes">
          <p className="text-xs text-brand-muted">
            실제 한도는 소득·신용·기존 대출로 달라져요. 금융사별 조건은{" "}
            <a href="https://finlife.fss.or.kr" target="_blank" rel="noopener noreferrer" className="text-brand-navy underline">금융감독원 금융상품 비교공시</a>
            {" · "}
            <a href="https://portal.kfb.or.kr" target="_blank" rel="noopener noreferrer" className="text-brand-navy underline">은행연합회 소비자포털</a>
            에서 비교해 보세요.
          </p>
        </div>
      )}
      </div>
    </BrandCard>
  );
}
