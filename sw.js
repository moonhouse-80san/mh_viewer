/**
 * MH Viewer 웹앱(PWA) 서비스 워커 — 오프라인 읽기 (v0.3.0)
 *
 * 위치: modules/board/skins/mh_viewer/sw.js
 * (실제 등록 주소는 같은 폴더의 sw.php 다. sw.php 가 Service-Worker-Allowed: /
 *  헤더를 붙여 이 내용을 그대로 내보내므로 사이트 전체(/)를 범위로 등록할 수 있다.)
 *
 * 하는 일
 *  1) 글 화면(내비게이션): 평소에는 네트워크 그대로. 인터넷이 끊겼을 때만 [도구 > 오프라인 저장]으로
 *     저장해 둔 글을 꺼내 보여 주고, 저장하지 않은 곳이면 안내 화면을 보여 준다.
 *     저장해 둔 글을 온라인에서 다시 열면 저장본도 새 내용으로 바꾼다.
 *  2) 같은 사이트의 CSS·JS·글꼴·이미지: 네트워크 우선(항상 최신), 실패하면 캐시.
 *     글꼴·이미지는 캐시 우선으로 데이터를 아낀다.
 *
 * 하지 않는 일
 *  · POST(로그인·글쓰기·댓글·쪽지)와 .php 스킨 API(resume/memo/hold/release), act= 가 붙은 요청,
 *    Range 요청(동영상), 다른 사이트 요청은 건드리지 않는다. 브라우저 기본 동작 그대로다.
 *  · 글 HTML 은 [오프라인 저장]을 누른 글만 저장한다(저장은 js/extras.js 가 한다).
 */

var STATIC = 'vrs-static-v1';
var PAGES = 'vrs-pages-v1';
var MAX_STATIC = 400;

self.addEventListener('install', function () {
	self.skipWaiting();
});

self.addEventListener('activate', function (event) {
	event.waitUntil(
		caches.keys().then(function (keys) {
			return Promise.all(keys.filter(function (k) {
				return k.indexOf('vrs-') === 0 && k !== STATIC && k !== PAGES;
			}).map(function (k) { return caches.delete(k); }));
		}).then(function () { return self.clients.claim(); })
	);
});

function trim(cacheName, max) {
	return caches.open(cacheName).then(function (cache) {
		return cache.keys().then(function (keys) {
			if (keys.length <= max) return null;
			return Promise.all(keys.slice(0, keys.length - max).map(function (k) { return cache.delete(k); }));
		});
	});
}

function offlinePage() {
	var html = '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
		'<meta name="viewport" content="width=device-width,initial-scale=1"><title>오프라인</title>' +
		'<style>body{font:16px/1.7 system-ui,sans-serif;margin:0;padding:28px 20px;max-width:560px;margin-inline:auto;color:#222;background:#fafafa}' +
		'@media(prefers-color-scheme:dark){body{color:#ddd;background:#16161a}a{color:#8ab4ff}}' +
		'h1{font-size:20px}ul{padding-left:20px}li{margin:6px 0}small{color:#888}</style></head><body>' +
		'<h1>지금은 인터넷에 연결되어 있지 않습니다</h1>' +
		'<p>이 글은 이 기기에 저장되어 있지 않습니다. 연결되면 다시 시도해 주세요.</p>' +
		'<h2 style="font-size:16px">저장해 둔 글</h2><ul id="l"></ul><p id="e"><small>저장해 둔 글이 없습니다.</small></p>' +
		'<script>try{var a=JSON.parse(localStorage.getItem("vrs:off")||"[]"),u=document.getElementById("l");' +
		'a.forEach(function(x){if(!x||!x.url||x.url.charAt(0)!=="/"||x.url.slice(0,2)==="//")return;var li=document.createElement("li"),k=document.createElement("a");' +
		'k.href=x.url;k.textContent=x.title||x.url;li.appendChild(k);u.appendChild(li)});' +
		'if(u.children.length)document.getElementById("e").hidden=true}catch(e){}<\/script></body></html>';
	return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=UTF-8' } });
}

function handleNavigate(request) {
	return fetch(request).then(function (response) {
		/* 저장해 둔 글이면 새 내용으로 바꿔 둔다 */
		if (response && response.ok && response.type === 'basic') {
			var copy = response.clone();
			caches.open(PAGES).then(function (cache) {
				return cache.match(request).then(function (hit) {
					if (hit) return cache.put(request, copy);
				});
			}).catch(function () {});
		}
		return response;
	}).catch(function () {
		return caches.open(PAGES).then(function (cache) {
			return cache.match(request);
		}).then(function (hit) {
			return hit || offlinePage();
		});
	});
}

function handleStatic(request, cacheFirst) {
	var fromNetwork = function () {
		return fetch(request).then(function (response) {
			if (response && response.ok && response.type === 'basic') {
				var copy = response.clone();
				caches.open(STATIC).then(function (cache) {
					return cache.put(request, copy);
				}).then(function () { return trim(STATIC, MAX_STATIC); }).catch(function () {});
			}
			return response;
		});
	};
	if (cacheFirst) {
		return caches.match(request, { cacheName: STATIC }).then(function (hit) {
			return hit || fromNetwork();
		});
	}
	return fromNetwork().catch(function () {
		return caches.match(request, { cacheName: STATIC }).then(function (hit) {
			return hit || Response.error();
		});
	});
}

self.addEventListener('fetch', function (event) {
	var request = event.request;
	if (request.method !== 'GET') return;
	if (request.headers.has('range')) return;

	var url;
	try { url = new URL(request.url); } catch (e) { return; }
	if (url.origin !== self.location.origin) return;

	if (request.mode === 'navigate') {
		event.respondWith(handleNavigate(request));
		return;
	}

	/* 스킨 API(.php)와 act= 요청(다운로드·AJAX 등)은 캐시하지 않는다 */
	if (/\.php$/i.test(url.pathname) || /(^|&)(act|module)=/.test(url.search.slice(1))) return;

	var dest = request.destination;
	if (dest === 'style' || dest === 'script') {
		event.respondWith(handleStatic(request, false));
	} else if (dest === 'font' || dest === 'image') {
		event.respondWith(handleStatic(request, true));
	}
});
