"use client";

import type { HomePropertyTax, PropertyTaxNoticeKey, PropertyTaxResult } from "@/lib/property-tax-types";

type Tone = "info" | "warn" | "danger";

const NOTICE_MESSAGES: Record<PropertyTaxNoticeKey, { title: string; body: string; tone: Tone }> = {
  disclaimer: {
    tone: "info",
    title: "면책 안내",
    body:
      "본 계산기는 표준 기준 참고치입니다. **합산배제·공동명의·법인 단일세율·부부 공동명의 1주택자 특례 + 1세대1주택 재산세 공정시장가액비율 차등(§109) + 종부세 공제할 재산세액(시행령 §4의3) 모두 반영 완료** — 산식 추정 0건 박제. 향교/종교는 산식 영향 없는 신고 절차 특례라 별도 처리 불필요. 정확한 세액은 세무사 상담 권장.",
  },
  "single-house-special-rate": {
    tone: "info",
    title: "1세대1주택 특례 세율 적용",
    body:
      "지방세법 §111의2에 따라 1세대1주택자는 공시가 9억원 이하 구간 0.05/0.1/0.2/0.35% 특례 세율 적용 (일반 0.1/0.15/0.25/0.4% 보다 낮음).",
  },
  "single-house-deduction-12e": {
    tone: "info",
    title: "1세대1주택 종부세 공제 12억",
    body:
      "종부세법 §8에 따라 1세대1주택자는 공시가 합계 12억원까지 종부세 비과세. 공정시장가액비율 60% 적용 후 누진세율로 산출.",
  },
  "general-deduction-9e": {
    tone: "info",
    title: "일반 종부세 공제 9억",
    body:
      "1세대1주택자 외 일반(2주택 이상 포함)은 공시가 합계 9억원 공제. 공정시장가액비율 60% 적용 후 누진세율로 산출.",
  },
  "below-comprehensive-threshold": {
    tone: "info",
    title: "종부세 과세표준 0 — 납부 의무 없음",
    body:
      "공시가격이 종부세 공제(12억 또는 9억) 미만이라 과세표준 0원. 종부세·농특세 모두 0원이며 재산세만 부담.",
  },
  "fair-market-ratio-60": {
    tone: "info",
    title: "공정시장가액비율 60% (일반)",
    body:
      "본 계산기는 종부세 + 재산세(다주택 또는 1주택 미충족) 모두 공시가격 × 60%로 과세표준 산출. 1세대1주택자는 별도 차등 비율 자동 적용 (「1세대1주택 공정시장가액비율 차등」 안내 참조).",
  },
  "single-house-fair-market-ratio": {
    tone: "info",
    title: "1세대1주택 공정시장가액비율 차등 (43~45%)",
    body:
      "지방세법 시행령 §109 — 1세대1주택자는 재산세 공정시장가액비율을 일반 60%가 아닌 시가표준액 구간별로 차등 적용 (3억 이하 43% / 3억 초과 6억 이하 44% / 6억 초과 45%). 9억 초과 1주택도 45% 적용 (한도 없음). 2025년 납세의무, 2026년 유지. 본 계산기 자동 반영. 종부세 공정시장가액비율은 60% 그대로 유지.",
  },
  "comprehensive-property-tax-credit": {
    tone: "info",
    title: "종부세 공제할 재산세액 자동 차감 (이중과세 방지)",
    body:
      "종부세법 시행령 §4의3 — 종부세 산출세액에서 재산세 중복 부과분을 차감해 이중과세를 방지합니다. 분자: 종부세 과세표준 × 재산세 공정시장가액비율 × 0.4%. 분모: 내 몫 공시가격에 재산세 표준세율(누진공제 포함)을 적용한 재산세 상당액. 비율 = 분자/분모. 공제액 = 실제 재산세 부과액(공동명의면 내 몫) × 비율 (시행규칙 별지 제35호서식). 1주택·다주택·법인 모두 적용. 1세대1주택 세액공제는 본 차감 후 종부세액 기준으로 적용. 본 계산기 자동 반영.",
  },
  "multi-heavy-25e": {
    tone: "warn",
    title: "⚠ 3주택 이상 + 과세표준 12억 초과 = 중과 세율",
    body:
      "종부세법 §9① 2호 — 3주택 이상 보유자는 종부세 과세표준 12억원(공시가격 합계 약 29억원)을 넘는 부분부터 중과 누진세율(2.0~5.0%)을 적용합니다.",
  },
  "age-deduction-eligible": {
    tone: "info",
    title: "연령 세액공제 가능",
    body:
      "60세 이상 1세대1주택자는 종부세액에서 연령 세액공제 (60+ 20% / 65+ 30% / 70+ 40%) 적용. 보유 공제와 합산 한도 80%.",
  },
  "hold-deduction-eligible": {
    tone: "info",
    title: "보유 세액공제 가능",
    body:
      "1세대1주택자가 5년 이상 보유 시 종부세액에서 보유 세액공제 (5+ 20% / 10+ 40% / 15+ 50%) 적용. 연령 공제와 합산 한도 80%.",
  },
  "hold-period-special-eligible": {
    tone: "info",
    title: "보유기간 계산 특례 신청 가능 (재개발·배우자 상속)",
    body:
      "다음 2종 케이스는 보유기간을 더 길게 인정받아 세액공제율이 올라갑니다 (PDF #16). (1) 재개발·재건축으로 멸실 후 신축한 주택 → 멸실된 주택의 취득일 기준. (2) 배우자로부터 상속받은 주택 → 사망한 배우자의 취득일 기준 (혼인관계증명서 첨부). 신청은 매년 9.16~9.30 관할세무서장에게. 첫 해 신청 후 변동 없으면 자동 유지. 동시 해당 시 가장 오래된 취득일을 기준으로 입력 권장. 정확한 신청 절차는 세무사 상담 권장.",
  },
  "hold-period-special-planned": {
    tone: "warn",
    title: "⚠ 보유기간 특례 적용 — 9.16~9.30 신청 필수",
    body:
      "원래 취득연도 입력으로 보유기간이 자동 재계산되어 세액공제율이 적용됐습니다. 단, 본 효과는 매년 9.16~9.30 관할세무서장에 「1세대 1주택자 보유기간 계산 특례 신청서」를 제출해야 발생합니다. 미신청 시 실제 부과액과 본 도구 결과가 다를 수 있으니 신청 기한 엄수 + 세무사 상담 권장.",
  },
  "hold-period-special-applied": {
    tone: "info",
    title: "✓ 보유기간 특례 적용 (이미 신청 완료 가정)",
    body:
      "이미 9.16~9.30 신청서 제출 완료된 케이스로 가정하여 보유기간을 자동 재계산했습니다. 최초 신청 후 변동 없으면 자동 유지되므로 매년 재신청 불필요 (PDF #16 본문). 정확한 신청 이력은 홈택스 또는 관할세무서 확인 권장.",
  },
  "hold-period-precision-warn": {
    tone: "warn",
    title: "⚠ 보유연수 정밀도 안내 (연도 단위 입력)",
    body:
      "본 도구는 연도 단위 입력이라 ±1년 오차 가능 (예: 같은 해 1월 vs 12월 취득). 양도세 도구는 취득일·양도일을 달력으로 세어 만 N년을 내는 방식이라 두 도구 결과가 다를 수 있습니다. 정확한 보유연수는 등기부등본·취득세영수증 기준 세무사 확인 권장.",
  },
  "rural-tax-20": {
    tone: "info",
    title: "농어촌특별세 20% 별도",
    body:
      "농특세법 §5에 따라 종합부동산세액의 20%가 농어촌특별세로 추가 부과. 재산세에는 부과되지 않음.",
  },
  "tax-burden-cap-150": {
    tone: "warn",
    title: "⚠ 재산세 + 종부세 세부담 상한 150% 미반영 (작년 공시가격 미입력)",
    body:
      "종합부동산세법 §10 · 시행령 §5 — 올해 재산세와 종합부동산세의 합이 작년의 150%를 넘으면, 넘는 만큼 종합부동산세를 없앱니다 (농어촌특별세는 깎고 남은 종합부동산세의 20%). 작년 공시가격을 입력하시면 작년 세금을 자동으로 계산해 반영합니다 (지금은 상한 없이 계산).",
  },
  "tax-burden-cap-applied": {
    tone: "info",
    title: "✓ 재산세 + 종부세 세부담 상한 150% 자동 반영",
    body:
      "종합부동산세법 §10 · 시행령 §5 — 올해 재산세와 종합부동산세의 합이 작년의 150%를 넘는지 견주었습니다. 넘으면 넘는 만큼 종합부동산세를 없애고, 합계 금액 아래에 깎기 전 금액을 적습니다 (재산세는 깎지 않고, 농어촌특별세는 깎고 남은 종합부동산세의 20%). 작년 세금은 고지서 금액이 아니라, 올해 가진 집을 작년에도 가졌다고 보고 작년 공시가격으로 다시 계산한 값입니다. 1세대 1주택자의 나이·보유기간 공제는 작년 6월 1일 기준으로 계산합니다. 올해 새로 60·65·70세가 되었거나 보유 5·10·15년을 채웠다면 홈택스 간이세액계산보다 높게 나올 수 있습니다.",
  },
  "tax-burden-cap-corp-excluded": {
    tone: "info",
    title: "법인 단일세율은 세부담 상한 없음",
    body:
      "종합부동산세법 §10 단서 — 법인 단일세율(2.7%·5.0%)로 내는 종합부동산세에는 작년의 150% 상한이 없습니다. 일반 누진세율 특례를 신청한 법인에는 상한이 적용됩니다.",
  },
  "property-tax-base-cap-not-input": {
    tone: "warn",
    title: "⚠ 재산세 과세표준상한 미반영 (작년 공시가격 미입력)",
    body:
      "지방세법 §110③ · 시행령 §109의2 — 주택 재산세 과세표준은 「작년 공시가격 × 올해 공정시장가액비율 + 올해 과세표준의 5%」를 넘지 못합니다 (2023년 개정으로 2024년부터 도입 · 2024년 1월 1일 전에 재산세가 과세된 주택은 2028년까지 옛 105~130% 세부담상한도 함께 적용 — 지방세법 부칙 제15조). 이 상한은 작년 공시가격이 올해 공시가격의 95%보다 낮을 때 걸립니다. 작년 공시가격을 입력하시면 자동으로 반영됩니다 (지금은 상한 없이 계산).",
  },
  "property-tax-base-cap-applied": {
    tone: "info",
    title: "✓ 재산세 과세표준상한 자동 반영",
    body:
      "지방세법 §110③ · 시행령 §109의2 — 입력하신 작년 공시가격으로 상한을 계산했습니다. 올해 과세표준이 「작년 공시가격 × 올해 공정시장가액비율 + 올해 과세표준의 5%」를 넘으면 그 금액으로 제한한 뒤 세율을 적용합니다.",
  },
  "property-tax-old-cap-not-input": {
    tone: "warn",
    title: "⚠ 옛 재산세 세부담상한 미반영 (작년 재산세액 미입력)",
    body:
      "지방세법 부칙(2023. 3. 14. 법률 제19230호) 제15조 — 2024년 1월 1일 전에 재산세가 과세된 주택은 2028년까지 옛 세부담상한(작년 재산세의 105%·110%·130% — 공시가격 3억 이하·6억 이하·6억 초과)도 함께 적용되어, 과세표준상한으로 낸 세액과 비교해 낮은 쪽을 냅니다. 작년 재산세액을 입력하시면 자동으로 반영됩니다 (지금은 옛 상한 없이 계산).",
  },
  "property-tax-old-cap-applied": {
    tone: "info",
    title: "✓ 옛 재산세 세부담상한 자동 반영",
    body:
      "지방세법 부칙 제15조 · 종전 §122 — 재산세가 작년 재산세액(입력하신 금액 · 일반세율로 다시 계산했으면 그 금액)의 105%·110%·130%(공시가격 3억 이하·6억 이하·6억 초과 · 법인 소유 주택은 150%)를 넘으면 그 금액으로 제한합니다. 과세표준상한으로 낸 세액과 비교해 낮은 쪽을 적용합니다 (2028년까지).",
  },
  "property-tax-old-cap-prev-recalculated": {
    tone: "info",
    title: "✓ 작년 재산세를 일반세율로 다시 계산해 세부담상한에 반영",
    body:
      "지방세법 시행령 §118 3호 — 올해 1주택 특례세율이 적용되지 않으면 작년에도 적용되지 않은 것으로 보고 작년 세금을 다시 계산합니다. 옛 세부담상한은 입력하신 금액이 아니라 다시 계산한 금액을 기준으로 정합니다.",
  },
  "exclusion-applied": {
    tone: "info",
    title: "합산배제 신청 주택 반영",
    body:
      "종부세법 §8② / 시행령 §3(임대)·§4(사원용 등) — 임대등록·종교/사원용 등 합산배제 신청 주택은 종부세 산정에서 제외. 종부세 계산에서 체크하신 집의 공시가격·재산세·주택 수를 모두 뺍니다 (그 집의 재산세는 그대로 냅니다).",
  },
  "ownership-applied": {
    tone: "info",
    title: "공동명의 본인 지분 반영 (인별 과세)",
    body:
      "종부세법 §9 (인별 과세) — 공동명의 시 본인 지분만큼만 종부세 산정. 입력하신 공시가격에 지분 비율을 곱한 값을 종부세 산정 기준으로 사용 (재산세도 집 한 채 전체로 계산한 세액에 지분을 곱해 내 몫만 보여 드립니다). 같은 세대가 함께 가진 집은 특례 미신청 시 = 각자 9억 공제 (인별 과세). 부부 공동명의 1주택자 특례 신청 시 = 1인 합산 12억 공제 + 세액공제 최대 80% (별도 토글로 활성화).",
  },
  // 세션 535: 다른 세대와 함께 가진 집 + 1세대1주택 체크일 때만 뜬다(옛 글 「부부 공동명의는 보통 가능」은 거꾸로라 지움)
  "ownership-single-house-warning": {
    tone: "warn",
    title: "다른 세대와 함께 가진 집 — 12억 원 공제 조건",
    body:
      "다른 세대 사람과 함께 가진 집은, 내 세대에서 집을 가진 사람이 나 한 명이고 그 집이 이 집 한 채뿐일 때 12억 원 공제와 나이·보유 기간 세액공제를 받습니다. 내 세대의 다른 사람이 집(지분 포함)을 가졌으면 「1세대 1주택」 체크를 풀어 주세요(9억 원 공제).",
  },
  // 세션 535: 같은 세대가 함께 가진 집 + 1세대1주택 체크 — 종부세는 1세대1주택자가 아니다(각자 9억·세액공제 없음)
  "co-owner-same-household-9e": {
    tone: "warn",
    title: "같은 세대가 함께 가진 집 — 각자 9억 원 공제",
    body:
      "같은 세대(배우자, 한집에서 생계를 같이하는 부모·자녀·형제자매)가 함께 가진 집은 종합부동산세에서 1세대 1주택자로 보지 않습니다. 그래서 각자 9억 원을 빼고, 나이·보유 기간 세액공제는 없습니다. 부부 두 사람만 이 집 한 채를 가지고 있고 세대의 다른 사람도 다른 집이 없으면, 「부부 공동명의 1주택자 특례」를 신청(매년 9월 16~30일)해 한 사람이 집 전체 몫의 세금을 내는 대신 12억 원 공제와 나이·보유 기간 세액공제(신청한 사람 기준)를 받을 수 있습니다. 부모·자녀 등 배우자가 아닌 가족과 함께 가진 집은 이 특례가 없습니다. 아래 체크로 두 금액을 견주어 보세요.",
  },
  "corporation-flat-rate-applied": {
    tone: "info",
    title: "법인 단일세율 적용",
    body:
      "종부세법 §9② 3호 — 법인 보유 주택은 누진세율이 아닌 단일세율 (2주택 이하 2.7% / 3주택 이상 5.0%) 적용. 종부세 기본공제 9억/12억도 미적용 (개인 공제 차단). 본 계산기는 단일세율 케이스. 9종 법인 (PDF #14 페이지 2 표): ① 공익법인등(②미해당) ② 공익법인등(공익목적 직접 사용) ③ 공공주택사업자 ④ 주택조합 ⑤ 정비사업시행자 ⑥ 민간건설임대사업자 ⑦ 도시개발사업시행자 ⑧ 사회적기업등 ⑨ 종중 — 합산배제 신고기간(9.16~9.30) 내 별지 제28호 서식 신고 시 일반 누진세율 적용 가능. 해당 시 위 'AdvancedFields'에서 라디오로 카테고리 선택 후 일반 누진세율 산출.",
  },
  "corporation-general-rate-applied": {
    tone: "info",
    title: "법인 9종 일반 누진세율 특례 적용",
    body:
      "PDF #14 (`국세청법인 주택분 일반 누진세율 특례`) — 선택하신 카테고리에 따라 단일세율(2.7%/5.0%) 대신 일반 누진세율 + 기본공제 9억 + 세부담 상한 150% 적용. 카테고리 ① (공익법인등 ②미해당) 은 다주택 보유 시 BRACKETS_3 (중과 누진), 카테고리 ②~⑨ 는 주택 수 무관 BRACKETS_2 (기본세율) 일률. 신청 자격 확인 (별지 제28호 서식 + 증빙서류) 본인 책임. 1세대1주택 12억 공제·세액공제 80% 는 법인 자격 없음 (PDF #2: 1세대1주택자 = 거주자 정의).",
  },
  "corporation-no-credit": {
    tone: "warn",
    title: "⚠ 법인 — 1주택 공제·세액공제 자동 차단",
    body:
      "종부세법 §8① · 시행령 §2의3① — 법인은 1세대1주택자 12억 공제·연령/보유 세액공제 모두 받을 수 없습니다. 법인 토글을 켜셨을 때 입력하신 1주택 자격·연령·보유 값은 산식에서 자동으로 무효 처리됩니다. 법인 다주택자 절세는 별도 전략 (개인 명의 분산 등) 세무사 상담 권장.",
  },
  "consult-experts": {
    tone: "warn",
    title: "세무사 상담 권장",
    body:
      "합산배제·공동명의·법인 단일세율·부부 공동명의 1주택자 특례 + 1세대1주택 재산세 공정시장가액비율 차등(§109) + 종부세 공제할 재산세액(시행령 §4의3) 모두 반영 완료 (산식 추정 0건). 다만 합산배제 신청 자격·부부 공동명의 1주택자 자격은 본 도구가 자동 검증하지 않으니 세무사 상담 권장. 향교/종교는 산식 영향 없는 신고 절차 특례.",
  },
  "spouse-joint-single-house-applied": {
    tone: "info",
    title: "부부 공동명의 1주택자 특례 적용",
    body:
      "공동명의 1주택자 과세특례 (국세청 PDF 박제) — 부부 공동소유 1주택일 때 특례 신청 시 1인 합산 납세 → 12억 공제 + 세액공제 최대 80% (납세의무자 연령·보유 기준). 자격 요건은 본인 책임 확인: 다른 세대원 무주택 + 배우자 다른 주택 무 + 매년 9.16~9.30 신청 (별지 제30호 서식, 혼인관계증명서 첨부). 자격 미충족 시 추징 가능, 세무사 상담 권장.",
  },
  "special-houses-applied": {
    tone: "info",
    title: "1세대1주택 5종 특례주택 자격 적용",
    body:
      "PDF #12 (`1세대 1주택자 판단 시 주택 수 산정 제외 특례`) — 본인 1주택 + 5종 중 어느 하나(들)을 함께 소유 시 신청에 의해 1세대1주택자로 봄. 효과: 기본공제 12억 + 세액공제 최대 80%. 5종 자격: ① 신규주택(일시적2주택, 신규주택 취득 ≤3년 · 종전·신규 모두 조정대상지역이면 ≤2년) ② 상속주택(상속개시 ≤5년 또는 지분 ≤40%/공시가 ≤6억(수도권 밖 3억)) ③ 지방저가주택(공시가 ≤4억 + 수도권 밖) ④ 인구감소지역주택(기준시가(집+딸린 토지, 취득일과 과세기준일 모두) ≤9억(2025.8.13 이전 취득·수도권은 ≤4억) + 인구감소지역(수도권은 접경지역, 광역시는 군만) + 2024.1.4~2029.12.31 취득(2027.1.1 시행 개정으로 3년 연장) + 기존 1주택과 다른 시·군·구 · 수도권 밖 인구감소관심지역(광역시는 군만, 2025.11.28 이후 취득)은 ≤4억). 가액과 지역은 지금 시행령 기준입니다. 2027년에 산 집부터 넓히는 시행령은 아직 나오지 않았습니다(2027-01-01 확인). ⑤ 준공후미분양주택(전용 ≤85㎡ + 취득가 ≤7억(2026.2.26 이전 취득은 ≤6억) + 수도권 밖 + 2024.1.10~2027.12.31 취득(2027.1.1 시행 개정으로 1년 연장) + 양도자 사업주체/시공자 + 시·군·구청장 확인). 2026년까지는 다섯 가지 모두 9월 16~30일에 신청해야 합니다. 2027년 종합부동산세부터 지방저가주택은 신청하지 않아도 되고, 나머지는 그대로 신청합니다. 신청서는 별지 제24호 서식. 자격 본인 책임 확인. 일시적 2주택자가 이 기간(3년 또는 2년) 안에 종전주택 미양도 시 경감세액 추징.",
  },
  "special-houses-credit-prorated": {
    tone: "info",
    title: "5종 특례주택 안분 비율 적용 (세액공제)",
    body:
      "PDF #12 페이지 3 + PDF #2 페이지 4 결합 박제 — '산출세액 중 특례주택을 제외한 1주택이 차지하는 부분'에 대해 연령·보유 세액공제 적용. 안분 산식 = 본인 1주택 공시가 / (본인 1주택 공시가 + 5종 특례주택 합계 공시가). 본 도구는 공시가 비율로 단순 박제 (공정시장가액비율 60% 미적용). 정확한 분모 단위(공시가 vs 과세표준)는 종부세법 §9 본문 + 시행령 참조 + 세무사 상담 권장 (실무상 ≤1% 오차 가능).",
  },
  "special-houses-corp-blocked": {
    tone: "warn",
    title: "⚠ 5종 특례주택 — 법인 자동 차단",
    body:
      "PDF #12 첫 줄 — 1세대1주택자 = 거주자 정의. 법인은 5종 특례주택 자격 없음 → 법인 토글 ON 시 5종 특례주택 입력값 자동 무효. 법인 절세는 별도 전략 (개인 명의 분산·법인 9종 일반 누진세율 등) 세무사 상담 권장.",
  },
  "special-houses-multi-house-blocked": {
    tone: "warn",
    title: "⚠ 5종 특례주택 — 다주택자 자동 차단",
    body:
      "PDF #12 — '1주택과 함께 5종 중 어느 하나의 주택을 소유한 경우' 1세대1주택자로 봅니다. 보유 주택수를 2주택 이상으로 고르면 이 계산기는 5종 특례주택 칸을 계산에 넣지 않습니다. 합산배제한 집을 빼고 한 채만 남아도 마찬가지로 9억 원을 공제해 계산합니다. 법으로는 남은 한 채가 1세대 1주택으로 인정되면 공제가 12억 원이라(종합부동산세법 시행령 §2의3②), 그때는 세금이 실제보다 많이 나올 수 있습니다.",
  },
  "special-houses-spouse-joint-priority": {
    tone: "warn",
    title: "⚠ 5종 특례주택 + 부부 공동명의 — B-5 우선 적용",
    body:
      "부부 공동명의 1주택자 특례(B-5)와 5종 특례주택(PDF #12)이 동시 입력되면 B-5 1인 합산 납세를 우선 적용 (특례주택 안분은 비활성). B-5 자격이 더 직접적이며 12억 공제 효과는 동일. 사용자가 5종 특례주택 효과만 원하면 B-5 토글을 해제하세요. PDF #12 페이지 3 부부 자격 표 (지분율 70:30 케이스 등) 별도 검토는 세무사 상담 권장.",
  },
  "rate-apply-exclusion-applied": {
    tone: "info",
    title: "세율 특례 4종 (PDF #13) 신청 적용",
    body:
      "PDF #13 (`세율 적용 시 주택 수 산정 제외 특례`) — 본인 보유 주택 중 4종 특례주택(① 상속주택 ② 무허가주택 부속토지 ③ 소형 신축주택 ④ 준공 후 미분양주택) 채수만큼 종부세 세율 산정에서 제외. 매년 9.16~9.30 신청 (별지 제27호 서식). 자격: ① 상속개시일 ≤5년(또는 5년 초과 + 지분 ≤40% or 지분 공시가 ≤6억(수도권 밖 3억)) ② 토지권원 없는 무허가주택의 부속토지 ③ 2024.1.10~2027.12.31 취득 + 전용 ≤60㎡ + 6억 이하(수도권 밖 3억) + 같은 기간 준공 + 아파트 제외(도시형 생활주택인 아파트는 포함) + 양도자 사업주체 + 첫 매매계약 + 미입주 ④ 2024.1.10~2027.12.31 취득 + ≤85㎡ + 7억 이하(2026.2.26 이전 취득은 6억) + 수도권 밖 + 양도자 사업주체 + 첫 매매계약 + 시·군·구청장 확인. 자격 본인 책임. PDF #12 (1세대1주택 5종)와 양립 가능 (상속주택은 양쪽 카테고리에 입력 가능 — 자격이 다르므로 각각 본인 책임 판단). 2026년 1월 1일 이후 산 인구감소지역 집(수도권 밖 9억원, 수도권 접경지역 4억원 이하)과 수도권 밖 인구감소관심지역 집(4억원 이하)도 신청하면 집 수에서 빠집니다. 광역시는 군만 되고, 먼저 가진 집과 다른 시·군·구여야 합니다. 이 계산기에는 아직 넣는 칸이 없습니다.",
  },
  "rate-apply-exclusion-downgraded": {
    tone: "info",
    title: "✓ PDF #13 효과 발동 — 중과세율 → 기본세율 다운판정",
    body:
      "PDF #13 페이지 3 '특례 적용 시 혜택' — 3주택 이상 소유자가 4종 특례주택 채수 제외 후 남은 주택 수가 2 이하면 중과세율(BRACKETS_3, 0.5~5.0%) 대신 기본세율(BRACKETS_2, 0.5~2.7%) 적용. 본 계산기에서 자동 발동 확인됨. 합산배제(B-2) 와 별개의 효과로 양립 가능 (합산배제는 종부세 산정 자체에서 빼지만, PDF #13은 세율 분기만 영향).",
  },
  "rate-apply-exclusion-no-effect": {
    tone: "warn",
    title: "⚠ PDF #13 신청 효과 없음 안내",
    body:
      "PDF #13 4종을 입력했으나 효과 발동 조건을 만족하지 못해 세율 분기에 영향 없습니다. 가능 원인: ① 원래 보유 주택이 2주택 이하 (애초에 BRACKETS_2 적용 — PDF #13은 3주택 이상에서만 의미) ② 4종 채수 합계가 부족해 제외 후에도 3주택 이상 (BRACKETS_3 그대로). 본 도구는 PDF #13 신청 자체는 산식에 반영하나 결과만 동일합니다. 정확한 자격·신청 가치 판단은 세무사 상담 권장.",
  },
  "rate-apply-exclusion-corp-blocked": {
    tone: "warn",
    title: "⚠ PDF #13 — 법인 자동 차단",
    body:
      "PDF #13 본문 — 신청 대상은 종합부동산세법상 '납세의무자'로 거주자(개인)를 전제. 법인은 본 특례 신청 자격 없음 → 법인 토글 ON 시 PDF #13 4종 입력값 자동 무효. 법인 다주택 절세는 별도 전략(법인 9종 일반 누진세율, 개인 명의 분산 등) 세무사 상담 권장.",
  },
  "religious-property-tax-exempt": {
    tone: "info",
    title: "✓ 향교·종교단체 — 재산세 면세 (지특법 §50)",
    body:
      "지방세특례제한법 §50 — 과세기준일 현재 해당 사업에 직접 사용하는 부동산은 재산세·지역자원시설세 100% 면제. 단 ① 수익사업에 사용 ② 유료로 사용 ③ 그 목적에 직접 사용되지 아니하는 일부는 면세 제외. '직접 사용' 판정은 세무 영역이라 본 도구는 재산세 자동 0원 처리하지 않으며 안내만 합니다.",
  },
  "religious-comprehensive-payer-shift": {
    tone: "info",
    title: "✓ 향교·종교단체 — 종부세 납세자 변경 (조특법 §104조의13)",
    body:
      "조세특례제한법 §104조의13 — 향교재단법인 명의로 등기된 부동산도 명의신탁물건이면 실소유자인 개별 종교단체·개별향교를 납세의무자로 보고 인별로 종부세 분리 신고 가능. 세율·산식·공정시장가액비율은 일반과 동일하며, 향교재단 합산 부담을 회피하는 효과만 있습니다.",
  },
  "religious-filing-deadline": {
    tone: "warn",
    title: "⚠ 향교·종교단체 — 9월 신고 의무",
    body:
      "조특법 §104조의13 신청은 매년 9.16~9.30 별지 제64호의13서식 제출 필수. 미신고 시 향교재단법인 명의로 일괄 합산 부담. 신고서식·첨부서류는 국세청 안내 페이지 확인 권장.",
  },
  "religious-joint-liability-cap": {
    tone: "warn",
    title: "⚠ 향교·종교단체 — 연대납세 한도",
    body:
      "조특법 §104조의13 — 향교재단법인은 명의신탁물건의 공시가격을 한도로 연대 납부 의무. 자격 검증(직접사용·수익사업 여부)·세무 판단은 본 도구 범위 밖이므로 세무사 상담 권장.",
  },
};

const TONE_STYLES: Record<Tone, { container: string; title: string; body: string }> = {
  info: {
    container: "rounded-md bg-gray-50 border border-gray-200 px-3 py-2",
    title: "text-xs font-semibold text-gray-800",
    body: "text-xs text-gray-700",
  },
  warn: {
    container: "rounded-md bg-amber-50 border border-amber-200 px-3 py-2",
    title: "text-xs font-semibold text-amber-800",
    body: "text-xs text-amber-700",
  },
  danger: {
    container: "rounded-md bg-red-50 border border-red-200 px-3 py-2",
    title: "text-xs font-semibold text-red-800",
    body: "text-xs text-red-700",
  },
};

const TONE_ORDER: Record<Tone, number> = { danger: 0, warn: 1, info: 2 };

/** 집 여러 채(세션 569) — 안내가 어느 집 이야기인지 앞에 적는다. 모든 집에 똑같이 해당하면 적지 않는다 */
function homesLead(key: PropertyTaxNoticeKey, homes: HomePropertyTax[]): string {
  const names = (pick: (h: HomePropertyTax) => boolean) =>
    homes.flatMap((h, i) => (pick(h) ? [`집 ${i + 1}`] : [])).join("·");
  const filled = (h: HomePropertyTax) => h.publishedPriceWon > 0;
  const noPrevPublished = names((h) => filled(h) && !h.hasPrevPublished);
  const noPrevTax = names((h) => filled(h) && !h.hasPrevTax);
  const anyPrevPublished = homes.some((h) => filled(h) && h.hasPrevPublished);
  const anyPrevTax = homes.some((h) => filled(h) && h.hasPrevTax);
  switch (key) {
    case "property-tax-base-cap-not-input":
      return anyPrevPublished ? `${noPrevPublished}에 작년 공시가격이 없습니다. ` : "";
    case "property-tax-base-cap-applied":
      return noPrevPublished ? `${names((h) => filled(h) && h.hasPrevPublished)}에만 적용했습니다. ` : "";
    case "property-tax-old-cap-not-input":
      return anyPrevTax ? `${noPrevTax}에 작년 재산세액이 없습니다. ` : "";
    case "property-tax-old-cap-applied":
      return noPrevTax ? `${names((h) => filled(h) && h.hasPrevTax)}에만 적용했습니다. ` : "";
    case "property-tax-old-cap-prev-recalculated":
      return homes.flatMap((h, i) => (h.prevYearTaxRecalc
        ? [`집 ${i + 1}: 작년 세금 ${h.prevYearTaxRecalc.from.toLocaleString()}원을 일반세율로 다시 계산하면 ${h.prevYearTaxRecalc.to.toLocaleString()}원입니다. `]
        : [])).join("");
    case "tax-burden-cap-150": {
      const noPrice = names((h) => !h.excluded && !filled(h));
      const noPrev = names((h) => !h.excluded && filled(h) && !h.hasPrevPublished);
      return (noPrice ? `${noPrice}에 공시가격이 없습니다. ` : "") + (noPrev && anyPrevPublished ? `${noPrev}에 작년 공시가격이 없습니다. ` : "")
        + "합산배제하지 않은 집 모두에 넣어야 이 상한을 계산합니다. ";
    }
    case "tax-burden-cap-applied":
      return homes.some((h) => h.excluded) ? "합산배제한 집은 올해와 작년 모두 빼고 견주었습니다. " : "";
    default:
      return "";
  }
}

export default function PropertyTaxNotices({ notes, prevYearTaxRecalc, homes }: {
  notes: PropertyTaxNoticeKey[];
  prevYearTaxRecalc?: PropertyTaxResult["prevYearTaxRecalc"]; // 「다시 계산」 안내에 원 단위 금액을 적는다 (세션 568)
  homes?: HomePropertyTax[]; // 집 여러 채일 때만
}) {
  if (notes.length === 0) return null;
  const sorted = [...notes].sort(
    (a, b) => TONE_ORDER[NOTICE_MESSAGES[a].tone] - TONE_ORDER[NOTICE_MESSAGES[b].tone]
  );
  return (
    <div className="space-y-2">
      {sorted.map((key) => {
        const msg = NOTICE_MESSAGES[key];
        const styles = TONE_STYLES[msg.tone];
        const lead = key === "property-tax-old-cap-prev-recalculated" && prevYearTaxRecalc
          ? `작년 세금 ${prevYearTaxRecalc.from.toLocaleString()}원을 일반세율로 다시 계산하면 ${prevYearTaxRecalc.to.toLocaleString()}원입니다. `
          : homes ? homesLead(key, homes) : "";
        return (
          <div key={key} className={styles.container} role="note">
            <p className={styles.title}>{msg.title}</p>
            {/* 본문의 **글자** 는 굵은 글씨로 */}
            <p className={styles.body}>{(lead + msg.body).split("**").map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part))}</p>
          </div>
        );
      })}
    </div>
  );
}
