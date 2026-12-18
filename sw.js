/**
 * MH Viewer 웹앱(PWA) 서비스 워커 — 최소 구성
 *
 * 위치: modules/board/skins/mh_viewer/sw.js
 * (실제 등록 주소는 같은 폴더의 sw.php 다. sw.php 가 Service-Worker-Allowed: /
 *  헤더를 붙여 이 내용을 그대로 내보내므로 사이트 전체(/)를 범위로 등록할 수 있다.)
 *
 * 하는 일은 딱 하나 — 브라우저의 웹앱 설치 조건(등록된 서비스 워커 + fetch 핸들러)을
 * 채우는 것뿐이다. 요청을 가로채지도, 캐시하지도 않는다.
 * 라이믹스 로그인·관리자·글쓰기·댓글·쪽지 요청은 모두 브라우저 기본 네트워크로 그대로 간다.
 * 나중에 캐시나 오프라인 기능을 넣지 않는 한 이 파일은 거의 바뀌지 않는다.
 */

self.addEventListener('install', function () {
	self.skipWaiting();
});

self.addEventListener('activate', function () {
	/* 정리할 캐시가 없다 (캐시를 쓰지 않는다) */
});

self.addEventListener('fetch', function () {
	/* 아무것도 하지 않는다: respondWith 를 부르지 않으므로 요청은 평소처럼 네트워크로 나간다. */
});
