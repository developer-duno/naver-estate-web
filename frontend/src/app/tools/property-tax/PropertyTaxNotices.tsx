"use client";

import type { HomePropertyTax, PropertyTaxNoticeKey, PropertyTaxResult } from "@/lib/property-tax-types";
import {
  applyOnce, DISCLAIMER_TEXT, RATE_APPLY_CONDITIONS, RATE_APPLY_NO_FIELD,
  SPECIAL_HOUSE_APPLY, SPECIAL_HOUSE_CONDITIONS, SPECIAL_HOUSE_DECREE_NOTE, type HouseCondition,
} from "./shared-texts";

type Tone = "info" | "warn" | "danger";

interface NoticeMessage {
  title: string;
  body: string;
  tone: Tone;
  folds?: { summary: string; items?: HouseCondition[]; text?: string }[]; // 본문 아래 접힌 조건 (세션 604)
}

export const NOTICE_MESSAGES: Record<PropertyTaxNoticeKey, NoticeMessage> = {
  disclaimer: {
    tone: "info",
    title: "이 계산은 참고용입니다",
    body: DISCLAIMER_TEXT,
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
    title: "공시가격의 60%에 세금을 매깁니다",
    body:
      "재산세는 공시가격의 60%에, 종합부동산세는 공제금액을 뺀 나머지의 60%에 세율을 곱합니다. 재산세에서 1세대 1주택으로 인정받는 집은 60% 대신 43~45%를 씁니다. 지금 계산에는 그런 집이 없어 60%로 셈했습니다.",
  },
  "single-house-fair-market-ratio": {
    tone: "info",
    title: "1세대1주택 공정시장가액비율 차등 (43~45%)",
    body:
      "지방세법 시행령 §109 — 1세대1주택자는 재산세 공정시장가액비율을 일반 60%가 아닌 시가표준액 구간별로 차등 적용 (3억 이하 43% / 3억 초과 6억 이하 44% / 6억 초과 45%). 9억 초과 1주택도 45% 적용 (한도 없음). 2025년 납세의무, 2026년 유지. 본 계산기 자동 반영. 종부세 공정시장가액비율은 60% 그대로 유지.",
  },
  "comprehensive-property-tax-credit": {
    tone: "info",
    title: "재산세와 겹치는 세금은 종합부동산세에서 뺐습니다",
    body:
      "같은 집값에 세금이 두 번 붙지 않도록, 종합부동산세에서 이미 낸 재산세를 뺍니다. 재산세 전부가 아니라 종합부동산세를 매기는 금액에 해당하는 만큼만 뺍니다. 공동명의면 내 몫의 재산세로 셈합니다. 1세대 1주택자의 나이·보유기간 세액공제는 이만큼 뺀 뒤의 세금에 적용합니다.",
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
      "다음 두 경우에는 보유기간을 더 길게 인정받아 세액공제율이 올라갑니다. (1) 재개발·재건축으로 헐고 새로 지은 집은 헐린 집을 산 날부터 셉니다. (2) 배우자에게 상속받은 집은 세상을 떠난 배우자가 산 날부터 셉니다(혼인관계증명서 첨부). 신청은 처음에 9월 16~30일에 관할세무서에 합니다. 바뀐 것이 없으면 다음 해에도 이어집니다. 둘 다 해당하면 가장 오래된 취득일을 넣으세요. 정확한 신청 절차는 세무사와 상담하세요.",
  },
  "hold-period-special-planned": {
    tone: "warn",
    title: "⚠ 보유기간 특례 적용 — 9.16~9.30 신청 필수",
    body:
      "원래 집을 산 해부터 세어 보유기간 세액공제를 계산했습니다. 이 공제를 받으려면 처음에 9월 16~30일에 관할세무서에 「1세대 1주택자 보유기간 계산 특례 신청서」를 내야 합니다. 바뀐 것이 없으면 다음 해부터는 안 내도 됩니다. 신청하지 않으면 실제로 나오는 세금이 이 결과와 다를 수 있습니다.",
  },
  "hold-period-special-applied": {
    tone: "info",
    title: "✓ 보유기간 특례 적용 (이미 신청한 것으로 계산)",
    body:
      "9월 16~30일에 신청서를 이미 낸 것으로 보고 보유기간을 다시 계산했습니다. 처음 신청한 뒤 바뀐 것이 없으면 해마다 다시 신청하지 않아도 됩니다. 신청했는지는 홈택스나 관할세무서에서 확인하세요.",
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
  "tax-burden-cap-special-houses-same-price": {
    tone: "warn",
    title: "함께 가진 집은 작년 공시가격이 올해와 같다고 보았습니다",
    body:
      "작년 세금을 다시 셈할 때 함께 가진 집에는 올해 공시가격을 그대로 썼습니다. 그 집의 공시가격이 작년과 많이 다르면 실제 세금과 차이가 날 수 있습니다.",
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
    title: "공동명의는 내 지분만큼만 셈합니다",
    body:
      "종합부동산세는 사람마다 따로 매깁니다. 그래서 공시가격에 내 지분을 곱한 금액으로 셈합니다. 재산세는 집 전체의 세금을 구한 뒤 내 지분만큼 보여 드립니다. 같은 세대가 함께 가진 집은 각자 9억원씩 뺍니다. 부부 공동명의 1주택 특례를 신청하면 한 사람이 가진 것으로 보고 12억원을 빼며, 나이와 보유 기간에 따라 세금을 최대 80%까지 더 줄여 줍니다. 특례는 위 입력 칸에서 켭니다. (종합부동산세법 제8조)",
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
      "같은 세대(배우자, 한집에서 생계를 같이하는 부모·자녀·형제자매)가 함께 가진 집은 종합부동산세에서 1세대 1주택자로 보지 않습니다. 그래서 각자 9억 원을 빼고, 나이·보유 기간 세액공제는 없습니다. 부부 두 사람만 이 집 한 채를 가지고 있고 세대의 다른 사람도 다른 집이 없으면, 「부부 공동명의 1주택자 특례」를 신청(처음에 9월 16~30일 · 바뀐 것이 없으면 다음 해부터는 안 해도 됨)해 한 사람이 집 전체 몫의 세금을 내는 대신 12억 원 공제와 나이·보유 기간 세액공제(신청한 사람 기준)를 받을 수 있습니다. 부모·자녀 등 배우자가 아닌 가족과 함께 가진 집은 이 특례가 없습니다. 위 입력 칸의 「부부 공동명의 1주택자 특례 신청」을 켜고 끄며 두 금액을 견주어 보세요.",
  },
  "corporation-flat-rate-applied": {
    tone: "info",
    title: "법인 단일세율 적용",
    body:
      "법인이 가진 집은 종부세를 한 가지 세율로 냅니다(종합부동산세법 §9② 3호 · 2주택 이하 2.7%, 3주택 이상 5.0%). 9억원·12억원 기본공제도 없습니다. 다만 다음 9가지 법인은 9월 16~30일에 별지 제28호 서식으로 신고하면 일반 누진세율로 낼 수 있습니다. ① 공익법인등(②에 해당하지 않음) ② 공익법인등(공익목적에 직접 사용) ③ 공공주택사업자 ④ 주택조합 ⑤ 정비사업시행자 ⑥ 민간건설임대사업자 ⑦ 도시개발사업시행자(임대주택을 지어 공급해야 하는 도시개발·재정비촉진 사업시행자) ⑧ 사회적기업등 ⑨ 종중. 이 가운데 ②는 공익목적에 직접 쓰는 집만, ⑥·⑦은 민간건설임대주택 2채 이상과 시행령이 정한 집만, ⑧은 설립 목적이 구성원의 주택 공동 사용이거나 취약계층 등의 주거 지원이고 그 목적에 쓰는 집만 가지고 있어야 합니다(종합부동산세법 §9② 1호 · 시행령 §4의4①). 해당하면 위 입력 칸에서 법인 종류를 골라 주세요.",
  },
  "corporation-general-rate-applied": {
    tone: "info",
    title: "법인 9종 일반 누진세율 특례 적용",
    body:
      "고르신 법인 종류에 맞춰 단일세율(2.7%·5.0%) 대신 일반 누진세율로 계산했습니다. 기본공제 9억원과 세부담 상한 150%도 적용합니다. ① 공익법인등(②에 해당하지 않음)은 3주택 이상이면 중과세율이고, ②~⑨는 집 수와 상관없이 기본세율입니다. 별지 제28호 서식과 증빙서류를 내야 하며, 자격은 직접 확인하셔야 합니다. 1세대 1주택자의 12억원 공제와 세액공제(최대 80%)는 법인에는 없습니다.",
  },
  "corporation-no-credit": {
    tone: "warn",
    title: "⚠ 법인은 1주택 공제와 세액공제를 받을 수 없습니다",
    body:
      "법인은 1세대 1주택자의 12억원 공제와 나이·보유기간 세액공제를 받을 수 없습니다(종합부동산세법 §8① · 시행령 §2의3①). 「법인이 가진 집」을 켜면 앞서 넣으신 1주택·나이·보유기간 값은 계산에 넣지 않습니다.",
  },
  "consult-experts": {
    tone: "warn",
    title: "세무사 상담 권장",
    body:
      "이 계산기는 합산배제 신청 자격과 부부 공동명의 1주택자 자격이 되는지는 확인하지 못합니다. 자격은 세무사와 상담하세요.",
  },
  "spouse-joint-single-house-applied": {
    tone: "info",
    title: "부부 공동명의 1주택자 특례 적용",
    body:
      `부부가 함께 가진 집 한 채를 한 사람이 모두 가진 것으로 보고 계산했습니다. 공제는 12억원이고, 나이·보유기간 세액공제는 세금을 내는 사람 기준으로 최대 80%입니다. 세대의 다른 사람에게 집이 없고 배우자에게도 다른 집이 없어야 합니다. ${applyOnce("30")} 혼인관계증명서를 함께 냅니다. 자격이 안 되면 덜 낸 세금을 나중에 낼 수 있으니 세무사와 상담하세요.`,
  },
  "special-houses-applied": {
    tone: "info",
    title: "집이 더 있어도 1세대 1주택으로 셈했습니다",
    body:
      `내 집 한 채 말고 아래 다섯 가지 집을 함께 가졌을 때 쓰는 특례입니다. 함께 가진 집의 공시가격까지 더한 금액에서 12억원을 빼고, 나이와 보유 기간에 따라 세금을 최대 80%까지 줄여 줍니다. ${SPECIAL_HOUSE_APPLY} 이사하느라 잠시 두 집이 된 경우, 정해진 기간 안에 먼저 가진 집을 팔지 않으면 줄여 준 세금에 이자를 붙여 다시 냅니다. 조건에 맞는지는 직접 확인해 주세요.`,
    folds: [{ summary: "조건 보기 (5종)", items: SPECIAL_HOUSE_CONDITIONS, text: SPECIAL_HOUSE_DECREE_NOTE }],
  },
  "special-houses-credit-prorated": {
    tone: "info",
    title: "함께 가진 집의 몫을 뺀 세액공제",
    body:
      "나이·보유기간 세액공제를 셈할 때 이사하느라 잠시 함께 가진 새집, 상속받은 집, 지방 저가주택의 몫은 뺍니다. 몫은 모두 더한 공시가격에서 그 집이 차지하는 비율입니다. 인구감소지역 집(관심지역 포함)과 준공 후 미분양 집의 몫은 2026년 법에서 빼지 않습니다.",
  },
  "special-houses-corp-blocked": {
    tone: "warn",
    title: "⚠ 법인은 특례주택 5종을 쓸 수 없습니다",
    body:
      "1세대 1주택 특례는 개인만 받을 수 있습니다. 「법인이 가진 집」을 켜면 특례주택 5종에 넣으신 값은 계산에 넣지 않습니다.",
  },
  "special-houses-multi-house-blocked": {
    tone: "warn",
    title: "⚠ 2주택 이상을 고르면 특례주택 5종은 계산에 넣지 않습니다",
    body:
      "집 한 채와 특례주택을 함께 가지면 1세대 1주택자로 봅니다. 보유 주택 수를 2주택 이상으로 고르면 이 계산기는 특례주택 5종 칸을 계산에 넣지 않습니다. 합산배제한 집을 빼고 한 채만 남아도 마찬가지로 9억원을 공제해 계산합니다. 법으로는 남은 한 채가 1세대 1주택으로 인정되면 공제가 12억원이라(종합부동산세법 시행령 §2의3②), 그때는 세금이 실제보다 많이 나올 수 있습니다.",
  },
  "special-houses-spouse-joint-priority": {
    tone: "warn",
    title: "⚠ 부부 공동명의 특례를 먼저 적용했습니다",
    body:
      "부부 공동명의 1주택자 특례와 특례주택 5종을 함께 넣으면 부부 공동명의 특례로 계산합니다. 함께 가진 집의 공시가격과 세금은 이 금액에서 빠져 있습니다. 특례주택 5종으로 계산해 보려면 「부부 공동명의 1주택자 특례 신청」을 꺼 주세요. 부부가 각자 내는 금액은 보유 주택 수를 2주택 이상으로 고르고 집마다 내 지분과 함께 넣어 볼 수 있습니다. 이때 원래 집의 재산세는 1주택 혜택 없이 셈하므로, 혜택을 받는 분은 실제보다 많이 나옵니다.",
  },
  "special-houses-price-missing": {
    tone: "warn",
    title: "함께 가진 집의 공시가격을 넣어 주세요",
    body:
      "몇 채인지만 고르고 공시가격을 넣지 않은 집이 있습니다. 지금은 그 집의 세금이 빠져 있어 실제보다 적게 나옵니다.",
  },
  "special-houses-property-tax-general": {
    tone: "info",
    title: "원래 집의 재산세는 일반 세율로 셈했습니다",
    body:
      "다섯 가지 집 가운데 재산세를 매길 때 집 수에서 빠지는 것은 상속받은 지 5년이 안 된 집과 2026년 12월 31일까지 산 인구감소지역 집(관심지역은 2026년에 산 집만) 한 채입니다. 그 밖의 집을 함께 가지면 재산세에서는 1세대 1주택이 아니어서, 공시가격의 43~45%가 아니라 60%에 일반 세율로 매깁니다.",
  },
  "rate-apply-house-not-entered": {
    tone: "warn",
    title: "세율용 칸에는 집 수만 들어갑니다",
    body:
      "「세율을 정할 때 집 수에서 빼는 집 4종」에 넣은 집의 공시가격과 세금은 이 금액에서 빠져 있습니다. 1세대 1주택 특례를 받는 상속주택이나 준공 후 미분양주택이면 5종 칸에도 공시가격과 함께 넣어 주세요(부부 공동명의 1주택자 특례를 켠 동안에는 5종 칸에 넣어도 더해지지 않습니다). 그 밖에는 보유 주택 수를 2주택 이상으로 고르고 집마다 넣어 주세요.",
  },
  "rate-apply-exclusion-applied": {
    tone: "info",
    title: "세율을 정할 때 이 집들은 세지 않았습니다",
    body:
      `집이 많으면 종합부동산세 세율이 올라갑니다. 아래 네 가지 집은 신청하면 세율을 정하는 집 수에서 빠집니다. ${applyOnce("27")} 1세대 1주택 특례와 함께 쓸 수 있습니다. 조건에 맞는지는 직접 확인해 주세요.`,
    folds: [
      { summary: "조건 보기 (4종)", items: RATE_APPLY_CONDITIONS },
      { summary: "이 계산기에 칸이 없는 집", text: RATE_APPLY_NO_FIELD },
    ],
  },
  "rate-apply-exclusion-downgraded": {
    tone: "info",
    title: "✓ 3주택 이상 중과세율이 기본세율로 낮아졌습니다",
    body:
      "특례주택을 뺀 집이 2채 이하라서 중과세율(0.5~5.0%) 대신 기본세율(0.5~2.7%)로 계산했습니다. 세율만 낮아지고, 그 집의 공시가격은 그대로 합산됩니다. 집값까지 빼 주는 합산배제와는 다른 제도이고 함께 쓸 수 있습니다.",
  },
  "rate-apply-exclusion-no-effect": {
    tone: "warn",
    title: "⚠ 특례주택을 넣었지만 세율은 그대로입니다",
    body:
      "원래 가진 집이 2채 이하이면 이미 기본세율이라 달라지지 않습니다. 특례주택을 빼고도 3채 이상이 남으면 세율이 그대로입니다. 신청하는 것이 나은지는 세무사와 상담하세요.",
  },
  "rate-apply-exclusion-corp-blocked": {
    tone: "warn",
    title: "⚠ 법인을 켜면 세율용 집 수 4종은 계산에 넣지 않습니다",
    body:
      "「법인이 가진 집」을 켜면 이 계산기는 세율을 정할 때 집 수에서 빼는 네 가지 집을 셈에 넣지 않습니다.",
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
      "향교재단이나 종교단체(종단) 이름으로 등기된 부동산이라도 실제 주인이 개별 종교단체나 개별 향교이고 세금을 피하려고 그렇게 등기한 것이 아니면, 실제 주인이 종부세를 따로 신고할 수 있습니다(조세특례제한법 §104조의13). 세율과 계산 방법은 같고, 재단 것과 합쳐서 세금이 커지는 일을 피할 수 있습니다.",
  },
  "religious-filing-deadline": {
    tone: "warn",
    title: "⚠ 향교·종교단체 — 9월에 신고해야 적용",
    body:
      "해마다 9월 16~30일에 관할세무서에 「향교 및 종교단체 종합부동산세 과세특례 신고서」(별지 제64호의13서식)를 내야 합니다. 다음 해부터 소유 관계가 그대로면 실제 주인임을 보여 주는 서류는 빼도 되지만, 신고서는 해마다 냅니다(조세특례제한법 시행령 §104조의13). 신고하지 않으면 재단이 가진 것으로 합쳐서 세금이 나옵니다.",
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
            <p className={styles.body}>{lead + msg.body}</p>
            {/* 접는 줄 모양은 PropertyTax2027Note 와 같다(누르는 높이 44px) — 마지막 줄이 닫혔을 땐 줄 높이만큼 남는 아래 여백을 당긴다 */}
            {msg.folds?.map((fold) => (
              <details key={fold.summary} className={`group last:[&:not([open])]:-mb-2 ${styles.body}`}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                  <span>{fold.summary}</span>
                  <span aria-hidden className="transition-transform group-open:rotate-180">
                    ▾
                  </span>
                </summary>
                {fold.items && (
                  <ul className="list-disc space-y-1 pl-4">
                    {fold.items.map((c) => <li key={c.label}><strong>{c.label}</strong>: {c.text}</li>)}
                  </ul>
                )}
                {fold.text && <p className={fold.items ? "mt-1" : undefined}>{fold.text}</p>}
              </details>
            ))}
          </div>
        );
      })}
    </div>
  );
}
