import type { Metadata } from "next";
import Link from "next/link";
import PropertyTaxCalculator from "./PropertyTaxCalculator";
import PropertyTax2027Note from "./PropertyTax2027Note";
import HowItWorks from "@/components/tools/HowItWorks";
import LawChangeNote from "@/components/tools/LawChangeNote";
import { todayKST } from "@/lib/broker/deadlines";
import { lawChangePhase } from "@/lib/law-change";
import { howItWorks } from "./how-it-works";
import { propertyTax2027 } from "./law-changes";
import { DISCLAIMER_TEXT } from "./shared-texts";

// 개정 알림 띠는 날짜가 지나면 줄고 내려간다 — 한 시간마다 다시 그린다
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "보유세 계산기 (재산세 + 종부세)",
  description:
    "공시가격을 넣으면 재산세, 종합부동산세, 농어촌특별세를 더한 1년 보유세를 바로 계산합니다. 1세대1주택 12억원 공제, 나이와 보유 기간 공제, 부부 공동명의까지 넣어 볼 수 있습니다. 2026년 기준입니다.",
  alternates: { canonical: "/tools/property-tax" },
  openGraph: {
    url: "/tools/property-tax",
    title: "보유세 계산기 (재산세 + 종부세) | 그집얼마",
    description:
      "공인중개사를 위한 보유세 자동 계산 — 1세대1주택 12억 공제·연령/보유 세액공제·다주택 9억 공제·3주택 이상 중과·농특세 20%",
    // openGraph 직접 지정 시 root opengraph-image 자동 상속이 끊겨 브랜드 PNG og 를 명시(빌드 실측 확인)
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
  },
};

export default function PropertyTaxToolPage() {
  const lawPhase = lawChangePhase(propertyTax2027, todayKST(new Date()));
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
      <section className="text-center mb-8 sm:mb-12">
        <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900 leading-tight mb-3">
          보유세 계산기 (재산세 + 종부세)
        </h1>
        <p className="text-sm sm:text-base text-gray-600 mb-4 leading-relaxed">
          집 한 채부터 여러 채까지, 1년에 내는 재산세와 종합부동산세를 계산합니다.
        </p>
        <LawChangeNote change={propertyTax2027} phase={lawPhase} />
        <div className="mt-4 p-3 sm:p-4 bg-amber-50 border border-amber-200 rounded-lg text-left text-xs sm:text-sm text-amber-900">
          <strong>적용범위:</strong> 1세대 1주택, 일반 1주택, 2주택, 3주택 이상을 모두 계산합니다. 국세청 안내 자료 16개와 법 조문을 보고 만들었습니다.
        </div>
        <div className="mt-2 p-3 sm:p-4 bg-blue-50 border border-blue-200 rounded-lg text-left text-xs sm:text-sm text-blue-900">
          <strong>납부 일정:</strong> 재산세 7월 16~31일·9월 16~30일 분납 (50:50). 종합부동산세 12월 1~15일.
        </div>
        <PropertyTax2027Note />
        <div className="mt-2 p-3 sm:p-4 bg-gray-50 border border-gray-200 rounded-lg text-left text-xs sm:text-sm text-gray-600">
          <strong>참고용 계산입니다.</strong> {DISCLAIMER_TEXT}
          <br />
          <span className="text-gray-500">※ 같은 집에 재산세와 종부세가 겹쳐 매겨진 몫은 종부세에서 뺍니다(종합부동산세법 시행령 §4의3). 빼는 금액은 「실제로 낸 재산세 × (공제하고 남은 금액 × 종부세 공정시장가액비율 60% × 재산세 공정시장가액비율 × 0.4%) ÷ (표준세율로 계산한 재산세)」입니다(시행규칙 별지 제35호서식). 1세대 1주택 세액공제는 이 금액을 뺀 뒤의 종부세에 적용합니다.</span>
        </div>
      </section>

      <PropertyTaxCalculator />
      <HowItWorks content={howItWorks} />

      <section className="mt-10 text-center">
        <p className="text-sm text-gray-600">
          다른 계산기는{" "}
          <Link href="/tools" className="text-blue-600 hover:underline">
            계산기 모음
          </Link>
          에서 찾아보세요. 자세한 사용법은{" "}
          <Link href="/blog/realestate-calculators" className="text-blue-600 hover:underline">
            계산기 안내 글
          </Link>
          을 참고하세요.
        </p>
      </section>
    </div>
  );
}
