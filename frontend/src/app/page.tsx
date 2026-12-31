import HomeNews from "@/components/home/HomeNews";
import HomeView from "@/components/home/HomeView";
import { homeLibraryCard } from "@/lib/library/registry";
import { loadHomeNews } from "@/lib/server/news";

/** 새 소식 칸 때문에 10분마다 다시 그린다(NEWS_REVALIDATE_SEC 과 같은 값 — Next 는 여기 글자 값만 읽는다). 내용이 같으면 새로 쓰지 않는다 */
export const revalidate = 600;

/** 홈 — 화면은 components/home/HomeView.tsx, 여기는 새 소식(못 받으면 칸 없음)과 자료실 수첩 칸(닫혀 있으면 없음)만 서버에서 넘긴다 */
export default async function HomePage() {
  return <HomeView news={<HomeNews cards={await loadHomeNews()} />} libraryCard={homeLibraryCard()} />;
}
