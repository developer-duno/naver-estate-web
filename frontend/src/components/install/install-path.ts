/** 「두기」 띠가 보이는 곳 — 계산기 모음과 자료실, 그 아래 장 */
export const INSTALL_BAR_PATH = /^\/(tools|library)(\/|$)/;

/**
 * 크롬이 보내는 설치 신호(beforeinstallprompt)를 첫 HTML 에서 받아 window 에 둔다(layout.tsx 가 그린다).
 * 신호는 문서를 다 읽은 뒤 0.3초쯤에 한 번 와서, React 가 늦게 뜨면 놓친다. 어느 화면에서 들어와도 받아야 해서 뿌리에 있다.
 * 우리 띠가 있는 화면에서만 브라우저가 스스로 띄우는 설치 권유를 막는다(아래에 둘이 겹치지 않게) — 다른 화면은 그대로 둔다.
 * 서버 부품이 글자로 쓰므로 이 파일에는 훅을 두지 않고, 글자에 `<` 를 쓰지 않는다.
 */
export const INSTALL_CAPTURE_SCRIPT =
  `addEventListener("beforeinstallprompt",function(e){window.__installPrompt=e;` +
  `if(${INSTALL_BAR_PATH}.test(location.pathname))e.preventDefault()});`;
