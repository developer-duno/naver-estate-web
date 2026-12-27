import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "단지 비교",
  description: "아파트·오피스텔 단지를 한눈에 비교 — 실거래가 범위, 전세가율, 세대수·층·주차 같은 단지 정보 표",
  robots: { index: false, follow: true },
};

export default function CompareLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
