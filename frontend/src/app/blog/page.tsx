import type { Metadata } from "next";
import Link from "next/link";
import { POSTS } from "./posts";
import PostCard from "./PostCard";
import BlogHero from "@/components/blog/BlogHero";

export const metadata: Metadata = {
  title: "블로그 — 공인중개사를 위한 인사이트",
  description:
    "전세가율·단지 시세 분석·미분양 활용법 등 공인중개사 실무에 필요한 부동산 인사이트를 정리합니다.",
  alternates: {
    canonical: "/blog",
    types: { "application/rss+xml": "/feed.xml" },
  },
  openGraph: {
    url: "/blog",
    title: "블로그 — 공인중개사를 위한 인사이트 | 그집얼마",
    description:
      "전세가율·시세 분석·미분양·세금 계산. 공인중개사 실무에 바로 쓰는 글 모음.",
    type: "website",
    // 기존 og-blog.svg 는 카톡·페북이 썸네일을 못 띄워 root 의 브랜드 PNG og 로 교체.
    // (openGraph 객체를 직접 지정하면 root opengraph-image 자동 상속이 끊겨 명시 필요 — 빌드 실측 확인)
    // metadataBase(root layout)가 상대경로를 절대 URL 로 변환.
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마 블로그" }],
  },
};

export default function BlogIndexPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
      <section className="text-center mb-8 sm:mb-10">
        <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-gray-900 leading-tight mb-3">
          공인중개사를 위한{" "}
          <br className="sm:hidden" />
          <span className="sm:ml-2">부동산 인사이트</span>
        </h1>
        <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
          시세 분석·세금 계산·미분양 활용법까지. 실무에 바로 쓰는 부동산 콘텐츠를 정리합니다.
        </p>
      </section>

      {POSTS[0] && (
        <section className="mb-10 sm:mb-12">
          <Link href={`/blog/${POSTS[0].slug}`} className="block group">
            <BlogHero post={POSTS[0]} priority />
            <h2 className="text-base sm:text-lg font-bold text-gray-900 group-hover:text-blue-700 transition leading-snug -mt-2">
              {POSTS[0].title}
            </h2>
            <p className="text-xs sm:text-sm text-gray-600 mt-1 line-clamp-2">
              {POSTS[0].description}
            </p>
          </Link>
        </section>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-12">
        {POSTS.slice(1).map((post) => (
          <PostCard key={post.slug} post={post} />
        ))}
      </section>

      <section className="bg-blue-50 border border-blue-200 rounded-xl p-6 sm:p-8 text-center">
        <h2 className="text-lg sm:text-xl font-bold text-gray-900 mb-2">
          궁금한 단지를 찾아보세요
        </h2>
        <p className="text-sm text-gray-600 mb-4">
          실거래가 범위와 전세, 관리비를 로그인 없이 볼 수 있어요.
        </p>
        <Link
          href="/"
          className="inline-block bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm sm:text-base px-6 py-3 rounded-lg shadow-sm transition"
        >
          단지 찾아보기 →
        </Link>
      </section>
    </div>
  );
}
