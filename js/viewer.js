/**
 * MH Viewer — 뷰어 전용 게시판 스킨 스크립트
 *
 *  · 이어 읽기: 문단 단위 위치를 회원별로 기억한다(브라우저 + 서버).
 *  · 읽기 방식: 스크롤 / 책 넘김(다단 조판) 두 가지. 책 넘김의 마우스 휠 넘김은
 *    게시판 스킨 설정(book_wheel)이 기본값이고, 뷰어의 '휠 넘김' 버튼으로 켜고 끄면
 *    그 선택이 우선한다(localStorage vrs:wheel:<mid>, v1.2.10 게시판별). 끄면 브라우저 스크롤 그대로.
 *  · 테마: 라이믹스 코어의 다크모드(body.color_scheme_dark, 쿠키 rx_color_scheme)를
 *    따라가고, Oday_horizon 레이아웃의 :root[color-theme] 속성도 함께 맞춘다.
 *  · 아이콘: CSS 배경이미지 없이 인라인 SVG(currentColor)만 쓴다.
 *  · v1.3.8: 저장된 읽은 자리가 끝(99% 이상, FINISHED_R)이면 이어 읽지 않고 글 맨 위(첫 화면·첫 쪽)에서 시작한다.
 *  · v1.3.11: 로그인 회원의 '최근 읽은 글'도 서버(resume.php act=recent)에 저장해 PC·모바일이 같은 글로 이어 본다.
 */
(function (window, document) {
	'use strict';

	var app = document.getElementById('vrs-app');
	if (!app) return;

	/* :has() 를 모르는 브라우저에서도 #page 의 overflow-x:clip 규칙(스크롤 컨테이너 제거)이
	   걸리도록 클래스를 직접 붙인다(v0.2.19). */
	var pageEl = document.getElementById('page');
	if (pageEl && pageEl.contains(app)) pageEl.classList.add('vrs-clip');
	document.documentElement.classList.add('vrs-clip-host');

	var d = app.dataset || {};
	var cfg = {
		mid: d.mid || '',
		moduleSrl: d.moduleSrl || '0',
		api: d.api || '',
		uid: d.uid || 'guest',
		loggedIn: (d.uid || 'guest') !== 'guest',
		manager: d.manager === '1' || d.manager === 'true',
		resume: d.resume !== 'N',
		resumeServer: d.resumeServer !== 'N',
		resumeNotice: d.resumeNotice !== 'N',
		readDefault: d.readDefault === 'scroll' ? 'scroll' : 'book',
		bookSpread: d.bookSpread === '1' ? 1 : 2,
		bookWheel: d.bookWheel === 'Y',
		listStyle: (d.listStyle === 'line' || d.listStyle === 'qr') ? d.listStyle : 'card',
		listProgress: d.listProgress === 'N' ? 'N' : (d.listProgress === 'D' ? 'D' : 'Y'),
		font: parseInt(d.font, 10) || 0,
		pwa: d.pwa || '',
		sw: d.sw || ''
	};

	/* ------------------------------------------------------------------
	   작은 도구들
	   ------------------------------------------------------------------ */
	function $(sel, root) { return (root || document).querySelector(sel); }
	function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
	function isNarrow() { return window.matchMedia ? window.matchMedia('(max-width: 768px)').matches : window.innerWidth <= 768; }
	function nowSec() { return Math.floor(Date.now() / 1000); }

	var store = (function () {
		try {
			var k = '__vrs_probe__';
			window.localStorage.setItem(k, '1');
			window.localStorage.removeItem(k);
			return window.localStorage;
		} catch (e) {
			return null;
		}
	})();

	function lsGet(key) {
		if (!store) return null;
		try { return store.getItem(key); } catch (e) { return null; }
	}
	function lsSet(key, val) {
		if (!store) return false;
		try { store.setItem(key, val); return true; } catch (e) { return false; }
	}
	function lsRemove(key) {
		if (!store) return;
		try { store.removeItem(key); } catch (e) {}
	}

	/* 게시판별 저장 꼬리표 (v1.2.10)
	   mid → srl<module_srl> → default (sortBid·boardKeyId 와 같은 규칙: 영문·숫자·_·- 만 남긴다).
	   목록 모양·읽기 방식·글자 크기·메뉴바 팝업·관리자 글 묶음·전체 화면 등 게시판마다 따로 기억해야 하는 값에
	   bkey('vrs:list_style') 처럼 이름을 붙여 쓴다. 게시판별 키가 없으면 스킨 설정(data-*) 기본값을 따르고
	   예전 공통 키(꼬리표 없는 옛 이름)는 읽지 않는다 — 남은 공통 값이 게시판 기본값을 덮지 않게 하기 위함이다. */
	function boardBid() {
		var m = String(cfg.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
		if (m) return m;
		var s = String(cfg.moduleSrl || '').replace(/[^0-9]/g, '');
		return (s && s !== '0') ? ('srl' + s) : 'default';
	}
	function bkey(name) { return name + ':' + boardBid(); }

	function readCookie(name) {
		var m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/([.*+?^${}()|[\]\\])/g, '\\$1') + '=([^;]*)'));
		return m ? decodeURIComponent(m[1]) : '';
	}
	function writeCookie(name, value, days) {
		var exp = new Date(Date.now() + (days || 365) * 864e5).toUTCString();
		document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; expires=' + exp + '; SameSite=Lax';
	}

	function csrfToken() {
		var meta = $("meta[name='csrf-token']");
		return meta ? meta.getAttribute('content') : '';
	}

	function request(url, opts) {
		opts = opts || {};
		opts.credentials = 'same-origin';
		opts.headers = opts.headers || {};
		var token = csrfToken();
		if (token) opts.headers['X-CSRF-Token'] = token;
		if (opts.json) {
			opts.headers['Content-Type'] = 'application/json';
			opts.body = JSON.stringify(opts.json);
		}
		if (window.fetch) return window.fetch(url, opts);
		/* 아주 오래된 브라우저: XHR 로 대신한다 */
		return new Promise(function (resolve, reject) {
			var xhr = new XMLHttpRequest();
			xhr.open(opts.method || 'GET', url, true);
			xhr.withCredentials = true;
			Object.keys(opts.headers || {}).forEach(function (h) { xhr.setRequestHeader(h, opts.headers[h]); });
			xhr.onload = function () { resolve({ ok: xhr.status >= 200 && xhr.status < 300, json: function () { return Promise.resolve(JSON.parse(xhr.responseText)); } }); };
			xhr.onerror = function () { reject(new Error('network')); };
			xhr.send(opts.body || null);
		});
	}

	/* ------------------------------------------------------------------
	   테마 — 라이믹스 다크모드 따라가기
	   ------------------------------------------------------------------ */
	var Theme = (function () {
		var root = document.documentElement;
		var btn = document.getElementById('vrs-scheme');
		var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
		var mode = 'light';

		function detect() {
			/* 라이믹스 표준 쿠키(rx_color_scheme) 우선 */
			var rx = readCookie('rx_color_scheme');
			if (rx === 'dark' || rx === 'light') return rx;
			/* 코어·레이아웃·스킨이 body 에 붙인 표준 클래스 */
			if (document.body) {
				if (document.body.classList.contains('color_scheme_dark')) return 'dark';
				if (document.body.classList.contains('color_scheme_light')) return 'light';
			}
			var saved = readCookie('setOdayDarkmode');
			if (saved === 'dark' || saved === 'light') return saved;
			var old = readCookie('mhj_dark');
			if (old === '1') return 'dark';
			if (old === '0') return 'light';
			if (window.__vrsScheme === 'dark' || window.__vrsScheme === 'light') return window.__vrsScheme;
			return media && media.matches ? 'dark' : 'light';
		}

		function paint(next) {
			mode = next === 'dark' ? 'dark' : 'light';
			root.classList.toggle('vrs-dark', mode === 'dark');
			root.classList.toggle('vrs-light', mode === 'light');
			root.setAttribute('color-theme', mode);
			if (document.body) {
				document.body.classList.toggle('color_scheme_dark', mode === 'dark');
				document.body.classList.toggle('color_scheme_light', mode === 'light');
				document.body.classList.toggle('mhj-dark', mode === 'dark');
			}
			if (btn) {
				btn.setAttribute('title', mode === 'dark' ? '밝게 보기' : '어둡게 보기');
				btn.setAttribute('aria-label', mode === 'dark' ? '밝게 보기' : '어둡게 보기');
				var use = btn.querySelector('use');
				if (use) use.setAttribute('href', mode === 'dark' ? '#vrs-i-sun' : '#vrs-i-moon');
			}
			document.dispatchEvent(new CustomEvent('vrs:scheme', { detail: mode }));
		}

		function apply(next, remember) {
			paint(next);
			if (remember) {
				/* 라이믹스 표준: Rhymix.setColorScheme 이 rx_color_scheme 쿠키와 body 클래스를 함께 기록한다 */
				var wrote = false;
				try {
					if (window.Rhymix && typeof window.Rhymix.setColorScheme === 'function') {
						window.Rhymix.setColorScheme(mode);
						wrote = true;
					}
				} catch (e) {}
				if (!wrote) writeCookie('rx_color_scheme', mode, 365);
				/* 구 레이아웃·스킨 호환 미러 쿠키 */
				writeCookie('setOdayDarkmode', mode, 365);
				writeCookie('mhj_dark', mode === 'dark' ? '1' : '0', 365);
			}
		}

		/* 레이아웃 토글(rx:scheme)을 받아 쿠키 재기록 없이 UI만 맞춘다 */
		function sync(next) {
			next = next === 'dark' ? 'dark' : 'light';
			if (next === mode) return;
			apply(next, false);
		}

		function init() {
			apply(detect(), false);
			if (btn) {
				btn.addEventListener('click', function () {
					apply(mode === 'dark' ? 'light' : 'dark', true);
				});
			}
			document.addEventListener('rx:scheme', function (e) {
				sync(e && e.detail);
			});
			if (media) {
				var onChange = function (e) {
					/* 방문자가 직접 고른 적이 없으면 기기 설정을 따라간다 */
					if (readCookie('rx_color_scheme') || readCookie('setOdayDarkmode') || readCookie('mhj_dark')) return;
					apply(e.matches ? 'dark' : 'light', false);
				};
				if (media.addEventListener) media.addEventListener('change', onChange);
				else if (media.addListener) media.addListener(onChange);
			}
		}

		return { init: init, current: function () { return mode; } };
	})();

	/* ------------------------------------------------------------------
	   이어 읽기 위치 저장소
	   ------------------------------------------------------------------ */
	var Pos = (function () {
		var guestId = lsGet('vrs:gid');
		if (!guestId) {
			guestId = 'g' + Math.random().toString(36).slice(2, 10) + nowSec().toString(36);
			lsSet('vrs:gid', guestId);
		}
		var uid = cfg.loggedIn ? cfg.uid : 'x' + guestId;

		function key(srl) { return 'vrs:pos:' + uid + ':' + srl; }

		function getLocal(srl) {
			var raw = lsGet(key(srl));
			if (!raw) return null;
			try {
				var obj = JSON.parse(raw);
				if (obj && typeof obj.p === 'number') return obj;
			} catch (e) {}
			return null;
		}

		function setLocal(srl, data) {
			lsSet(key(srl), JSON.stringify(data));
		}

		function allLocal() {
			var out = {};
			if (!store) return out;
			var prefix = 'vrs:pos:' + uid + ':';
			for (var i = 0; i < store.length; i++) {
				var k = store.key(i);
				if (!k || k.indexOf(prefix) !== 0) continue;
				var srl = k.slice(prefix.length);
				var v = getLocal(srl);
				if (v) out[srl] = v;
			}
			return out;
		}

		function serverEnabled() {
			return cfg.resume && cfg.resumeServer && cfg.loggedIn && !!cfg.api;
		}

		function loadOne(srl) {
			var local = getLocal(srl);
			if (!serverEnabled()) return Promise.resolve(local);
			return request(cfg.api + '?act=one&srl=' + encodeURIComponent(srl))
				.then(function (res) { return res.json(); })
				.then(function (json) {
					var remote = json && json.ok && json.item ? json.item : null;
					if (!remote) return local;
					if (!local || (remote.u || 0) > (local.u || 0)) {
						remote.p = parseInt(remote.p, 10) || 0;
						setLocal(srl, remote);
						return remote;
					}
					return local;
				})
				.catch(function () { return local; });
		}

		function save(srl, data) {
			data.u = nowSec();
			setLocal(srl, data);
			if (!serverEnabled()) return;
			send(srl, data);
		}

		function send(srl, data) {
			var body = JSON.stringify({ srl: srl, p: data.p, t: data.t, r: data.r });
			var token = csrfToken();
			if (navigator.sendBeacon) {
				/* 페이지를 떠날 때도 확실히 보낸다.
				   sendBeacon 은 헤더를 붙일 수 없어 CSRF 토큰 검사가 켜진 사이트에서는 403 이 났다.
				   코어 checkCSRF() 는 주소의 _rx_csrf_token 도 읽으므로 토큰을 주소에 싣는다(v0.3.0). */
				var blob = new Blob([body], { type: 'application/json' });
				var beaconUrl = cfg.api + (token ? ((cfg.api.indexOf('?') < 0 ? '?' : '&') + '_rx_csrf_token=' + encodeURIComponent(token)) : '');
				if (navigator.sendBeacon(beaconUrl, blob)) return;
			}
			request(cfg.api, { method: 'POST', body: body, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token } }).catch(function () {});
		}

		function board(map) {
			if (!serverEnabled()) return Promise.resolve(map || {});
			return request(cfg.api + '?act=board&mid=' + encodeURIComponent(cfg.mid))
				.then(function (res) { return res.json(); })
				.then(function (json) {
					var out = map || {};
					if (!json || !json.ok || !json.items) return out;
					Object.keys(json.items).forEach(function (srl) {
						var remote = json.items[srl];
						var local = out[srl];
						if (!local || (remote.u || 0) > (local.u || 0)) out[srl] = remote;
					});
					return out;
				})
				.catch(function () { return map || {}; });
		}

		return { getLocal: getLocal, save: save, loadOne: loadOne, allLocal: allLocal, board: board };
	})();

	/* ------------------------------------------------------------------
	   최근 읽은 글 — 게시판별로 마지막에 연 글을 이 브라우저(localStorage)에 남긴다.
	     vrs:recent = { v: 1, items: { <mid>: { mid, moduleSrl, srl, title, url, at } } }
	   v1.3.11: 로그인 회원(이어 읽기 + 서버 저장)은 서버(resume.php act=recent)에도 남겨
	   다른 기기(PC↔모바일)가 같은 글로 이어진다. 비회원·서버 저장 꺼짐이면 localStorage 만 쓴다.
	   목록에 들어오면 이 게시판(mid·module_srl)의 최근 글로 이어가는 팝업을 띄운다(initRecentPopup).
	   ------------------------------------------------------------------ */
	var Recent = (function () {
		var KEY = 'vrs:recent';
		var MAX = 12;

		function read() {
			var raw = lsGet(KEY);
			if (!raw) return { v: 1, items: {} };
			try {
				var o = JSON.parse(raw);
				if (o && typeof o === 'object' && o.items && typeof o.items === 'object') return o;
			} catch (e) {}
			return { v: 1, items: {} };
		}

		function write(o) {
			lsSet(KEY, JSON.stringify(o));
		}

		/* 이 게시판의 기록만 돌려준다. 다른 게시판(mid 또는 module_srl 이 다름) 기록은 null */
		function load(mid, moduleSrl) {
			if (!mid) return null;
			var rec = read().items[mid];
			if (!rec || typeof rec !== 'object') return null;
			if (String(rec.mid || mid) !== String(mid)) return null;
			if (moduleSrl && rec.moduleSrl && String(rec.moduleSrl) !== String(moduleSrl)) return null;
			if (!rec.srl || !rec.url) return null;
			return rec;
		}

		function save(rec) {
			if (!store || !rec || !rec.mid || !rec.srl) return;
			var o = read();
			o.v = 1;
			o.items[rec.mid] = rec;
			var keys = Object.keys(o.items);
			if (keys.length > MAX) {
				keys.sort(function (a, b) { return (o.items[b].at || 0) - (o.items[a].at || 0); });
				keys.slice(MAX).forEach(function (k) { delete o.items[k]; });
			}
			write(o);
		}

		/* 글을 떠날 때(다 보고 목록으로 돌아갈 때)의 시각을 '마지막으로 본 때'로 갱신 */
		function touch(mid, moduleSrl, srl) {
			var o = read();
			var rec = o.items[mid];
			if (!rec || String(rec.srl) !== String(srl)) return;
			rec.at = Date.now();
			o.items[mid] = rec;
			write(o);
		}

		/* v1.3.11: 서버 동기화 — 이어 읽기 + 서버 저장이 켜진 로그인 회원만 */
		function serverEnabled() {
			return cfg.resume && cfg.resumeServer && cfg.loggedIn && !!cfg.api;
		}

		/* 최근 읽은 글을 서버에 남긴다. isTouch=글을 떠날 때의 시각 갱신(같은 글일 때만 서버가 바꾼다) */
		function post(mid, srl, isTouch) {
			if (!serverEnabled() || !mid || !srl) return;
			var body = JSON.stringify({ action: 'recent', mid: mid, srl: parseInt(srl, 10) || 0, touch: isTouch ? 1 : 0 });
			var token = csrfToken();
			if (navigator.sendBeacon) {
				var blob = new Blob([body], { type: 'application/json' });
				var beaconUrl = cfg.api + (token ? ((cfg.api.indexOf('?') < 0 ? '?' : '&') + '_rx_csrf_token=' + encodeURIComponent(token)) : '');
				if (navigator.sendBeacon(beaconUrl, blob)) return;
			}
			request(cfg.api, { method: 'POST', body: body, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token } }).catch(function () {});
		}

		/* 이 게시판의 서버 최근 기록(로컬 저장 모양과 같게 돌려준다). 없거나 실패하면 null */
		function fetchBoard(mid, moduleSrl) {
			if (!serverEnabled() || !mid) return Promise.resolve(null);
			return request(cfg.api + '?act=recent&mid=' + encodeURIComponent(mid) + '&msrl=' + encodeURIComponent(moduleSrl || 0))
				.then(function (res) { return res.json(); })
				.then(function (json) {
					var rec = json && json.ok && json.recent ? json.recent : null;
					if (!rec || !rec.srl || !rec.url) return null;
					return {
						mid: mid,
						moduleSrl: String(moduleSrl || rec.moduleSrl || ''),
						srl: String(rec.srl),
						title: rec.title || '제목 없는 글',
						url: rec.url,
						at: parseInt(rec.at, 10) || 0
					};
				})
				.catch(function () { return null; });
		}

		return { load: load, save: save, touch: touch, serverEnabled: serverEnabled, post: post, fetchBoard: fetchBoard };
	})();

	/* 글 화면을 열 때마다 이 게시판의 최근 읽은 글로 기록한다 */
	function initRecentRecord() {
		var viewer = document.getElementById('vrs-viewer');
		if (!viewer || !cfg.mid) return;
		var srl = viewer.getAttribute('data-srl') || '';
		if (!srl) return;
		var article = document.getElementById('vrs-article');
		var h1 = article ? article.querySelector('.vrs-article-t') : null;
		var title = h1 ? (h1.textContent || '').replace(/\s+/g, ' ').trim() : '';
		if (!title && document.title) title = (document.title || '').replace(/\s+[-|–]\s+[^-|–]+$/, '').trim();
		if (title.length > 160) title = title.slice(0, 160) + '…';

		var rec = {
			mid: cfg.mid,
			moduleSrl: cfg.moduleSrl,
			srl: String(srl),
			title: title || '제목 없는 글',
			url: window.location.pathname + (window.location.search || ''),
			at: Date.now()
		};
		Recent.save(rec);
		Recent.post(cfg.mid, srl, false);

		function bump() { Recent.touch(cfg.mid, cfg.moduleSrl, srl); Recent.post(cfg.mid, srl, true); }
		window.addEventListener('pagehide', bump);
		document.addEventListener('visibilitychange', function () {
			if (document.visibilityState === 'hidden') bump();
		});
	}

	/* 목록 화면: 이 게시판의 최근 읽은 글이 있으면 이어가기 팝업을 띄운다 */
	function initRecentPopup() {
		var modal = document.getElementById('vrs-recent');
		if (!modal || !cfg.mid) return;
		var box = modal.querySelector('.vrs-recent-box');
		var titleEl = document.getElementById('vrs-recent-doc');
		var whenEl = document.getElementById('vrs-recent-when');
		var goEl = document.getElementById('vrs-recent-go');
		var OFF_KEY = bkey('vrs:recent_off');	/* v1.2.10: 게시판별 세션 — 한 게시판에서 닫아도 다른 게시판 팝업은 그대로 뜬다 */
		var isOpen = false;
		var shownOnce = false;
		var showTimer = null;
		var closeTimer = null;
		var lastFocus = null;

		function reduced() {
			return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
		}
		function dismissed() {
			try { return window.sessionStorage.getItem(OFF_KEY) === '1'; } catch (e) { return false; }
		}
		function markDismissed() {
			try { window.sessionStorage.setItem(OFF_KEY, '1'); } catch (e) {}
		}

		function whenLabel(ts) {
			ts = parseInt(ts, 10) || 0;
			if (!ts) return '';
			var d = new Date(ts);
			if (isNaN(d.getTime())) return '';
			var now = new Date();
			var pad = function (n) { return (n < 10 ? '0' : '') + n; };
			var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
			var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
			var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
			if (ts >= today) return '오늘 ' + hm;
			if (ts >= yesterday) return '어제 ' + hm;
			if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm;
			return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '. ' + hm;
		}

		/* 같은 사이트 안의 주소만 연다. 아니면 이 게시판 글 주소로 대신한다 */
		function safeHref(url, rec) {
			var s = String(url || '');
			if (s.indexOf('/') === 0 && s.indexOf('//') !== 0) return s;
			if (/^https?:\/\//i.test(s)) {
				try {
					var a = document.createElement('a');
					a.href = s;
					if (a.host === window.location.host) return a.pathname + a.search + a.hash;
				} catch (e) {}
			}
			return '/' + encodeURIComponent(rec.mid) + '/' + encodeURIComponent(rec.srl);
		}

		function focusables() {
			return $$('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])', box).filter(function (el) {
				return el.getClientRects().length > 0;
			});
		}

		function onKey(e) {
			if (!isOpen) return;
			if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
				e.preventDefault();
				e.stopPropagation();
				dismiss(false);
				return;
			}
			if (e.key === 'Tab' || e.keyCode === 9) {
				var list = focusables();
				if (!list.length) { e.preventDefault(); box.focus(); return; }
				var first = list[0], last = list[list.length - 1];
				var at = document.activeElement;
				if (e.shiftKey) {
					if (at === first || at === box || !box.contains(at)) { e.preventDefault(); last.focus(); }
				} else if (at === last || !box.contains(at)) {
					e.preventDefault(); first.focus();
				}
			}
		}

		function hide(keepFocus) {
			if (!isOpen) return;
			isOpen = false;
			modal.classList.remove('open');
			document.removeEventListener('keydown', onKey, true);
			if (document.body) document.body.classList.remove('vrs-recent-open');
			window.clearTimeout(closeTimer);
			closeTimer = window.setTimeout(function () {
				modal.hidden = true;
				if (!keepFocus && lastFocus && lastFocus.focus) {
					try { lastFocus.focus(); } catch (e) {}
				}
			}, reduced() ? 0 : 220);
		}

		/* 닫기: 이번 브라우저 세션에서는 목록으로 돌아와도 다시 띄우지 않는다 */
		function dismiss(keepFocus) {
			markDismissed();
			hide(keepFocus);
		}

		function open() {
			if (isOpen) return;
			lastFocus = document.activeElement;
			window.clearTimeout(closeTimer);
			modal.hidden = false;
			isOpen = true;
			document.addEventListener('keydown', onKey, true);
			if (document.body) document.body.classList.add('vrs-recent-open');
			window.requestAnimationFrame(function () {
				window.requestAnimationFrame(function () { if (isOpen) modal.classList.add('open'); });
			});
			window.setTimeout(function () {
				if (!isOpen) return;
				try { goEl.focus({ preventScroll: true }); } catch (e) { try { goEl.focus(); } catch (e2) {} }
			}, reduced() ? 0 : 140);
		}

		function scheduleOpen() {
			if (shownOnce || isOpen) return;
			shownOnce = true;
			window.clearTimeout(showTimer);
			/* 목록이 먼저 그려진 뒤 살짝 늦게 부드럽게 나타난다 */
			showTimer = window.setTimeout(function () {
				if (!isOpen && !dismissed()) open();
			}, 380);
		}

		function paint(rec) {
			var when = whenLabel(rec.at);
			if (titleEl) titleEl.textContent = rec.title || '제목 없는 글';
			if (whenEl) whenEl.textContent = when ? ('마지막으로 본 때 · ' + when) : '마지막으로 읽던 글';
			goEl.setAttribute('href', safeHref(rec.url, rec));
		}

		/* 최근 기록을 읽어 팝업 내용을 채운다. 띄울 것이 없으면 false */
		function maybeShow() {
			if (isOpen) return true;
			if (dismissed()) return false;
			var rec = Recent.load(cfg.mid, cfg.moduleSrl);
			if (!rec) return false;
			paint(rec);
			scheduleOpen();
			return true;
		}

		/* v1.3.11: 서버의 이 게시판 최근 글이 로컬 기록보다 최신이면 그것으로 바꾼다(로컬도 갱신) */
		function checkServer() {
			if (!Recent.serverEnabled()) return;
			Recent.fetchBoard(cfg.mid, cfg.moduleSrl).then(function (remote) {
				if (!remote) return;
				var local = Recent.load(cfg.mid, cfg.moduleSrl);
				if (local && (parseInt(local.at, 10) || 0) >= remote.at) return;
				Recent.save(remote);
				if (dismissed()) return;
				paint(remote);
				if (!shownOnce) scheduleOpen();
			});
		}

		modal.addEventListener('click', function (e) {
			var t = e.target;
			if (t && t.closest && t.closest('[data-vrs-recent-close]')) {
				e.preventDefault();
				dismiss(false);
			}
		});
		goEl.addEventListener('click', function () { markDismissed(); });
		goEl.addEventListener('auxclick', function () { markDismissed(); });
		window.addEventListener('pageshow', function (e) {
			/* 뒤로 가기로 돌아온 목록(bfcache)에서도 최신 기록을 읽어 다시 띄운다 */
			if (e && e.persisted) { shownOnce = false; maybeShow(); }
		});

		maybeShow();
		checkServer();
	}

	/* ------------------------------------------------------------------
	   목록의 읽은 위치 표시
	     v1.2.2: 스킨 설정 list_progress 가 D(점)이면 진행바 대신 제목 앞 점([data-pgd])만 칠한다.
	     점은 50% 이상 강조색(is-high), 2% 이상 50% 미만 회색(is-low), 그 외(안 읽음) 투명(클래스 없음).
	   ------------------------------------------------------------------ */
	function paintProgressDot(el, map) {
		var item = map[el.getAttribute('data-pgd')];
		var ratio = 0;
		if (item) {
			ratio = typeof item.r === 'number' ? item.r : (item.t ? item.p / item.t : 0);
			ratio = Math.max(0, Math.min(1, ratio));
		}
		el.classList.remove('is-high', 'is-low');
		if (ratio >= 0.5) el.classList.add('is-high');
		else if (ratio >= 0.02) el.classList.add('is-low');
	}

	function initListProgress() {
		if (!cfg.resume) return;
		var nodes = $$('[data-pg]');
		var dots = $$('[data-pgd]');
		if (!nodes.length && !dots.length) return;
		Pos.board(Pos.allLocal()).then(function (map) {
			nodes.forEach(function (el) {
				var srl = el.getAttribute('data-pg');
				var item = map[srl];
				if (!item) return;
				var ratio = typeof item.r === 'number' ? item.r : (item.t ? item.p / item.t : 0);
				ratio = Math.max(0, Math.min(1, ratio));
				if (ratio < 0.02) return;
				var bar = el.querySelector('i');
				if (bar) bar.style.setProperty('--pg', Math.round(ratio * 100) + '%');
				var tx = el.querySelector('em');
				if (tx) tx.textContent = Math.round(ratio * 100) + '%';
				el.hidden = false;
			});
			dots.forEach(function (el) { paintProgressDot(el, map); });
		});
	}

	/* ------------------------------------------------------------------
	   목록 모양 (카드형 / 노트형 / 줄 목록) — 목록 화면 위 토글로 바로 바꾸고 기억한다
	     v1.2.10: 게시판별 localStorage vrs:list_style:<mid> (mid 없으면 srl<module_srl>, 없으면 default).
	     이 게시판에서 고른 값이 없으면 스킨 설정(data-list-style)을 따른다. 예전 공통 키 vrs:list_style 은
	     읽지 않는다 — 남아 있는 공통 값이 게시판 기본값(/memo=노트형 등)을 덮지 않게 하기 위함이다.
	   ------------------------------------------------------------------ */
	function initListStyle() {
		var tog = document.getElementById('vrs-listtog');
		var list = document.getElementById('vrs-docs');
		if (!tog && !list) return;
		var stored = lsGet(bkey('vrs:list_style'));
		var style = (stored === 'card' || stored === 'line' || stored === 'qr') ? stored : cfg.listStyle;
		apply(style, false);

		function apply(next, remember) {
			style = (next === 'line' || next === 'qr') ? next : 'card';
			var root = document.documentElement;
			root.classList.toggle('vrs-ls-line', style === 'line');
			root.classList.toggle('vrs-ls-qr', style === 'qr');
			root.classList.toggle('vrs-ls-card', style === 'card');
			if (list) list.setAttribute('data-list-style', style);
			if (tog) {
				$$('[data-list-style]', tog).forEach(function (b) {
					var on = b.getAttribute('data-list-style') === style;
					b.setAttribute('aria-pressed', on ? 'true' : 'false');
				});
			}
			if (remember) lsSet(bkey('vrs:list_style'), style);
		}

		if (tog) {
			tog.addEventListener('click', function (e) {
				var b = (e.target && e.target.closest) ? e.target.closest('[data-list-style]') : null;
				if (!b) return;
				apply(b.getAttribute('data-list-style'), true);
			});
		}
	}

	/* ------------------------------------------------------------------
	   노트형 분류 칩 → 그 분류만 모아 보기 (v1.2.14)
	     노트형 카드의 분류 칩(.vrs-card-chip-cate[data-cat-url])은 카드 링크(.vrs-card-a) 안에 있어
	     그냥 두면 글 상세로 간다. 칩을 누르면(포커스에서 Enter·Space 도) 카드 이동을 막고
	     칩의 data-cat-url(분류 탭과 같은 category 필터 주소)로 이동한다.
	     capture 단계에서 받아 앵커 기본 동작과 카드 쪽 클릭 처리에 닿기 전에 끊는다.
	   ------------------------------------------------------------------ */
	function initCardCateLink() {
		function chipOf(t) {
			if (!t || !t.closest) return null;
			var c = t.closest('.vrs-card-chip-cate[data-cat-url]');
			return (c && c.getAttribute('data-cat-url')) ? c : null;
		}
		function go(c, e) {
			var url = c.getAttribute('data-cat-url');
			if (!url) return;
			if (e) {
				if (e.preventDefault) e.preventDefault();
				if (e.stopPropagation) e.stopPropagation();
			}
			window.location.href = url;
		}
		document.addEventListener('click', function (e) {
			if (e.defaultPrevented) return;
			if (typeof e.button === 'number' && e.button !== 0) return;
			var c = chipOf(e.target);
			if (c) go(c, e);
		}, true);
		document.addEventListener('keydown', function (e) {
			var k = e.key || '';
			if (k !== 'Enter' && k !== ' ' && k !== 'Spacebar') return;
			var c = chipOf(e.target);
			if (c) go(c, e);
		}, true);
	}

	/* ------------------------------------------------------------------
	   목록 정렬 기억 (v1.2.7) — 최신순(list_order asc) / 오래된순(list_order desc) / 최근 수정순(last_update desc)
	     정렬 버튼(#vrs-sort-btn)을 누르면 메뉴(#vrs-sort-menu)가 펼쳐지고, 고른 정렬을
	     게시판별 localStorage vrs:sort:<mid> 에 'sort_index:order_type' 으로 저장한다.
	     다음에 정렬 파라미터 없이 그 게시판 목록을 열면 list.html 이 머리에 넣는 스크립트가 이 값으로 붙여 이동한다.
	   ------------------------------------------------------------------ */
	function sortBid() {
		var bid = String(cfg.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
		if (!bid) bid = (cfg.moduleSrl && cfg.moduleSrl !== '0') ? ('srl' + cfg.moduleSrl) : 'default';
		return bid;
	}

	function initListSort() {
		var box = document.getElementById('vrs-sort');
		var btn = document.getElementById('vrs-sort-btn');
		var menu = document.getElementById('vrs-sort-menu');
		if (!box || !btn || !menu) return;

		function setOpen(open) {
			menu.hidden = !open;
			btn.setAttribute('aria-expanded', open ? 'true' : 'false');
		}

		btn.addEventListener('click', function (e) {
			if (e && e.stopPropagation) e.stopPropagation();
			setOpen(!!menu.hidden);
		});

		document.addEventListener('click', function (e) {
			if (menu.hidden) return;
			var t = e.target;
			if (t && box.contains(t)) return;
			setOpen(false);
		});

		document.addEventListener('keydown', function (e) {
			if (menu.hidden) return;
			var k = e.key || '';
			if (k === 'Escape' || k === 'Esc') {
				setOpen(false);
				try { btn.focus(); } catch (err) {}
			}
		});

		$$('.vrs-sort-opt', menu).forEach(function (a) {
			a.addEventListener('click', function () {
				var idx = a.getAttribute('data-sort-index') || '';
				var ord = a.getAttribute('data-sort-order') || '';
				if ((idx === 'list_order' || idx === 'last_update') && (ord === 'asc' || ord === 'desc')) {
					lsSet('vrs:sort:' + sortBid(), idx + ':' + ord);
				}
				setOpen(false);
			});
		});
	}

	/* ------------------------------------------------------------------
	   관리자 전용 글 묶음 접힘/펼침 기억 (v1.2.0 · v1.2.10 게시판별)
	     목록에서 <details> 를 접거나 펴면 그 선택을 localStorage vrs:admin_open:<mid> 에 기억해
	     다음에 그 게시판 목록을 열어도(다른 글을 보고 돌아와도) 그대로 유지한다. 저장한 값이 없으면
	     스킨 설정 admin_panel_open 의 기본 상태를 그대로 쓴다.
	   ------------------------------------------------------------------ */
	function initAdminPanel() {
		var box = document.getElementById('vrs-admin');
		if (!box) return;
		var stored = lsGet(bkey('vrs:admin_open'));
		if (stored === '1') box.open = true;
		else if (stored === '0') box.open = false;
		box.addEventListener('toggle', function () { lsSet(bkey('vrs:admin_open'), box.open ? '1' : '0'); });
	}

	/* ------------------------------------------------------------------
	   카드형 요약 두 줄 꽉 채우기 (v0.2.22)
	     list.html 이 요약 원문을 넉넉히(480) 담고 CSS(.vrs-card-sum)가 두 줄로 자르므로,
	     두 줄이 넘치는 원문은 두째 줄이 꽉 찬 채 '…' 로 끝난다.
	     다만 원문 자체가 한 줄과 두 줄 사이 길이면 두째 줄에 한두 글자만 남는다.
	     실제 조판을 재어(보이지 않는 복제본으로) 두째 줄이 반도 못 채우면
	     한 줄 말줄임(.vrs-sum-1l)으로 바꾼다. 원문 텍스트는 건드리지 않는다.
	   ------------------------------------------------------------------ */
	function initCardSummary() {
		var list = document.getElementById('vrs-docs');
		if (!list) return;
		var sums = $$('.vrs-card-sum', list);
		if (!sums.length) return;
		var raf = 0;

		/* 이 요약을 한 줄로 자를지 판단: '' = 그대로(한 줄에 다 들어가거나 두 줄이 꽉 참), '1l' = 한 줄 말줄임 */
		function decide(el) {
			var w = Math.floor(el.clientWidth);
			if (w <= 0) return '';
			var cs;
			try { cs = window.getComputedStyle(el); } catch (e) { return ''; }
			if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return '';
			var lh = parseFloat(cs.lineHeight);
			if (!lh) return '';
			/* 상태 클래스와 무관하게 원래(두 줄 클램프) 조판을 재도록 숨은 복제본을 만든다 */
			var probe = el.cloneNode(true);
			probe.classList.remove('vrs-sum-1l');
			probe.setAttribute('aria-hidden', 'true');
			probe.style.cssText = 'position:absolute!important;left:-99999px!important;top:0!important;visibility:hidden!important;pointer-events:none!important;width:' + w + 'px!important;max-width:none!important;';
			el.parentNode.appendChild(probe);
			var out = '';
			try {
				var pr = probe.getBoundingClientRect();
				var lines = Math.round(pr.height / lh);
				if (lines === 2) {
					var rects = null;
					try {
						var range = document.createRange();
						range.selectNodeContents(probe);
						rects = range.getClientRects();
					} catch (e2) { rects = null; }
					if (rects && rects.length) {
						/* getClientRects 는 클램프로 가려진 세째 줄 뒤도 돌려준다 — 보이는 두째 줄만 고른다 */
						var line2Top = pr.top + (lines - 1) * lh;
						var min = Infinity, max = -Infinity;
						for (var i = 0; i < rects.length; i++) {
							if (Math.abs(rects[i].top - line2Top) > lh * 0.45) continue;
							if (rects[i].left < min) min = rects[i].left;
							if (rects[i].right > max) max = rects[i].right;
						}
						if (min !== Infinity && (max - min) / w < 0.5) out = '1l';
					}
				}
			} finally {
				if (probe.parentNode) probe.parentNode.removeChild(probe);
			}
			return out;
		}

		function apply() {
			raf = 0;
			sums.forEach(function (el) {
				var want = decide(el) === '1l';
				if (want !== el.classList.contains('vrs-sum-1l')) el.classList.toggle('vrs-sum-1l', want);
			});
		}

		function schedule() {
			if (raf) return;
			raf = (window.requestAnimationFrame || window.setTimeout)(apply, 16);
		}

		apply();
		window.addEventListener('resize', schedule);
		window.addEventListener('load', schedule);
		if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
			try { document.fonts.ready.then(schedule); } catch (e) {}
		}
		if (window.ResizeObserver) {
			try { new ResizeObserver(schedule).observe(list); } catch (e) {}
		}
		/* 카드형/줄 목록 전환 뒤 다시 잰다 (initListStyle 의 클릭 처리가 먼저 돈다) */
		var tog = document.getElementById('vrs-listtog');
		if (tog) {
			tog.addEventListener('click', function (e) {
				var b = (e.target && e.target.closest) ? e.target.closest('[data-list-style]') : null;
				if (b) schedule();
			});
		}
	}

	/* ------------------------------------------------------------------
	   본문 문단 나누기

	   라이믹스는 본문을 <div class="document_123_4 rhymix_content xe_content"> 래퍼 하나에
	   담아 보내고(getContent), 그 안은 에디터에 따라 <p> 여러 개이거나 <p> 하나에
	   <br> 여러 개다. 그래서

	     (1) 래퍼·컨테이너는 풀어 그 안의 블록을 하나씩 세고
	     (2) <br> 로만 나뉜 텍스트 블록은 <br> 자리에서 문단 조각으로 나눈다.

	   이렇게 해야 이어 읽기 문단 번호와 책 넘김 쪽수가 실제 문단과 맞는다.
	   ------------------------------------------------------------------ */
	var SKIP_TAGS = { script: 1, style: 1, noscript: 1, template: 1, svg: 1, button: 1, input: 1, select: 1, textarea: 1 };
	var INLINE_TAGS = {
		a: 1, abbr: 1, b: 1, bdi: 1, bdo: 1, big: 1, br: 1, cite: 1, code: 1, data: 1, del: 1, dfn: 1,
		em: 1, font: 1, i: 1, img: 1, ins: 1, kbd: 1, mark: 1, q: 1, s: 1, samp: 1, small: 1, span: 1,
		strike: 1, strong: 1, sub: 1, sup: 1, time: 1, tt: 1, u: 1, var: 1, wbr: 1
	};
	/* 통째로 한 문단으로 세는 태그 (안을 쪼개지 않는다) */
	var ATOMIC_TAGS = {
		hr: 1, img: 1, iframe: 1, video: 1, audio: 1, canvas: 1, object: 1, embed: 1, picture: 1,
		table: 1, pre: 1, figure: 1, form: 1, fieldset: 1
	};
	var MEDIA_SEL = 'img,svg,iframe,video,audio,canvas,object,embed,picture';

	function tagOf(el) { return (el && el.tagName) ? el.tagName.toLowerCase() : ''; }
	function hasMedia(el) { return !!(el.querySelector && el.querySelector(MEDIA_SEL)); }
	function hasText(el) { return !!((el.textContent || '').replace(/\s+/g, '')); }

	/* 안에 블록 요소를 담은 상자(라이믹스 본문 래퍼·div·blockquote·ul 등)인가 */
	function isWrapper(el) {
		if (/(^|\s)(rhymix_content|xe_content)(\s|$)/.test(' ' + (el.className || '') + ' ')) return true;
		var kids = el.children;
		if (!kids || !kids.length) return false;
		for (var i = 0; i < kids.length; i++) {
			var t = tagOf(kids[i]);
			if (SKIP_TAGS[t]) continue;
			if (!INLINE_TAGS[t]) return true;
		}
		return false;
	}

	/* <br> 로만 줄이 바뀐 텍스트 블록을 문단 조각(<span data-vp-seg>)으로 나눈다.
	   나눌 것이 없으면 null. 조각은 제자리에 그대로 들어가므로 보이는 모양은 같다. */
	function splitByBr(el) {
		var kids = el.childNodes, i, brs = 0;
		for (i = 0; i < kids.length; i++) {
			if (kids[i].nodeType === 1 && tagOf(kids[i]) === 'br') brs++;
		}
		if (brs < 2) return null;
		if (el.getAttribute('data-vrs-split') === '1') {
			var done = [];
			for (i = 0; i < el.children.length; i++) {
				if (el.children[i].getAttribute('data-vp-seg') === '1') done.push(el.children[i]);
			}
			return done.length ? done : null;
		}

		var doc = el.ownerDocument;
		var runs = [], cur = null;
		for (i = 0; i < kids.length; i++) {
			var node = kids[i];
			if (node.nodeType === 1 && tagOf(node) === 'br') { cur = null; continue; }
			if (!cur) { cur = []; runs.push(cur); }
			cur.push(node);
		}

		var segs = [];
		runs.forEach(function (run) {
			var text = '', media = false;
			run.forEach(function (nd) {
				if (nd.nodeType === 3) text += nd.nodeValue;
				else media = true;
			});
			if (!text.replace(/\s+/g, '') && !media) return;	/* 빈 줄은 <br> 만 남기고 세지 않는다 */
			var span = doc.createElement('span');
			span.className = 'vrs-seg';
			el.insertBefore(span, run[0]);
			run.forEach(function (nd) { span.appendChild(nd); });
			segs.push(span);
		});
		el.setAttribute('data-vrs-split', '1');
		return segs.length ? segs : null;
	}

	function pushPara(el, out) {
		var tag = tagOf(el);
		if (ATOMIC_TAGS[tag]) { out.push(el); return; }
		var segs = splitByBr(el);
		if (segs) { segs.forEach(function (s) { out.push(s); }); return; }
		if (!hasText(el) && !hasMedia(el)) return;	/* 빈 블록은 문단으로 세지 않는다 */
		out.push(el);
	}

	function scanParas(root, out, depth) {
		var kids = root.children;
		if (!kids) return;
		for (var i = 0; i < kids.length; i++) {
			var el = kids[i];
			if (!el || el.nodeType !== 1) continue;
			var tag = tagOf(el);
			if (SKIP_TAGS[tag]) continue;
			if (depth < 5 && isWrapper(el)) { scanParas(el, out, depth + 1); continue; }
			pushPara(el, out);
		}
	}

	/* ------------------------------------------------------------------
	   책 넘김 마지막 쪽 안내 (v0.2.32)
	   · 마지막 쪽에서 더 넘기려는데 다음 글이 없으면 "더 이상 회차가
	     존재하지 않습니다." 를 잠깐 띄운다. 요소는 하나만 만들어 재사용하고
	     2.4초 뒤 스스로 사라진다.
	   ------------------------------------------------------------------ */
	var lastPageToast = (function () {
		var el = null, timer = 0;
		var TEXT = '더 이상 회차가 존재하지 않습니다.';
		function ensure() {
			if (el) return el;
			el = document.createElement('div');
			el.id = 'vrs-last-toast';
			el.className = 'vrs-toast';
			el.setAttribute('role', 'status');
			el.setAttribute('aria-live', 'polite');
			app.appendChild(el);
			return el;
		}
		return function (text) {
			var t = ensure();
			t.textContent = text || TEXT;
			t.classList.remove('on');
			void t.offsetWidth;	/* 연달아 불러도 나타남 동작이 처음부터 다시 시작되게 */
			t.classList.add('on');
			window.clearTimeout(timer);
			timer = window.setTimeout(function () { el.classList.remove('on'); timer = 0; }, 2400);
		};
	})();

	/* ------------------------------------------------------------------
	   뷰어 — 본문 문단 나누기와 이어 읽기
	   ------------------------------------------------------------------ */
	function Viewer() {
		var viewer = document.getElementById('vrs-viewer');
		if (!viewer) return;

		var srl = viewer.getAttribute('data-srl');
		var body = document.getElementById('vrs-body');
		var article = document.getElementById('vrs-article');
		var progressBar = document.getElementById('vrs-progress-bar');
		var resumeBox = document.getElementById('vrs-resume');
		var resumeTx = document.getElementById('vrs-resume-tx');
		var topBtn = document.getElementById('vrs-top');

		var paras = [];
		var current = 0;
		var total = 0;
		var saved = null;
		var jumped = false;
		var saveTimer = null;
		var lastSaveAt = 0;
		var resumeTimer = 0;
		var resumeDone = false;
		var bookMeasureTimer = 0;
		var snavEl = document.getElementById('vrs-snav');
		var mbarEl = document.getElementById('vrs-mbar');
		var mbarXBtn = document.getElementById('vrs-mbar-x');
		var mode = null;
		var book = null;
		var spread = 1;
		var spreadBox = document.getElementById('vrs-spread');
		var wheelBtn = document.getElementById('vrs-wheel');
		/* 방문자가 뷰어에서 고른 값(vrs:wheel:<mid>, v1.2.10 게시판별)이 있으면 그것, 없으면 게시판 스킨 설정(book_wheel) */
		var storedWheel = lsGet(bkey('vrs:wheel'));
		var wheelOn = (storedWheel === '1' || storedWheel === '0') ? (storedWheel === '1') : cfg.bookWheel;

		/* --- 문단 수집 --- */
		function collect() {
			paras = [];
			if (!body) return;
			var out = [];
			scanParas(body, out, 0);
			for (var i = 0; i < out.length; i++) {
				out[i].setAttribute('data-vp', String(i));
				paras.push(out[i]);
			}
			total = paras.length;
			viewer.setAttribute('data-vrs-paras', String(total));
		}

		/* --- 지금 읽고 있는 문단 --- */
		function measure() {
			if (!paras.length) return 0;
			if (mode === 'book' && book) return book.currentPara();
			var line = window.innerHeight * 0.28;
			var idx = 0;
			for (var i = 0; i < paras.length; i++) {
				var r = paras[i].getBoundingClientRect();
				if (r.bottom < line) { idx = i + 1; continue; }
				if (r.top < line) { idx = i; }
				else break;
			}
			return Math.max(0, Math.min(paras.length - 1, idx));
		}

		function scrollRatio() {
			if (!body) return 0;
			if (mode === 'book' && book) return book.ratio();
			var rect = body.getBoundingClientRect();
			var top = rect.top + window.pageYOffset;
			var height = rect.height - window.innerHeight;
			if (height <= 0) return 1;
			return Math.max(0, Math.min(1, (window.pageYOffset - top + 80) / height));
		}

		/* 글 상단 메뉴바(#vrs-mbar) 붙박이와 따라오는 팝업 ON/OFF —
		   sticky top 은 CSS 가 calc(--vrs-top-h + --vrs-hd-h + 8px) 로 계산한다. 여기서는 상단 바(#vrs-hd)의
		   실측 높이를 --vrs-hd-h 로 넣고, 메뉴바가 상단 바 아래에 붙은 상태(.is-stuck)를 표시한다.
		   붙기 전 흐름 안 메뉴바의 아래 끝(mbarFlowBottom)은 syncSnav·topSafe 가 기준으로 쓴다.
		   우측 끝 토글(#vrs-mbar-x, v1.2.0)은 스크롤을 따라 내려온 팝업(.is-stuck)의 표시를 켜고 끈다.
		   끄면 .is-mbar-off — 흐름 안 원래 자리의 메뉴바는 그대로 보이고 팝업만 감춘다. 선택은
		   localStorage vrs:mbar_pop:<mid>('off', v1.2.10 게시판별) 에 기억되어 다음 방문에도 유지되고, 토글을 다시 누르면 켜진다. */
		var MBAR_STICK_GAP = 8;
		var MBAR_POP_KEY = bkey('vrs:mbar_pop');
		var mbarHeightCache = 0;
		function mbarPopupOn() {
			return lsGet(MBAR_POP_KEY) !== 'off';
		}
		function applyMbarVisibility() {
			if (!mbarEl) return;
			var on = mbarPopupOn();
			/* hidden/display:none 대신 .is-mbar-off — 흐름 안 원래 자리에서는 그대로 보이고,
			   CSS(.vrs-mbar.is-stuck.is-mbar-off)가 상단 바 아래로 따라온 팝업일 때만 감춘다 */
			mbarEl.classList.toggle('is-mbar-off', !on);
			if (mbarXBtn) {
				var pressed = on ? 'true' : 'false';
				var tx = on ? '따라오는 팝업 메뉴 끄기' : '따라오는 팝업 메뉴 켜기';
				if (mbarXBtn.getAttribute('aria-pressed') !== pressed) mbarXBtn.setAttribute('aria-pressed', pressed);
				if (mbarXBtn.getAttribute('title') !== tx) mbarXBtn.setAttribute('title', tx);
				if (mbarXBtn.getAttribute('aria-label') !== tx) mbarXBtn.setAttribute('aria-label', tx);
			}
		}
		/* 메뉴바의 흐름 속 높이 — 항상 흐름 안에 보이는 메뉴바의 높이를 재고, 0 이면 마지막 높이를 쓴다 */
		function mbarSpaceHeight() {
			if (mbarEl) {
				var hh = mbarEl.offsetHeight || 0;
				if (hh > 0) mbarHeightCache = hh;
			}
			return mbarHeightCache;
		}
		function hideMbar() {
			lsSet(MBAR_POP_KEY, 'off');
			applyMbarVisibility();
			updateStickyMbar();
			syncSnav();
		}
		function showMbar() {
			lsRemove(MBAR_POP_KEY);
			applyMbarVisibility();
			updateStickyMbar();
			syncSnav();
		}
		function toggleMbar() {
			if (mbarPopupOn()) hideMbar();
			else showMbar();
		}
		function mbarFlowBottom() {
			if (!mbarEl) return 0;
			/* offsetTop·getBoundingClientRect 는 sticky 로 내려앉은 위치를 포함하므로, sticky 와 무관한
			   본문 상자 #vrs-viewer 의 흐름 위치 + 안쪽 위 여백(= 메뉴바가 놓이는 흐름 자리)에서 잰다.
			   (_viewer.html 에서 vrs-resume 은 position:fixed 라 흐름을 차지하지 않고 메뉴바가 맨 앞이다) */
			var v = document.getElementById('vrs-viewer');
			var y = window.pageYOffset || 0;
			var top;
			if (v) {
				var pad = 0;
				try { pad = parseFloat(window.getComputedStyle(v).paddingTop) || 0; } catch (e) {}
				top = v.getBoundingClientRect().top + y + pad;
			} else {
				top = mbarEl.getBoundingClientRect().top + y;
			}
			return top + mbarSpaceHeight();
		}
		function updateStickyMbar() {
			var hd = document.getElementById('vrs-hd');
			if (!hd) return;
			var hh = Math.round(hd.getBoundingClientRect().height || 0);
			if (hh > 0) document.documentElement.style.setProperty('--vrs-hd-h', hh + 'px');
			if (!mbarEl) return;
			/* X 로 팝업을 숨긴 동안(.is-mbar-off)에도 sticky 계산은 그대로 한다 — 흐름 안 자리로 돌아오면
			   .is-stuck 이 빠지면서 CSS 가 다시 보여 준다 */
			var stickTop = hd.getBoundingClientRect().bottom + MBAR_STICK_GAP;
			var stuck = (window.pageYOffset || 0) > 4 && mbarEl.getBoundingClientRect().top <= stickTop + 0.5;
			mbarEl.classList.toggle('is-stuck', stuck);
		}
		if (mbarEl && mbarXBtn) {
			mbarXBtn.addEventListener('click', function (e) {
				e.preventDefault();
				e.stopPropagation();
				toggleMbar();
			});
		}

		/* 상단 바(.vrs-hd)와 레이아웃 고정 헤더에 가리지 않는 기준 오프셋(v0.3.2) */
		function topSafe(extra) {
			var hd = document.getElementById('vrs-hd');
			var topH = 0;
			try { topH = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--vrs-top-h')) || 0; } catch (e) {}
			var hdH = hd ? (hd.getBoundingClientRect().height || 0) : 0;
			/* 스크롤 모드에서는 글 상단 메뉴바(#vrs-mbar)가 상단 바 아래에 붙박이로 따라오므로 그 높이만큼 더 비켜 준다 */
			var mbarH = (mbarEl && mode === 'scroll') ? (mbarSpaceHeight() + MBAR_STICK_GAP) : 0;
			return topH + hdH + mbarH + (typeof extra === 'number' ? extra : 12);
		}

		/* 우측 보조 내비(v0.3.2 · v1.0.0 · v1.0.1) — 스크롤이 본문에 들어가 상단 메뉴바가 위로 지나가면 보이고,
		   글 끝(마지막 화면)에 닿으면 숨긴다. 책 넘김·좁은 화면에서는 숨긴다.
		   본문 오른쪽 선(일반 보기는 .content_area, 전체 보기는 글 본문 단 #vrs-viewer, 없으면 #vrs-app)에
		   바짝 붙도록 left 를 계산한다. 화면이 좁으면 화면 안으로, 자동 스크롤 퀵메뉴(#vrs-as)가
		   실제로 떠 있고 이 내비와 겹치는 자리면 그 왼쪽으로 밀어 넣는다.
		   내비 어디를 잡고(버튼·링크 위에서도) 3px 넘게 끌면 화면 안 원하는 곳으로 옮길 수 있고,
		   놓은 위치는 localStorage vrs:snav_pos {"rx":..,"top":..} 에 기억한다 — rx 는 본문 오른쪽 선에서의
		   가로 오프셋, top 은 화면(뷰포트) 기준 top 이라 창 폭을 키우거나 줄여도 본문 글 오른쪽 선을 따라가고
		   스크롤해도 화면의 같은 자리에 머문다(창 높이가 바뀌어 화면 밖으로 나가면 화면 안으로 clamp).
		   v1.0.0 형식 {"rx","ty"}(문서 기준 top)은 처음 적용할 때 지금 스크롤 위치 기준 top = ty − scrollY 로
		   한 번 옮겨 저장하고, 화면 밖이면 기본 자리로 되돌린다. 더 예전 뷰포트 기준 {"left","top"} 값은
		   rx 만 본문 선 기준으로 바꿔 저장한다. 저장 위치가 있으면 자동 계산 대신 그 자리를 쓰고(is-flush 해제),
		   기본 자리 가까이(12px 이내)에 놓거나 구분선(.vrs-snav-sep)을 두 번 누르면 저장을 지워 자동 자리로 돌아간다.
		   끌고 놓은 뒤의 click 한 번은 캡처 단계에서 막아 버튼(맨 위로·이전/다음 글·목록)이 실행되지
		   않게 한다. */
		var SNAV_POS_KEY = 'vrs:snav_pos';
		var SNAV_SNAP_PX = 12;
		var SNAV_BOTTOM_OFF = 76;	/* css/viewer.css .vrs-snav 의 bottom:76px — 기본 자리 */
		var snavPos = (function () {
			var raw = lsGet(SNAV_POS_KEY);
			if (!raw) return null;
			try {
				var o = JSON.parse(raw);
				/* v1.0.1: {"rx","top"} — rx 는 본문 오른쪽 선 기준 가로 오프셋, top 은 화면(뷰포트) 기준 top */
				if (o && typeof o.rx === 'number' && typeof o.top === 'number' && isFinite(o.rx) && isFinite(o.top)) {
					return { rx: o.rx, top: o.top };
				}
				/* v1.0.0: {"rx","ty"} — ty 는 문서 기준 top 이라 처음 적용할 때 화면 기준 top 으로 한 번 옮긴다 */
				if (o && typeof o.rx === 'number' && typeof o.ty === 'number' && isFinite(o.rx) && isFinite(o.ty)) {
					return { rx: o.rx, legacyTy: o.ty };
				}
				/* 더 예전 뷰포트 기준 값 — 처음 적용할 때 본문 선 기준으로 한 번 옮긴다 */
				if (o && typeof o.left === 'number' && typeof o.top === 'number' && isFinite(o.left) && isFinite(o.top)) {
					return { legacyLeft: o.left, legacyTop: o.top };
				}
			} catch (e) {}
			return null;
		})();
		var snavDrag = null;
		var snavSuppressClick = false;
		var snavSuppressTimer = 0;

		function snavMetrics() {
			return {
				w: snavEl.offsetWidth || 44,
				h: snavEl.offsetHeight || 0,
				cw: document.documentElement.clientWidth || window.innerWidth || 0,
				ch: window.innerHeight || document.documentElement.clientHeight || 0
			};
		}

		/* 내비 가로 기준 — 본문 오른쪽 선. 일반 보기는 레이아웃 본문 상자(.content_area)의 우측 선,
		   전체 보기(?vrs_full=1)는 화면 끝이 아니라 글 본문 단(#vrs-viewer)의 우측 선을 쓴다.
		   창 폭을 바꾸면 이 선이 움직이고, 내비도 그 선을 따라간다. */
		function snavEdge() {
			var box = document.querySelector('.content_area') || document.getElementById('vrs-viewer') || document.getElementById('vrs-app');
			var rect = box ? box.getBoundingClientRect() : null;
			return rect ? Math.round(rect.right) : (document.documentElement.clientWidth || window.innerWidth || 0);
		}

		/* 자동 스크롤 퀵메뉴(#vrs-as)가 떠 있고 그 상자와 세로·가로로 겹치면 왼쪽으로 비켜 세운다(버튼이 가리지 않게).
		   겹치지 않으면 놓은 가로 위치를 그대로 둔다. */
		function snavAvoidAs(l, t, w, h) {
			var asEl = document.getElementById('vrs-as');
			if (!asEl || asEl.hidden || !document.documentElement.classList.contains('vrs-as-live')) return l;
			var ar = asEl.getBoundingClientRect();
			if (!(ar.width > 0 && ar.height > 0)) return l;
			if ((t + h) <= ar.top - 8 || t >= ar.bottom + 8) return l;
			if ((l + w) <= ar.left - 8 || l >= ar.right + 8) return l;
			return Math.max(0, Math.min(l, Math.round(ar.left) - w - 8));
		}

		/* 기본 자리(본문 우측 선에 바짝 붙는 자리) */
		function snavDefaultPos() {
			var m = snavMetrics();
			var edge = snavEdge();
			/* 화면 밖으로 나가지 않을 최대 위치 */
			var maxLeft = m.cw - m.w - 6;
			var top = Math.round(m.ch - SNAV_BOTTOM_OFF - m.h);
			var left = Math.min(edge, maxLeft);
			if (left < 4) left = 4;
			/* 자동 스크롤 퀵메뉴(#vrs-as)가 떠 있고 겹치면 그 왼쪽으로 비켜 세운다 */
			left = snavAvoidAs(left, Math.max(0, top), m.w, m.h);
			return { left: left, top: top, edge: edge };
		}

		/* 끌어 놓은 자리(저장 위치)를 적용한다 — rx 는 본문 오른쪽 선(snavEdge)에서의 가로 오프셋이라
		   창 폭을 키우거나 줄여도 본문 글 오른쪽 선을 따라가고, top 은 화면(뷰포트) 기준 top 이라
		   스크롤해도 화면의 같은 자리에 머문다. 화면 밖으로 나가는 부분은 화면 안으로 clamp 하며,
		   자동 스크롤 퀵메뉴(#vrs-as)와 겹치면 그 왼쪽으로 비켜 세운다. */
		function applySnavPos(rx, top) {
			if (!snavEl) return null;
			var m = snavMetrics();
			var maxL = Math.max(0, m.cw - m.w);
			var maxT = Math.max(0, m.ch - m.h);
			var l = Math.round(Math.min(Math.max(snavEdge() + rx, 0), maxL));
			var t = Math.round(Math.min(Math.max(top, 0), maxT));
			l = snavAvoidAs(l, t, m.w, m.h);
			snavEl.style.left = l + 'px';
			snavEl.style.top = t + 'px';
			snavEl.style.right = 'auto';
			snavEl.style.bottom = 'auto';
			snavEl.classList.remove('is-flush');
			return { left: l, top: t };
		}

		/* 예전 저장값을 화면 기준 {"rx","top"} 으로 한 번 옮겨 저장한다.
		   v1.0.0 {"rx","ty"} 는 ty − 지금 스크롤 위치를 화면 top 으로 삼되, 화면 밖이면(스크롤이 복원되지 않아
		   어긋난 값으로 보고) 기본 자리로 되돌린다. 더 예전 {"left","top"} 는 화면 좌표 그대로라 rx 만 바꾼다. */
		function convertLegacySnavPos() {
			if (!snavPos) return;
			var m = snavMetrics();
			var maxT = Math.max(0, m.ch - m.h);
			var maxL = Math.max(0, m.cw - m.w);
			var next = null;
			if (typeof snavPos.legacyTy === 'number') {
				var t = Math.round(snavPos.legacyTy - (window.pageYOffset || 0));
				if (t >= -1 && t <= m.ch - m.h + 1) next = { rx: Math.round(snavPos.rx), top: t };
			} else if (typeof snavPos.legacyLeft === 'number') {
				var l = Math.min(Math.max(snavPos.legacyLeft, 0), maxL);
				var lt = Math.min(Math.max(snavPos.legacyTop, 0), maxT);
				next = { rx: Math.round(l - snavEdge()), top: Math.round(lt) };
			}
			if (next) {
				snavPos = next;
				lsSet(SNAV_POS_KEY, JSON.stringify(snavPos));
			} else {
				resetSnavPos();	/* 이상한 예전 값은 지우고 기본 자리로 */
			}
		}

		/* 저장한 위치를 지우고 자동 flush 자리로 되돌린다(기본 자리 근처에 놓거나 구분선을 두 번 누를 때) */
		function resetSnavPos() {
			snavPos = null;
			lsRemove(SNAV_POS_KEY);
			if (!snavEl) return;
			snavEl.style.left = '';
			snavEl.style.right = '';
			snavEl.style.top = '';
			snavEl.style.bottom = '';
			snavEl.classList.remove('is-flush');
			if (!snavEl.hidden) positionSnav();
		}

		function positionSnav() {
			if (!snavEl) return;
			if (snavDrag && snavDrag.moved) return;	/* 끄는 동안에는 끌기 좌표가 기준 */
			if (snavPos && (typeof snavPos.legacyTy === 'number' || typeof snavPos.legacyLeft === 'number')) convertLegacySnavPos();
			if (snavPos) { applySnavPos(snavPos.rx, snavPos.top); return; }
			var p = snavDefaultPos();
			snavEl.style.left = p.left + 'px';
			snavEl.style.right = 'auto';
			snavEl.style.top = '';
			snavEl.style.bottom = '';
			/* 상자 우측 선에 정확히 붙었을 때만 왼쪽 모서리를 각지게 해 선과 한 몸처럼 보이게 */
			snavEl.classList.toggle('is-flush', p.left === p.edge);
		}

		/* 내비 끌기 — 어느 부분을 잡아도(버튼·링크 위에서도) 3px 넘게 움직이면 끌기 시작 */
		function snavPoint(e) {
			if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
			if (e.changedTouches && e.changedTouches.length) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
			return { x: e.clientX, y: e.clientY };
		}
		function snavDragStart(e) {
			if (!snavEl) return;
			if (e.type === 'mousedown' && e.button !== 0) return;
			var r = snavEl.getBoundingClientRect();
			var p = snavPoint(e);
			snavDrag = { x: p.x, y: p.y, left: r.left, top: r.top, w: r.width, h: r.height, moved: false };
			/* 링크 기본 드래그·텍스트 선택은 막되 click·dblclick 은 그대로 일어나게 둔다 */
			if (e.type === 'mousedown' && e.preventDefault) e.preventDefault();
		}
		function snavDragMove(e) {
			if (!snavDrag) return;
			var p = snavPoint(e);
			var dx = p.x - snavDrag.x, dy = p.y - snavDrag.y;
			if (!snavDrag.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
				snavDrag.moved = true;
				snavEl.classList.add('is-dragging');
			}
			if (!snavDrag.moved) return;
			var m = snavMetrics();
			var maxL = Math.max(0, m.cw - snavDrag.w);
			var maxT = Math.max(0, m.ch - snavDrag.h);
			snavEl.style.right = 'auto';
			snavEl.style.bottom = 'auto';
			snavEl.style.left = Math.round(Math.min(Math.max(snavDrag.left + dx, 0), maxL)) + 'px';
			snavEl.style.top = Math.round(Math.min(Math.max(snavDrag.top + dy, 0), maxT)) + 'px';
			snavEl.classList.remove('is-flush');
			if (e.type === 'touchmove' && e.cancelable) e.preventDefault();
		}
		function snavDragEnd() {
			if (!snavDrag) return;
			var moved = snavDrag.moved;
			snavDrag = null;
			if (!snavEl) return;
			snavEl.classList.remove('is-dragging');
			if (!moved) return;
			var r = snavEl.getBoundingClientRect();
			var left = Math.round(r.left), top = Math.round(r.top);
			var d = snavDefaultPos();
			if (Math.abs(left - d.left) <= SNAV_SNAP_PX && Math.abs(top - d.top) <= SNAV_SNAP_PX) {
				/* 기본 자리 가까이에 놓았으면 저장을 지우고 원래 자동 flush 자리로 되돌린다 */
				resetSnavPos();
			} else {
				/* 놓은 자리를 본문 오른쪽 선 기준 가로 오프셋(rx) + 화면(뷰포트) 기준 top 으로 기억한다.
				   자동 스크롤 퀵메뉴와 겹쳐 비켜 섰다면 실제로 보이는 자리를 그대로 저장한다. */
				var applied = applySnavPos(Math.round(left - snavEdge()), top) || { left: left, top: top };
				snavPos = { rx: Math.round(applied.left - snavEdge()), top: Math.round(applied.top) };
				lsSet(SNAV_POS_KEY, JSON.stringify(snavPos));
			}
			/* 끌고 놓은 뒤의 click 한 번은 삼켜 버튼·링크 동작이 실행되지 않게 한다 */
			snavSuppressClick = true;
			if (snavSuppressTimer) window.clearTimeout(snavSuppressTimer);
			snavSuppressTimer = window.setTimeout(function () { snavSuppressClick = false; snavSuppressTimer = 0; }, 400);
		}
		if (snavEl) {
			snavEl.addEventListener('mousedown', snavDragStart);
			document.addEventListener('mousemove', snavDragMove);
			document.addEventListener('mouseup', snavDragEnd);
			snavEl.addEventListener('touchstart', snavDragStart, { passive: true });
			document.addEventListener('touchmove', snavDragMove, { passive: false });
			document.addEventListener('touchend', snavDragEnd);
			document.addEventListener('touchcancel', snavDragEnd);
			snavEl.addEventListener('dragstart', function (e) { e.preventDefault(); });
			/* 구분선(빈틈) 줄을 두 번 누르면 저장 위치를 지우고 기본 자리로 되돌린다 */
			snavEl.addEventListener('dblclick', function (e) {
				var t = e.target;
				if (t && t.closest && t.closest('.vrs-snav-sep')) {
					e.preventDefault();
					resetSnavPos();
				}
			});
		}
		/* 끌기 뒤의 click 한 번을 캡처 단계에서 막는다(드래그로 페이지 이동·맨 위로가 실행되지 않게) */
		document.addEventListener('click', function (e) {
			if (!snavSuppressClick) return;
			snavSuppressClick = false;
			if (snavSuppressTimer) { window.clearTimeout(snavSuppressTimer); snavSuppressTimer = 0; }
			e.preventDefault();
			e.stopPropagation();
			if (e.stopImmediatePropagation) e.stopImmediatePropagation();
		}, true);

		function syncSnav() {
			if (!snavEl) return;
			var show = false;
			if (mode === 'scroll' && !isNarrow() && mbarEl) {
				var y = window.pageYOffset || 0;
				var hd = document.getElementById('vrs-hd');
				/* 메뉴바가 상단 바 아래에 붙박이(.is-stuck)로 따라와도 기준은 흐름 안 원래 자리.
				   상단 바의 아래 끝(y + hdBottom)이 흐름 속 메뉴바 아래 끝을 지나면 보인다. */
				var hdBottom = hd ? Math.max(0, hd.getBoundingClientRect().bottom) : 0;
				var mbarBottom = mbarFlowBottom();
				var artBottom = article ? article.getBoundingClientRect().bottom + y : 0;
				show = ((y + hdBottom) > (mbarBottom + 4)) && ((y + window.innerHeight) < (artBottom - 8));
			}
			snavEl.hidden = !show;
			app.classList.toggle('vrs-snav-on', show);
			if (show) positionSnav();
		}

		function paintProgress() {
			var r = scrollRatio();
			if (progressBar) progressBar.style.width = (r * 100).toFixed(2) + '%';
			if (topBtn) topBtn.hidden = window.pageYOffset < 500;
			current = measure();
			updateStickyMbar();
			syncSnav();
			/* v1.2.17: 책 넘김은 쪽을 넘길 때 .vrs-book-flow 의 transform 을 0.22s 애니메이션한다.
			   넘긴 직후의 currentPara() 는 아직 옮겨 가기 전 위치를 재므로 current 가 한 쪽 뒤처진다
			   (저장 위치 문단 p 와 쪽 비율 r 이 어긋나 다시 열면 엉뚱한 쪽에서 열렸다).
			   애니메이션이 끝난 뒤 한 번 더 재어 current 를 맞춘다. */
			if (mode === 'book' && book) {
				if (bookMeasureTimer) window.clearTimeout(bookMeasureTimer);
				bookMeasureTimer = window.setTimeout(function () {
					bookMeasureTimer = 0;
					if (mode === 'book' && book) current = measure();
				}, 280);
			}
		}

		/* --- 저장 --- */
		function persist(force) {
			if (!cfg.resume || !total) return;
			var t = nowSec();
			if (!force && t - lastSaveAt < 4) return;
			lastSaveAt = t;
			Pos.save(srl, { p: current, t: total, r: Math.round(scrollRatio() * 1000) / 1000 });
		}

		function scheduleSave() {
			if (saveTimer) return;
			saveTimer = window.setTimeout(function () {
				saveTimer = null;
				persist(false);
			}, 700);
		}

		/* --- 이어 읽기 --- */
		function percent(pos) {
			var r = typeof pos.r === 'number' ? pos.r : (pos.t ? pos.p / pos.t : 0);
			return Math.max(1, Math.min(99, Math.round(r * 100)));
		}

		/* v1.3.8: 저장 위치의 비율이 이 값 이상이면 '끝까지 읽음'으로 본다(진행률 99% 표시와 같은 기준).
		   이 자리에서 다시 열면 이어 읽지 않고 글 맨 위(스크롤) / 첫 쪽(책 넘김)에서 시작한다. */
		var FINISHED_R = 0.99;
		function isFinished(pos) {
			if (!pos) return false;
			var r = typeof pos.r === 'number' ? pos.r : (pos.t ? pos.p / pos.t : 0);
			return r >= FINISHED_R;
		}

		function goTo(pos, flash) {
			if (!paras.length || !pos) return;
			var idx = Math.max(0, Math.min(paras.length - 1, parseInt(pos.p, 10) || 0));
			if (mode === 'book' && book) {
				book.gotoPara(idx);
				jumped = true;
				paintProgress();
				return;
			}
			var el = paras[idx];
			if (!el) return;
			var er = el.getBoundingClientRect();
			var paraTop = er.top + window.pageYOffset;
			var y = paraTop - topSafe(14);
			/* v0.3.2: 북마크가 문단 안의 어느 높이(q, 0~1)를 가리키면 그 줄이 화면 위쪽(약 34%)에 오게 미세 보정.
			   짧은 문단이면 문단 윗변이 상단 바에 가리는 곳보다 위로 올라가지 않게 문단 기준 위치를 넘지 않는다. */
			var frac = Math.max(0, Math.min(1, parseFloat(pos.q) || 0));
			if (frac > 0 && er.height > 0) {
				var inset = Math.max(topSafe(14) + 10, Math.min(window.innerHeight * 0.34, window.innerHeight - 90));
				var lineY = paraTop + er.height * frac;
				y = Math.min(paraTop - topSafe(14), lineY - inset);
				if (y < 0) y = 0;
			}
			var smooth = !pos.instant;
			try { window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' }); } catch (e) { window.scrollTo(0, y); }
			jumped = true;
			if (flash) {
				el.classList.add('vrs-flash');
				window.setTimeout(function () { el.classList.remove('vrs-flash'); }, 2200);
			}
		}

		/* ------------------------------------------------------------------
		   v0.3.2: 메모판에서 게시글에 반영(수정)한 뒤 새로고침되면 수정한 곳으로 돌아가기
		     · js/memo.js 가 반영 직전에 sessionStorage 'vrs:memo_focus' 에
		       { srl, q: 수정된 새 글, old: 원문, y: 화면 위쪽 거리(px), r: 비율, vh, p(문단 번호), ts } 를 남긴다.
		     · 여기서는 본문에서 그 글(없으면 윗문단)을 찾아 같은 화면 위치로 스크롤하고 잠깐 강조한다.
		     ------------------------------------------------------------------ */
		function readMemoFocus() {
			try {
				var raw = window.sessionStorage.getItem('vrs:memo_focus');
				if (!raw) return null;
				var f = JSON.parse(raw);
				window.sessionStorage.removeItem('vrs:memo_focus');
				if (!f || String(f.srl) !== String(srl)) return null;
				if (f.ts && (Date.now() - f.ts) > 10 * 60 * 1000) return null;
				return f;
			} catch (e) { return null; }
		}
		function normTextMap(text) {
			var out = '', idx = [], prevSp = true;
			for (var i = 0; i < text.length; i++) {
				var ch = text.charAt(i);
				if (ch === '\u00a0') ch = ' ';
				if (/\s/.test(ch)) {
					if (prevSp) continue;
					out += ' '; idx.push(i); prevSp = true;
				} else { out += ch; idx.push(i); prevSp = false; }
			}
			if (out.charAt(out.length - 1) === ' ') { out = out.slice(0, -1); idx.pop(); }
			return { s: out, idx: idx };
		}
		function findTextInBody(query) {
			if (!body || !query) return null;
			var flat = '', entries = [];
			function walk(node) {
				for (var n = node.firstChild; n; n = n.nextSibling) {
					if (n.nodeType === 3) { entries.push({ node: n, base: flat.length }); flat += n.nodeValue; }
					else if (n.nodeType === 1) {
						var tag = n.tagName ? n.tagName.toUpperCase() : '';
						if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;
						if (n.classList && (n.classList.contains('view_copy') || n.classList.contains('vrs-memo-skip'))) continue;
						if (tag === 'BR') { flat += '\n'; continue; }
						walk(n);
					}
				}
			}
			walk(body);
			if (!flat) return null;
			var nm = normTextMap(flat);
			var q = String(query).replace(/[\s\u00a0]+/g, ' ').trim();
			var pos = -1, qlen = 0;
			var tries = [q];
			if (q.length > 80) tries.push(q.slice(0, 80));
			if (q.length > 36) tries.push(q.slice(0, 36));
			if (q.length > 16) tries.push(q.slice(0, 16));
			for (var ti = 0; ti < tries.length; ti++) {
				if (!tries[ti]) continue;
				pos = nm.s.indexOf(tries[ti]);
				if (pos >= 0) { qlen = tries[ti].length; break; }
			}
			if (pos < 0) return null;
			var fStart = nm.idx[pos], fLast = nm.idx[pos + qlen - 1];
			function toDom(p) {
				var lo = 0, hi = entries.length - 1;
				while (lo <= hi) {
					var mid = (lo + hi) >> 1, e = entries[mid], len = e.node.nodeValue ? e.node.nodeValue.length : 0;
					if (p < e.base) hi = mid - 1;
					else if (p >= e.base + len) lo = mid + 1;
					else return { node: e.node, offset: p - e.base };
				}
				return null;
			}
			var a = toDom(fStart), b = toDom(fLast);
			if (!a || !b) return null;
			var range;
			try {
				range = document.createRange();
				range.setStart(a.node, a.offset);
				range.setEnd(b.node, Math.min(b.offset + 1, (b.node.nodeValue || '').length));
			} catch (e) { return null; }
			var rect = null;
			try {
				var rs = range.getClientRects ? range.getClientRects() : null;
				for (var i = 0; i < (rs ? rs.length : 0); i++) { if (rs[i].width > 0 || rs[i].height > 0) { rect = rs[i]; break; } }
				if (!rect) rect = range.getBoundingClientRect();
			} catch (e2) {}
			var para = null;
			for (var pi = 0; pi < paras.length; pi++) { if (paras[pi].contains(a.node)) { para = paras[pi]; break; } }
			if (para && (!rect || (!rect.width && !rect.height))) rect = para.getBoundingClientRect();
			return (rect && (rect.width || rect.height)) ? { rect: rect, para: para } : null;
		}
		function restoreMemoFocus(mf) {
			if (!mf) return;
			var vh = window.innerHeight || 600;
			var offset = (Math.abs(vh - (mf.vh || vh)) < 90 && typeof mf.y === 'number') ? mf.y : (Number(mf.r) || 0.35) * vh;
			offset = Math.max(topSafe(14) + 12, Math.min(vh * 0.7, offset));
			var hit = findTextInBody(mf.q) || (mf.old ? findTextInBody(mf.old) : null);
			var pEl = null;
			if (hit && hit.para) pEl = hit.para;
			var pIdx = pEl ? paras.indexOf(pEl) : -1;
			if (pIdx < 0 && typeof mf.p === 'number' && paras[mf.p]) { pIdx = mf.p; pEl = paras[pIdx]; }
			if (mode === 'book' && book) {
				if (pIdx >= 0) { book.gotoPara(pIdx); jumped = true; paintProgress(); }
				return;
			}
			var targetTop = null;
			if (hit && hit.rect) targetTop = hit.rect.top + window.pageYOffset - offset;
			else if (pEl) targetTop = pEl.getBoundingClientRect().top + window.pageYOffset - offset;
			if (targetTop === null) return;
			try { window.scrollTo({ top: Math.max(0, Math.round(targetTop)), behavior: 'auto' }); } catch (e) { window.scrollTo(0, Math.max(0, Math.round(targetTop))); }
			jumped = true;
			if (pEl) {
				pEl.classList.add('vrs-flash');
				window.setTimeout(function () { pEl.classList.remove('vrs-flash'); }, 2200);
			}
			paintProgress();
		}

		function hideResume() {
			if (resumeTimer) { window.clearTimeout(resumeTimer); resumeTimer = 0; }
			if (resumeBox) resumeBox.hidden = true;
		}

		function showResume(pos) {
			if (!resumeBox || !cfg.resumeNotice) return;
			if (!pos || (pos.p || 0) <= 0) return;
			if (typeof pos.r === 'number' && pos.r < 0.005) return;	/* v1.2.17: 맨 앞(0%)에 머문 기록으로는 안내하지 않는다 */
			if (resumeDone) return;	/* v0.3.2: 안내는 한 번만 띄운다 */
			resumeDone = true;
			if (resumeTx) {
				resumeTx.innerHTML = '지난번 <b>' + percent(pos) + '%</b> 읽은 대목부터 이어 봅니다.';
			}
			resumeBox.hidden = false;
			/* v0.3.2: 10초 뒤 저절로 사라진다(타이머는 한 번만). 버튼을 누르면 기존대로 동작 */
			if (resumeTimer) window.clearTimeout(resumeTimer);
			resumeTimer = window.setTimeout(function () {
				resumeTimer = 0;
				resumeBox.hidden = true;
			}, 10000);
			var go = document.getElementById('vrs-resume-go');
			var first = document.getElementById('vrs-resume-first');
			var close = document.getElementById('vrs-resume-x');
			if (go) go.addEventListener('click', function () { goTo(saved, true); });
			if (first) first.addEventListener('click', function () {
				if (mode === 'book' && book) { book.first(); paintProgress(); current = 0; }
				else window.scrollTo({ top: 0, behavior: 'smooth' });
				hideResume();
				Pos.save(srl, { p: 0, t: total, r: 0 });
			});
			if (close) close.addEventListener('click', hideResume);
		}

		/* --- 책 넘김 --- */
		function Book() {
			var wrap = document.createElement('div');
			wrap.className = 'vrs-book';
			var bar = document.createElement('div');
			bar.className = 'vrs-book-bar';
			/* 작성자·관리자에게만(data-edit-url): 책 넘김 바에 [수정] 링크를 둔다(v0.3.1).
			   책 넘김 모드에서는 글 머리(.vrs-article-hd)를 감추므로 바에서 바로 고칠 수 있게 한다. */
			var editUrl = viewer.getAttribute('data-edit-url') || '';
			var editHtml = '';
			if (editUrl) {
				var editHref = editUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
				editHtml = '<a class="vrs-btn vrs-btn-sm vrs-book-edit" href="' + editHref + '" title="이 글 수정">' +
					'<svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-pencil"></use></svg><span class="vrs-edit-tx">수정</span></a>';
			}
			bar.innerHTML = '<button type="button" class="vrs-btn vrs-btn-sm vrs-btn-i" data-nav="prev" aria-label="이전 쪽" title="이전 쪽">' +
				'<svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-left"></use></svg></button>' +
				'<span class="vrs-book-pg"></span>' +
				'<button type="button" class="vrs-btn vrs-btn-sm vrs-btn-i" data-nav="next" aria-label="다음 쪽" title="다음 쪽">' +
				'<svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-right"></use></svg></button>' + editHtml;
			var win = document.createElement('div');
			win.className = 'vrs-book-win';
			win.tabIndex = 0;
			win.innerHTML = '<div class="vrs-book-zone prev" aria-hidden="true"><svg width="16" height="16"><use href="#vrs-i-left"></use></svg></div>' +
				'<div class="vrs-book-zone next" aria-hidden="true"><svg width="16" height="16"><use href="#vrs-i-right"></use></svg></div>';
			var flow = document.createElement('div');
			flow.className = 'vrs-book-flow';
			var view = document.createElement('div');
			view.className = 'vrs-book-view';
			view.appendChild(flow);
			win.appendChild(view);

			var holder = article ? article.querySelector('.vrs-body') : body;
			var place = null;
			var page = 0, pages = 1, per = 1, col = 0, gap = 0, step = 0, h = 0, totalCols = 1;

			function mount() {
				place = document.createElement('span');
				place.style.display = 'none';
				holder.parentNode.insertBefore(place, holder);
				wrap.appendChild(bar);
				wrap.appendChild(win);
				holder.parentNode.insertBefore(wrap, place.nextSibling);
				flow.appendChild(holder);
				holder.classList.add('vrs-book-source');
			}

			function unmount() {
				if (!place) return;
				holder.classList.remove('vrs-book-source');
				holder.style.cssText = '';
				place.parentNode.insertBefore(holder, place);
				place.parentNode.removeChild(place);
				place = null;
				if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
			}

			/* 책 넘김 모드에서는 본문만 남기므로, 화면 높이에서 상단 바·책 넘김 바·여백을 뺀
			   나머지를 책 창(.vrs-book-view) 높이로 준다(v0.2.26). 실제 위치를 재서 계산하므로
			   일반 화면(레이아웃 헤더가 있어 상단 바가 내려가 있음)과 vrs_full=1 전체 화면,
			   1쪽/2쪽 펼침, 모바일에서 모두 같은 규칙으로 화면을 꽉 채운다. */
			function bookViewHeight() {
				var y = window.pageYOffset || document.documentElement.scrollTop || 0;
				var winDocTop = win.getBoundingClientRect().top + y;
				var cs = null;
				try { cs = window.getComputedStyle(win); } catch (e) {}
				var pt = cs ? (parseFloat(cs.paddingTop) || 0) : 0;
				var pb = cs ? (parseFloat(cs.paddingBottom) || 0) : 0;
				var bd = cs ? ((parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0)) : 0;
				var bottomGap = isNarrow() ? 8 : 12;
				var avail = window.innerHeight - winDocTop - pt - pb - bd - bottomGap;
				return Math.max(220, Math.round(avail));
			}

			function layout(keepPara) {
				var paraIdx = typeof keepPara === 'number' ? keepPara : current;
				/* 칸 폭을 정수로 자르면(clientWidth) 실제 칸 폭과 어긋나 쪽을 넘길수록 옆으로 밀린다.
				   소수까지 담기는 실제 폭으로 계산해 브라우저가 만든 칸과 정확히 맞춘다(v0.2.26). */
				var width = view.getBoundingClientRect().width || view.clientWidth || (win.clientWidth - (parseFloat(getComputedStyle(win).paddingLeft) * 2));
				per = (effectiveSpread() === 2) ? 2 : 1;
				gap = per === 2 ? 80 : 0;
				col = (width - gap * (per - 1)) / per;
				if (per === 2 && (!isFinite(col) || col < 260)) {
					/* 창이 좁아 두 컬럼이 여유 있게 들어가지 않으면 1쪽으로 대신 보여 준다 */
					per = 1;
					gap = 0;
					col = Math.round(width);
				}
				if (!isFinite(col) || col < 120) {
					per = 1;
					gap = 0;
					col = Math.max(160, Math.round(width));
				}
				h = bookViewHeight();
				/* column-width 와 column-count 를 함께 지정하면 넓은 전체 화면(vrs_full=1)에서 크롬이
				   두 칸을 한 쪽에 놓지 않고 한 칸씩 건너뛰어 배치했다(v0.2.26). 칸 수만 지정하면
				   브라우저가 (폭 - 간격) / 칸수 로 칸 폭을 계산하므로 위의 col 값과도 맞는다. */
				flow.style.columnWidth = 'auto';
				flow.style.columnCount = String(per);
				flow.style.columnGap = gap + 'px';
				flow.style.height = h + 'px';
				flow.style.transform = 'translateX(0)';
				step = (col + gap) * per;
				totalCols = Math.max(1, Math.round((flow.scrollWidth + gap) / (col + gap)));
				pages = Math.max(1, Math.ceil(totalCols / per));
				page = 0;
				if (typeof paraIdx === 'number' && paras[paraIdx]) {
					var pr = paras[paraIdx].getBoundingClientRect();
					var wr = flow.getBoundingClientRect();
					var x = pr.left - wr.left;
					page = Math.max(0, Math.min(pages - 1, Math.floor(x / step)));
				}
				render();
			}

			function render() {
				flow.style.transform = 'translateX(' + (-page * step) + 'px)';
				var pg = bar.querySelector('.vrs-book-pg');
				var first = page * per + 1;
				var last = Math.min(totalCols, first + per - 1);
				if (pg) pg.textContent = (totalCols > 1 ? (first + (last > first ? '–' + last : '') + ' / ' + totalCols) : '1 / 1');
				var prev = bar.querySelector('[data-nav="prev"]');
				var next = bar.querySelector('[data-nav="next"]');
				if (prev) prev.disabled = page <= 0;
				/* 마지막 쪽에서도 '다음 쪽' 버튼은 살려 둔다(v0.2.32): 누르면 다음 글로 넘어가거나,
				   다음 글이 없으면 더 이상 회차가 없다는 안내를 띄운다. */
				if (next) next.disabled = false;
			}

			function go(delta) {
				var next = page + delta;
				if (next < 0) return;
				if (next > pages - 1) {
					if (delta > 0) {
						var link = viewer.getAttribute('data-next-url');
						if (link) { window.location.href = link; return; }
						/* 다음 글이 없을 때(마지막 책 넘김) 안내 문구(v0.2.32) */
						lastPageToast();
					}
					return;
				}
				page = next;
				render();
				paintProgress();
				scheduleSave();
			}

			function ratio() {
				if (pages <= 1) return 1;
				return Math.max(0, Math.min(1, page / (pages - 1)));
			}

			function currentPara() {
				/* 지금 보이는 쪽(1쪽이면 한 컬럼, 2쪽이면 두 컬럼)에 놓인 첫 문단 */
				if (!paras.length) return 0;
				var vr = view.getBoundingClientRect();
				var left = vr.left - 2;
				var right = vr.left + step - 2;
				var idx = current;
				for (var i = 0; i < paras.length; i++) {
					var r = paras[i].getBoundingClientRect();
					if (r.left >= left && r.left < right) { idx = i; break; }
				}
				return idx;
			}

			bar.addEventListener('click', function (e) {
				var btn = e.target.closest ? e.target.closest('[data-nav]') : null;
				if (!btn) return;
				go(btn.getAttribute('data-nav') === 'next' ? 1 : -1);
			});
			win.addEventListener('click', function (e) {
				/* 화살표 아이콘(svg/use)을 눌러도 그 감싸는 영역의 next/prev 를 따른다(v0.2.32) */
				var zone = (e.target && e.target.closest) ? e.target.closest('.vrs-book-zone') : null;
				if (zone) {
					go(zone.classList.contains('next') ? 1 : -1);
					return;
				}
				if (e.target.closest && e.target.closest('a')) return;
				go(1);
			});
			var wheelAt = 0;
			var WHEEL_MIN = 20;	/* 이보다 작은 흔들림은 무시 */
			var WHEEL_GAP = 300;	/* 한 번 넘긴 뒤 쿨다운(ms): 트랙패드 관성으로 여러 쪽이 넘어가지 않게 */
			win.addEventListener('wheel', function (e) {
				/* 휠 넘김 옵션이 꺼져 있으면 브라우저 스크롤을 그대로 둔다 */
				if (!wheelOn) return;
				var dy = e.deltaY || 0, dx = e.deltaX || 0;
				var delta = Math.abs(dy) >= Math.abs(dx) ? dy : dx;
				if (Math.abs(delta) < WHEEL_MIN) return;
				e.preventDefault();	/* 쪽이 넘어갈 때 뒤의 문서가 함께 흔들리지 않게 */
				var t = Date.now();
				if (t - wheelAt < WHEEL_GAP) return;
				wheelAt = t;
				go(delta > 0 ? 1 : -1);
			}, { passive: false });

			var touchX = null, touchY = null;
			win.addEventListener('touchstart', function (e) {
				touchX = e.touches[0].clientX;
				touchY = e.touches[0].clientY;
			}, { passive: true });
			win.addEventListener('touchend', function (e) {
				if (touchX === null) return;
				var dx = e.changedTouches[0].clientX - touchX;
				var dy = e.changedTouches[0].clientY - touchY;
				touchX = null;
				if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
			});

			return {
				open: function () { mount(); layout(); },
				close: unmount,
				layout: layout,
				go: go,
				ratio: ratio,
				currentPara: currentPara,
				gotoPara: function (idx) { layout(idx); },
				first: function () { page = 0; render(); }
			};
		}

		/* --- 한 화면에 보일 쪽 수 (책 넘김: 1쪽 / 2쪽) --- */
		function effectiveSpread() {
			/* 좁은 화면에서는 2쪽을 골라 두었어도 1쪽으로 보여 준다 */
			return (spread === 2 && !isNarrow()) ? 2 : 1;
		}

		function syncWheel() {
			if (!wheelBtn) return;
			var onBook = mode === 'book';
			wheelBtn.hidden = !onBook;	/* 스크롤 모드에서는 숨김 */
			wheelBtn.setAttribute('aria-pressed', wheelOn ? 'true' : 'false');
			wheelBtn.classList.toggle('on', wheelOn);
			var label = wheelOn ? '마우스 휠로 쪽 넘기기 (켜짐)' : '마우스 휠로 쪽 넘기기 (꺼짐)';
			wheelBtn.setAttribute('title', label);
			wheelBtn.setAttribute('aria-label', label);
		}

		function setWheel(on) {
			on = !!on;
			if (on === wheelOn) return;
			wheelOn = on;
			lsSet(bkey('vrs:wheel'), wheelOn ? '1' : '0');
			syncWheel();
		}

		function syncSpread() {
			var onBook = mode === 'book';
			var eff = effectiveSpread();
			app.classList.toggle('is-spread-2', onBook && eff === 2);
			syncWheel();
			if (!spreadBox) return;
			spreadBox.hidden = !onBook;
			$$('[data-spread]', spreadBox).forEach(function (b) {
				var v = parseInt(b.getAttribute('data-spread'), 10);
				var on = (v === eff);
				b.setAttribute('aria-pressed', on ? 'true' : 'false');
				b.classList.toggle('on', on);
				if (v === 2) {
					b.disabled = onBook && isNarrow();
					b.title = b.disabled ? '좁은 화면에서는 1쪽으로 표시합니다' : '한 화면에 2쪽 펼침';
					b.setAttribute('aria-label', b.title);
				}
			});
		}

		function setSpread(v) {
			v = v === 2 ? 2 : 1;
			if (v === spread) return;
			var at = (mode === 'book' && book) ? book.currentPara() : current;
			spread = v;
			lsSet(bkey('vrs:spread'), String(spread));
			syncSpread();
			if (mode === 'book' && book) book.layout(at);
			paintProgress();
			scheduleSave();
		}

		/* --- 읽기 방식 --- */
		function setMode(next, remember) {
			next = next === 'book' ? 'book' : 'scroll';
			if (next === mode && (next !== 'book' || book)) return;
			var paraNow = current;
			if (next === 'book') {
				if (!book) book = Book();
				mode = 'book';
				app.classList.add('is-book');
				/* 책 넘김은 본문만 화면에 채우므로, 스크롤해 있던 위치를 맨 위로 되돌린 뒤 조판한다 */
				if (window.pageYOffset) window.scrollTo(0, 0);
				syncSpread();
				book.open();
				book.gotoPara(paraNow);
			} else {
				if (book) { book.close(); }
				mode = 'scroll';
				app.classList.remove('is-book');
				syncSpread();
				var el = paraNow > 0 ? paras[paraNow] : null;
				if (el) {
					var y = el.getBoundingClientRect().top + window.pageYOffset - topSafe(14);
					window.scrollTo(0, Math.max(0, y));
				}
			}
			$$('[data-mode]').forEach(function (b) {
				var on = b.getAttribute('data-mode') === mode;
				b.setAttribute('aria-pressed', on ? 'true' : 'false');
				b.classList.toggle('on', on);
			});
			if (remember) lsSet(bkey('vrs:mode'), mode);
			paintProgress();
		}

		/* --- 글자 크기 --- */
		function initFont() {
			var base = cfg.font || (isNarrow() ? 18 : 17);
			var stored = parseInt(lsGet(bkey('vrs:font')), 10);
			var size = (stored >= 13 && stored <= 30) ? stored : base;
			var label = document.getElementById('vrs-font-lv');
			function apply(n, remember) {
				size = Math.max(13, Math.min(30, n));
				app.style.setProperty('--vrs-font', size + 'px');
				if (label) label.textContent = size;
				if (remember) lsSet(bkey('vrs:font'), String(size));
				if (mode === 'book' && book) book.layout(current);
			}
			var minus = document.getElementById('vrs-font-minus');
			var plus = document.getElementById('vrs-font-plus');
			if (minus) minus.addEventListener('click', function () { apply(size - 1, true); });
			if (plus) plus.addEventListener('click', function () { apply(size + 1, true); });
			apply(size, false);
			return { apply: apply, get: function () { return size; } };
		}

		/* --- 목록 서랍 --- */
		function initDrawer() {
			var drawer = document.getElementById('vrs-drawer');
			if (!drawer) return;
			var tg = document.getElementById('vrs-drawer-tg');
			var x = document.getElementById('vrs-drawer-x');
			var veil = document.createElement('div');
			veil.className = 'vrs-veil';
			veil.hidden = true;
			document.body.appendChild(veil);

			function open() {
				drawer.hidden = false;
				veil.hidden = false;
				requestAnimationFrame(function () { drawer.classList.add('open'); });
				document.body.classList.add('vrs-drawer-open');
				if (tg) tg.setAttribute('aria-expanded', 'true');
			}
			function close() {
				drawer.classList.remove('open');
				veil.hidden = true;
				document.body.classList.remove('vrs-drawer-open');
				if (tg) tg.setAttribute('aria-expanded', 'false');
				window.setTimeout(function () { if (!drawer.classList.contains('open')) drawer.hidden = true; }, 240);
			}
			if (tg) tg.addEventListener('click', function (e) {
				/* 뷰어에서는 서랍을 여닫고, 드로어가 없는 화면에서는 링크(목록 URL)로 이동한다 */
				e.preventDefault();
				if (drawer.classList.contains('open')) close(); else open();
			});
			if (x) x.addEventListener('click', close);
			veil.addEventListener('click', close);
			document.addEventListener('keydown', function (e) {
				if (e.key === 'Escape') close();
			});
			/* 서랍 글 목록에도 읽은 위치를 표시한다 */
			function paintDrawerProgress() {
				var nodes = $$('[data-pg]', drawer);
				var dots = $$('[data-pgd]', drawer);
				if (!nodes.length && !dots.length) return;
				Pos.board(Pos.allLocal()).then(function (map) {
					nodes.forEach(function (el) {
						var item = map[el.getAttribute('data-pg')];
						if (!item) return;
						var ratio = typeof item.r === 'number' ? item.r : 0;
						if (ratio < 0.02) return;
						var bar = el.querySelector('i');
						if (bar) bar.style.setProperty('--pg', Math.round(ratio * 100) + '%');
						el.hidden = false;
					});
					dots.forEach(function (el) { paintProgressDot(el, map); });
				});
			}
			paintDrawerProgress();

			/* 서랍 페이지 번호: 글 화면은 그대로 두고 게시판 목록 페이지만 받아와
			   서랍 안의 목록과 페이지 번호를 바꾼다(예전에는 글 화면을 떠나 목록으로 갔다). */
			var listBox = drawer.querySelector('.vrs-drawer-list');
			var pagerBox = drawer.querySelector('.vrs-pager');
			var viewerEl = document.getElementById('vrs-viewer');
			var currentSrl = viewerEl ? (viewerEl.getAttribute('data-srl') || '') : '';
			var paging = false;

			function drawerTitle(li) {
				var el = li.querySelector('.vrs-line-t') || li.querySelector('.vrs-card-t') || li.querySelector('a');
				if (!el) return '';
				var clone = el.cloneNode(true);
				$$('.vrs-line-cmt', clone).forEach(function (c) { c.parentNode.removeChild(c); });
				/* v1.3.12: 카드의 회차 번호 배지(.vrs-card-no)는 서랍 제목에 넣지 않는다(첫 쪽 서랍과 같은 모양) */
				$$('.vrs-card-no', clone).forEach(function (c) { c.parentNode.removeChild(c); });
				return (clone.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
			}

			function drawerItem(li) {
				var srl = li.getAttribute('data-doc') || '';
				var a = li.querySelector('a[href]');
				var item = document.createElement('li');
				item.className = 'vrs-drawer-it' + (srl && srl === currentSrl ? ' on' : '');
				item.setAttribute('data-doc', srl);
				var link = document.createElement('a');
				link.setAttribute('href', a ? a.getAttribute('href') : '#');
				var t = document.createElement('span');
				t.className = 'vrs-drawer-t';
				if (cfg.listProgress === 'D') {
					var dot = document.createElement('span');
					dot.className = 'vrs-pgd vrs-pgd-sm';
					dot.setAttribute('data-pgd', srl);
					dot.setAttribute('aria-hidden', 'true');
					t.appendChild(dot);
				}
				/* v1.3.12: 관리자 전용(PRIVATE) 글은 목록 카드의 자물쇠(.vrs-card-lk)를 서랍 항목에도 그대로 단다 */
				if (li.querySelector('.vrs-card-lk')) {
					var lk = document.createElement('span');
					lk.className = 'vrs-drawer-lk';
					lk.setAttribute('aria-hidden', 'true');
					lk.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" style="display:inline-block;vertical-align:-2px;margin-right:4px;color:var(--vrs-lock)" aria-hidden="true"><use href="#vrs-i-lock"></use></svg>';
					t.appendChild(lk);
				}
				t.appendChild(document.createTextNode(drawerTitle(li)));
				link.appendChild(t);
				if (cfg.listProgress === 'Y') {
					var pg = document.createElement('span');
					pg.className = 'vrs-pg vrs-pg-sm';
					pg.setAttribute('data-pg', srl);
					pg.hidden = true;
					pg.appendChild(document.createElement('i'));
					link.appendChild(pg);
				}
				item.appendChild(link);
				return item;
			}

			function loadDrawerPage(href) {
				if (paging || !window.fetch || !window.DOMParser) return;
				paging = true;
				if (pagerBox) pagerBox.setAttribute('aria-busy', 'true');
				/* v1.3.12: 서랍 쪽 이동 — 이 헤더가 있으면 관리자에 한해 서버(list.html)가 PRIVATE 글까지 넣어 그 쪽을 그린다 */
				window.fetch(href, { credentials: 'same-origin', headers: { 'X-Vrs-Drawer': '1' } })
					.then(function (res) {
						if (!res.ok) throw new Error('http ' + res.status);
						return res.text();
					})
					.then(function (html) {
						var doc = new DOMParser().parseFromString(html, 'text/html');
						var lis = $$('#vrs-docs > li[data-doc]', doc);
						if (!lis.length) throw new Error('empty');
						var frag = document.createDocumentFragment();
						lis.forEach(function (li) { frag.appendChild(drawerItem(li)); });
						listBox.innerHTML = '';
						listBox.appendChild(frag);
						var newPager = doc.querySelector('#vrs-main .vrs-pager') || doc.querySelector('.vrs-pager');
						if (pagerBox && newPager) pagerBox.innerHTML = newPager.innerHTML;
						listBox.scrollTop = 0;
						paintDrawerProgress();
					})
					.catch(function () {
						/* 비동기 전환이 안 되면 원래처럼 그 주소로 이동한다 */
						window.location.href = href;
					})
					.then(function () {
						paging = false;
						if (pagerBox) pagerBox.removeAttribute('aria-busy');
					});
			}

			drawer.addEventListener('click', function (e) {
				var a = (e.target && e.target.closest) ? e.target.closest('.vrs-pager a[href]') : null;
				if (!a || !drawer.contains(a)) return;
				if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
				if (!window.fetch || !window.DOMParser) return;
				e.preventDefault();
				loadDrawerPage(a.href);
			});
		}

		/* --- 시작 --- */
		function init() {
			collect();
			initFont();
			initDrawer();

			/* v0.3.2: 메모판에서 수정을 반영하고 새로고침된 경우 — 수정한 곳으로 돌아가는 것이 이어 읽기보다 우선한다 */
			var memoFocus = readMemoFocus();
			/* 처음 읽던 자리 불러오기 */
			var initial = cfg.resume ? Pos.loadOne(srl) : Promise.resolve(null);
			initial.then(function (pos) {
				saved = pos;
				if (memoFocus) return;
				if (!pos || (pos.p || 0) <= 0) return;
				/* v1.3.8: 끝(99% 이상)까지 읽은 자리면 이어 읽지 않고 첫 화면에서 시작한다 — 안내도 띄우지 않고,
				   saved 도 이어 읽기용으로 두지 않는다. memoFocus 는 위에서 이미 우선 처리했다. */
				if (isFinished(pos)) { saved = null; return; }
				showResume(pos);
				/* 책 넘김으로 열렸다면 조판 뒤에 자리를 잡는다 */
				if (mode === 'book') {
					book.gotoPara(parseInt(pos.p, 10) || 0);
					paintProgress();
				} else {
					window.setTimeout(function () { goTo(pos, true); }, 120);
				}
			});
			if (memoFocus) {
				window.setTimeout(function () { restoreMemoFocus(memoFocus); }, 280);
			}

			/* 한 화면에 보일 쪽 수: 방문자가 고른 값(vrs:spread:<mid>, v1.2.10 게시판별)이 있으면 그것, 없으면 게시판 설정 */
			var storedSpread = parseInt(lsGet(bkey('vrs:spread')), 10);
			spread = (storedSpread === 1 || storedSpread === 2) ? storedSpread : cfg.bookSpread;
			if (spreadBox) {
				spreadBox.addEventListener('click', function (e) {
					var b = e.target.closest ? e.target.closest('[data-spread]') : null;
					if (!b || b.disabled) return;
					setSpread(parseInt(b.getAttribute('data-spread'), 10));
				});
			}
			if (wheelBtn) {
				wheelBtn.addEventListener('click', function () { setWheel(!wheelOn); });
			}

			/* 글 상단 메뉴바: 팝업이 꺼져 있으면 시작부터 따라오는 팝업만 감추고(.is-mbar-off), 흐름 속 높이를 잰다 */
			mbarSpaceHeight();
			applyMbarVisibility();
			/* v1.2.10: 읽기 방식·펼침·글자 크기·휠 넘김은 게시판별 키(vrs:mode:<mid> 등) — 없으면 스킨 설정(read_default 등) */
			var defaultMode = lsGet(bkey('vrs:mode')) || cfg.readDefault;
			setMode(defaultMode, false);
			/* 글 상단 메뉴바 붙박이 기준(--vrs-hd-h·.is-stuck)을 바로 잡고, 글꼴·이미지 로딩이나
			   상단 바 크기 변화 때도 다시 잡는다 */
			updateStickyMbar();
			(function () {
				var hdEl = document.getElementById('vrs-hd');
				if (hdEl && window.ResizeObserver) {
					try { new ResizeObserver(function () { updateStickyMbar(); }).observe(hdEl); } catch (e) {}
				}
				[80, 300, 900].forEach(function (ms) { window.setTimeout(updateStickyMbar, ms); });
			})();

			window.addEventListener('scroll', function () { paintProgress(); scheduleSave(); }, { passive: true });
			window.addEventListener('resize', function () {
				syncSpread();
				if (mode === 'book' && book) book.layout(current);
				paintProgress();
			});
			/* v1.0.0: 자동 스크롤 퀵메뉴가 켜지고 꺼질 때(html.vrs-as-live 변화)도 내비 위치를 다시 잡는다(끄는 동안에는 건너뜀)
			   — v1.0.1 에서는 퀵메뉴도 본문 오른쪽 선에 붙어 같은 열을 쓰므로 겹침 회피(snavAvoidAs)도 함께 다시 계산된다 */
			if (window.MutationObserver) {
				new MutationObserver(function () { if (snavEl && !snavEl.hidden) positionSnav(); })
					.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
			}
			window.addEventListener('pagehide', function () { persist(true); });
			document.addEventListener('visibilitychange', function () {
				if (document.visibilityState === 'hidden') persist(true);
			});

			var ms = document.getElementById('vrs-mode-scroll');
			var mb = document.getElementById('vrs-mode-book');
			if (ms) ms.addEventListener('click', function () { setMode('scroll', true); });
			if (mb) mb.addEventListener('click', function () { setMode('book', true); });

			if (topBtn) topBtn.addEventListener('click', function () {
				/* 책 넘김 일반 화면(v0.2.29)에서는 책 창 아래로 스크롤할 수 있으므로,
				   스크롤해 내려가 있으면 먼저 맨 위로 올라간다(전체 화면처럼 스크롤이 없을 때만 첫 쪽으로) */
				if (window.pageYOffset > 0) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
				if (mode === 'book' && book) { book.layout(0); paintProgress(); current = 0; return; }
				window.scrollTo({ top: 0, behavior: 'smooth' });
			});

			/* 키보드로 쪽 넘기기: ←/→, 그리고 책 넘김에서 Space(다음 쪽)·Shift+Space(이전 쪽) */
			function isEditableTarget(t) {
				if (!t || t.nodeType !== 1) return false;
				var tag = (t.nodeName || '').toLowerCase();
				if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option') return true;
				if (t.isContentEditable) return true;
				if (t.closest) return !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
				return false;
			}
			/* 버튼·링크에 포커스가 있으면 Space 는 그 요소를 누르는 기본 동작으로 남긴다 */
			function isButtonTarget(t) {
				if (!t || t.nodeType !== 1) return false;
				var tag = (t.nodeName || '').toLowerCase();
				if (tag === 'button' || tag === 'a') return true;
				if (t.getAttribute && t.getAttribute('role') === 'button') return true;
				return !!(t.closest && t.closest('button, a, [role="button"]'));
			}
			function isShownEl(el) {
				if (!el || el.hidden) return false;
				if (el.getClientRects && el.getClientRects().length === 0) return false;
				var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
				return !cs || (cs.display !== 'none' && cs.visibility !== 'hidden');
			}
			/* 서랍·모달·글쓰기 화면에서는 쪽 넘김 단축키를 멈춘다 */
			function inOverlay() {
				if (document.body && document.body.classList.contains('vrs-drawer-open')) return true;
				var drawer = document.getElementById('vrs-drawer');
				if (drawer && !drawer.hidden && drawer.classList.contains('open')) return true;
				if (document.querySelector('.vrs-write')) return true;
				var dlgs = $$('dialog[open], [role="dialog"], [aria-modal="true"]');
				for (var i = 0; i < dlgs.length; i++) {
					if (isShownEl(dlgs[i])) return true;
				}
				return false;
			}
			document.addEventListener('keydown', function (e) {
				if (isEditableTarget(e.target)) return;
				if (mode !== 'book' || !book) return;	/* 스크롤 모드에서는 브라우저 기본 동작 그대로 */
				if (inOverlay()) return;
				if (e.key === 'ArrowLeft') { book.go(-1); e.preventDefault(); return; }
				if (e.key === 'ArrowRight') { book.go(1); e.preventDefault(); return; }
				if (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space') {
					if (e.ctrlKey || e.metaKey || e.altKey) return;
					if (isButtonTarget(e.target)) return;
					e.preventDefault();	/* 책 창이 함께 스크롤되지 않도록 */
					book.go(e.shiftKey ? -1 : 1);
				}
			});

			paintProgress();

			/* 읽기 도구(js/extras.js)가 쓰는 최소한의 공개 창구 (v0.3.0) */
			window.vrsViewer = {
				srl: srl,
				paras: function () { return paras; },
				current: function () { return (mode === 'book' && book) ? book.currentPara() : current; },
				mode: function () { return mode; },
				ratio: scrollRatio,
				goPara: function (idx, flash) { goTo({ p: idx }, flash); },
				goParaAt: function (idx, frac, flash) { goTo({ p: idx, q: frac }, flash); },
				relayout: function () { if (mode === 'book' && book) { book.layout(book.currentPara()); } paintProgress(); }
			};
			try { document.dispatchEvent(new Event('vrs:ready')); } catch (e) {}
		}

		init();
	}

	/* ------------------------------------------------------------------
	   댓글 접기/열기 — 머리글 줄(댓글 N)을 누르면 댓글 목록과 작성창이 열린다
	   · 처음 상태는 스킨 설정 comment_default(기본 닫힘). 서버가 열림이면 .vrs-fb-open 을 그려 둔다. html.vrs-fb-js 가 있을 때만 CSS 가 패널을 감춘다.
	   · #comment·#comment_123 으로 들어오거나 댓글을 등록하면 펼친다.
	   ------------------------------------------------------------------ */
	function initCommentToggle() {
		var box = document.getElementById('comment');
		var btn = document.getElementById('vrs-fbtoggle');
		var panel = document.getElementById('vrs-fbpanel');
		if (!box || !btn || !panel) return;
		var wrap = (box.closest ? box.closest('.vrs-comments') : box.parentNode) || box.parentNode;
		if (!wrap) return;

		function isOpen() { return wrap.classList.contains('vrs-fb-open'); }
		function setOpen(on) {
			on = !!on;
			wrap.classList.toggle('vrs-fb-open', on);
			btn.setAttribute('aria-expanded', on ? 'true' : 'false');
		}
		setOpen(isOpen());	/* 서버가 기본 열림으로 그렸으면 aria-expanded 도 맞춘다 */

		btn.addEventListener('click', function () { setOpen(!isOpen()); });

		/* 댓글 쪽수를 넘기거나(cpage..#comment) 댓글을 단 뒤처럼 #comment 로 돌아오면 펼쳐 둔다 */
		function openFromHash() {
			var h = window.location.hash || '';
			if (h === '#comment' || h.indexOf('#comment_') === 0) setOpen(true);
		}
		window.addEventListener('hashchange', openFromHash);
		openFromHash();

		var OPEN_KEY = 'vrs:fbopen';
		var opening = false;
		try {
			opening = window.sessionStorage.getItem(OPEN_KEY) === '1';
			window.sessionStorage.removeItem(OPEN_KEY);
		} catch (e) {}
		if (opening) setOpen(true);

		var form = box.querySelector('#write_comment');
		if (form) {
			form.addEventListener('submit', function () {
				try { window.sessionStorage.setItem(OPEN_KEY, '1'); } catch (e) {}
			});
		}
	}

	/* ------------------------------------------------------------------
	   관리자 전용 글 배포
	   ------------------------------------------------------------------ */
	function initRelease() {
		var buttons = $$('[data-vrs-release]');
		if (!buttons.length) return;
		buttons.forEach(function (btn) {
			btn.addEventListener('click', function () {
				if (btn.disabled) return;
				var srl = btn.getAttribute('data-vrs-release');
				if (!window.confirm('이 글을 지금 배포할까요?\n배포하면 모든 방문자에게 공개됩니다.')) return;
				btn.disabled = true;
				var api = cfg.api.replace(/resume\.php$/, 'release.php');
				request(api, { method: 'POST', json: { srl: srl } })
					.then(function (res) { return res.json(); })
					.then(function (json) {
						if (json && json.ok) {
							window.location.reload();
							return;
						}
						btn.disabled = false;
						window.alert((json && json.message) || '배포하지 못했습니다.');
					})
					.catch(function () {
						btn.disabled = false;
						window.alert('배포 요청을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
					});
			});
		});
	}

	/* ------------------------------------------------------------------
	   관리자 전용(비공개)으로 저장

	   라이믹스 2.1.43 코어(procBoardInsertDocument)는 글을 저장할 때 게시 상태를
	   PUBLIC 또는 SECRET 으로 덮어쓴다(PRIVATE 저장 불가). 그래서 글쓰기 화면에서
	   '관리자 전용'을 고른 저장은, 저장이 끝나 글 화면으로 넘어온 뒤
	   hold.php 로 상태만 PRIVATE 로 바뀐다. 공개 전환은 release.php([지금 배포])가 맡는다.
	   ------------------------------------------------------------------ */
	var PENDING_KEY = 'vrs:hold';
	var PENDING_TTL = 90;	/* 이 시간(초)이 지난 표시는 무시한다 */

	function pendingGet() {
		var raw = lsGet(PENDING_KEY);
		if (!raw) return null;
		try {
			var obj = JSON.parse(raw);
			if (!obj || !obj.mid) { lsRemove(PENDING_KEY); return null; }
			if (obj.at && nowSec() - obj.at > PENDING_TTL) { lsRemove(PENDING_KEY); return null; }
			return obj;
		} catch (e) {
			lsRemove(PENDING_KEY);
			return null;
		}
	}

	/* 글쓰기 화면: 저장 버튼을 누를 때 고른 값을 브라우저에 표시해 둔다 */
	function initHoldForm() {
		var form = $('.vrs-write form');
		if (!form) return;
		function picked() {
			var el = document.querySelector('input[name="vrs_hold"]:checked');
			return el ? el.value : '';
		}
		function mark() {
			if (picked() === 'private') lsSet(PENDING_KEY, JSON.stringify({ mid: cfg.mid, at: nowSec() }));
			else lsRemove(PENDING_KEY);
			return true;
		}
		var submit = form.querySelector('input[type="submit"]');
		if (submit) submit.addEventListener('click', mark);
		form.addEventListener('submit', mark);
	}

	/* 글 화면(또는 저장 뒤 돌아온 목록): 저장 때 고른 '관리자 전용'을 실제 상태로 반영한다 */
	function initHoldApply() {
		if (document.querySelector('.vrs-write form')) return;	/* 글쓰기 화면에서는 아직 아무것도 하지 않는다 */
		var pending = pendingGet();
		if (!pending || !cfg.mid || pending.mid !== cfg.mid || !cfg.manager) return;

		var viewer = document.getElementById('vrs-viewer');
		var article = document.getElementById('vrs-article');
		var srl = (viewer && article) ? viewer.getAttribute('data-srl') : '';
		var status = article ? (article.getAttribute('data-status') || '') : '';
		lsRemove(PENDING_KEY);
		if (srl && (status === 'PRIVATE' || status === 'TEMP')) return;

		var api = cfg.api.replace(/resume\.php$/, 'hold.php');
		/* 글 화면이면 그 글을, 목록으로 돌아왔으면 그 게시판에 방금 저장한 내 글을 대상으로 한다 */
		request(api, { method: 'POST', json: (srl ? { srl: srl } : { mid: cfg.mid }) })
			.then(function (res) { return res.json(); })
			.then(function (json) {
				if (json && json.ok) {
					/* 상태가 바뀐 화면을 다시 그린다(주소는 그대로) */
					window.location.replace(window.location.href.replace(/#.*$/, ''));
					return;
				}
				window.alert((json && json.message) || '관리자 전용으로 바꾸지 못했습니다. 글 수정 화면에서 다시 저장해 주세요.');
			})
			.catch(function () {
				window.alert('관리자 전용으로 바꾸지 못했습니다. 네트워크를 확인해 주세요.');
			});
	}

	/* ------------------------------------------------------------------
	   웹앱(PWA) 바로가기 — 홈 화면에 추가
	   ------------------------------------------------------------------
	   · 안드로이드 크롬·웨일·삼성 인터넷 등 beforeinstallprompt 를 주는 브라우저에서는
	     버튼 클릭으로 바로 설치 창을 띄운다.
	   · 이벤트가 없는 환경(iOS 사파리, 인앱 브라우저, 이미 설치됨 등)에서는
	     기기에 맞는 "브라우저 메뉴 → 홈 화면에 추가" 안내 창을 띄운다.
	   · 서비스 워커(sw.php → sw.js)는 설치 조건만 채우고 요청을 가로채지 않는다.
	   ------------------------------------------------------------------ */
	var PWA_GUIDES = {
		inapp: {
			lead: '지금은 앱 안의 브라우저로 보고 있습니다. 여기서는 홈 화면 추가가 막힐 수 있으니, 크롬·웨일·삼성 인터넷 같은 브라우저로 열어 주세요.',
			steps: [
				'오른쪽 위(또는 아래) 메뉴를 눌러 "다른 브라우저로 열기"를 고릅니다.',
				'브라우저가 열리면 다시 [바로가기] 버튼을 누르거나, 브라우저 메뉴(⋮)에서 "앱 설치" · "홈 화면에 추가"를 고릅니다.'
			],
			note: '카카오톡·네이버 앱 안에서는 앱처럼 설치할 수 없습니다.'
		},
		ios: {
			lead: '아이폰·아이패드에서는 공유 메뉴로 홈 화면에 추가합니다.',
			steps: [
				'화면 아래(아이패드는 오른쪽 위)의 공유 버튼(□↑)을 누릅니다.',
				'메뉴를 내려 "홈 화면에 추가"를 고릅니다.',
				'오른쪽 위 "추가"를 누르면 홈 화면에 바로가기가 생깁니다.'
			],
			note: '앱 안의 브라우저라면 메뉴에 "홈 화면에 추가"가 없을 수 있습니다.'
		},
		samsung: {
			lead: '삼성 인터넷에서는 메뉴에서 홈 화면에 추가합니다.',
			steps: [
				'오른쪽 아래 메뉴(≡)를 누릅니다.',
				'"현재 페이지 추가"를 누르고 "홈 화면"을 고릅니다.',
				'"추가"를 누르면 홈 화면에 바로가기가 생깁니다.'
			],
			note: ''
		},
		android: {
			lead: '크롬·웨일 등에서는 메뉴에서 앱 설치·홈 화면 추가를 고릅니다.',
			steps: [
				'주소창 오른쪽의 메뉴(⋮)를 누릅니다.',
				'"앱 설치" 또는 "홈 화면에 추가"를 고릅니다.',
				'"설치"(또는 "추가")를 누르면 홈 화면에 바로가기가 생깁니다.'
			],
			note: '메뉴에 "앱 설치"가 보이면 앱처럼 따로 열리는 바로가기가 만들어집니다.'
		},
		firefox: {
			lead: '파이어폭스에서는 웹앱 설치를 지원하지 않습니다.',
			steps: [
				'크롬이나 엣지에서 이 페이지를 엽니다.',
				'주소창 오른쪽의 설치 아이콘(모니터에 화살표)을 누르면 앱처럼 설치할 수 있습니다.'
			],
			note: ''
		},
		desktop: {
			lead: 'PC 브라우저에서는 주소창의 설치 아이콘이나 브라우저 메뉴로 앱처럼 설치합니다.',
			steps: [
				'주소창 오른쪽의 설치 아이콘(모니터에 화살표)을 누릅니다. 없으면 브라우저 메뉴(⋮) → "저장 및 공유" → "앱으로 설치"를 고릅니다.',
				'"설치"를 누르면 창·바탕화면·작업표시줄에서 따로 열 수 있습니다.'
			],
			note: '이미 설치한 뒤라면 이 버튼 대신 설치된 앱 창·작업표시줄 아이콘으로 여시면 됩니다.'
		}
	};

	function initPwa() {
		if (cfg.pwa === 'Y' && cfg.sw && 'serviceWorker' in navigator && window.isSecureContext !== false) {
			try {
				navigator.serviceWorker.register(cfg.sw, { scope: '/' }).catch(function () {});
			} catch (e) {}
		}

		/* iOS 홈 화면 아이콘: 레이아웃이 미리 넣어 둔 apple-touch-icon 이 있으면 이 스킨 아이콘으로 맞춘다 */
		if (cfg.pwa === 'Y') {
			try {
				var touch = $$('link[rel="apple-touch-icon"]');
				var own = null;
				for (var i = 0; i < touch.length; i++) {
					if ((touch[i].getAttribute('href') || '').indexOf('mh_viewer') !== -1) own = touch[i];
				}
				if (own) {
					var ownHref = own.getAttribute('href');
					for (var j = 0; j < touch.length; j++) {
						if (touch[j] !== own) touch[j].setAttribute('href', ownHref);
					}
					own.setAttribute('sizes', '180x180');
				}
			} catch (e) {}
		}

		var btn = document.getElementById('vrs-pwa-btn');
		if (!btn) return;

		var modal = document.getElementById('vrs-pwa-modal');
		var leadEl = modal ? modal.querySelector('#vrs-pwa-lead') : null;
		var stepsEl = modal ? modal.querySelector('#vrs-pwa-steps') : null;
		var noteEl = modal ? modal.querySelector('#vrs-pwa-note') : null;
		var deferred = null;
		var lastFocus = null;

		function inStandalone() {
			try {
				if (window.navigator.standalone === true) return true;
				if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: minimal-ui)').matches)) return true;
			} catch (e) {}
			return false;
		}

		function detectEnv() {
			var ua = navigator.userAgent || '';
			var isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
			var inApp = /KAKAOTALK|NAVER\(inapp|DaumApps|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|Snapchat|EverytimeApp|Twitter/i.test(ua);
			if (inApp) return 'inapp';
			if (isIOS) return 'ios';
			if (/SamsungBrowser/i.test(ua)) return 'samsung';
			if (/Android/i.test(ua)) return 'android';
			if (/Firefox\//i.test(ua)) return 'firefox';
			return 'desktop';
		}

		function setGuide(g) {
			if (leadEl) leadEl.textContent = g.lead || '';
			if (stepsEl) {
				while (stepsEl.firstChild) stepsEl.removeChild(stepsEl.firstChild);
				(g.steps || []).forEach(function (s) {
					var li = document.createElement('li');
					li.textContent = s;
					stepsEl.appendChild(li);
				});
				stepsEl.hidden = !(g.steps && g.steps.length);
			}
			if (noteEl) {
				noteEl.textContent = g.note || '';
				noteEl.hidden = !g.note;
			}
		}

		function openModal() {
			if (!modal) return;
			setGuide(PWA_GUIDES[detectEnv()] || PWA_GUIDES.desktop);
			lastFocus = document.activeElement;
			modal.hidden = false;
			if (document.body) document.body.classList.add('vrs-pwa-open');
			var focusEl = modal.querySelector('.vrs-pwa-box [data-vrs-pwa-close].vrs-btn') || modal.querySelector('[data-vrs-pwa-close]');
			if (focusEl && focusEl.focus) focusEl.focus();
		}

		function closeModal() {
			if (!modal || modal.hidden) return;
			modal.hidden = true;
			if (document.body) document.body.classList.remove('vrs-pwa-open');
			if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
		}

		/* 이미 웹앱(standalone)으로 열려 있으면 버튼을 숨긴다 */
		if (inStandalone()) { btn.hidden = true; return; }

		window.addEventListener('beforeinstallprompt', function (e) {
			e.preventDefault();
			deferred = e;
			btn.setAttribute('data-ready', '1');
			btn.title = '앱으로 설치 (홈 화면에 바로가기 추가)';
		});
		window.addEventListener('appinstalled', function () {
			deferred = null;
			btn.hidden = true;
			closeModal();
		});

		btn.addEventListener('click', function () {
			if (deferred) {
				var p = deferred;
				deferred = null;
				btn.removeAttribute('data-ready');
				try { p.prompt(); } catch (e) { openModal(); return; }
				if (p.userChoice && p.userChoice.then) {
					p.userChoice.then(function (choice) {
						if (choice && choice.outcome === 'accepted') btn.hidden = true;
					}).catch(function () {});
				}
				return;
			}
			openModal();
		});

		if (modal) {
			Array.prototype.forEach.call(modal.querySelectorAll('[data-vrs-pwa-close]'), function (el) {
				el.addEventListener('click', closeModal);
			});
			document.addEventListener('keydown', function (e) {
				if (!modal.hidden && (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27)) {
					e.preventDefault();
					closeModal();
				}
			});
		}
	}

	/* ------------------------------------------------------------------
	   상단 바 위치 보정
	   레이아웃에 화면 위에 고정된 메뉴 바(예: mh_justice 의 .gtco-nav)가 있으면
	   .vrs-hd 가 그 아래에 붙도록 sticky top 을 실측값(--vrs-top-h)으로 바꾸고,
	   맨 위(스크롤 0)에서 게시판을 감싼 상자(.content_area 등)의 윗쪽 — 둥근 모서리와
	   그림자까지 — 이 메뉴 바 뒤로 들어가지 않도록 상자를 그만큼 내린다.
	   v0.2.16 은 #vrs-app 에만 margin 을 줬는데, 레이아웃의 .content_area margin-top 과
	   margin 이 겹쳐 사라져 상자는 1px 만 내려갔고, 그래서 맨 위에서도 상자 윗쪽 10px 가
	   헤더 뒤로 잘려 보였다(v0.2.19).
	   v0.2.19 는 부모와 윗변이 같을 때만 한 단계 올라갔는데, 레이아웃의 Visual 영역을
	   '사용 안함' 으로 두면 .jcont 안 맨 위에 현재위치(브레드크럼 .Menu_Position)가 끼어
	   .jcont→#vrs-app 사이에서 멈춰 .content_area 를 놓쳤고, Visual 영역이 없어 레이아웃이
	   준 container margin-top(70px)이 헤더(91px)보다 작아 상단이 다시 헤더 뒤로 잘렸다(v0.2.20).
	   그래서 고정 선택자나 윗변 비교 대신, #vrs-app 의 조상들을 실제로 훑어 화면에
	   테두리·그림자·배경을 그리는 가장 바깥 상자를 찾고 그 실측 위치로 보정한다.
	   ------------------------------------------------------------------ */
	function initTopBarOffset() {
		var hd = document.getElementById('vrs-hd');
		if (!hd) return;
		var root = document.documentElement;
		var bars = $$('nav, header, [role="banner"]').filter(function (el) {
			return !app.contains(el) && !el.contains(app);
		});
		/* #vrs-app 을 감싼 조상 사슬: [app, 부모, ..., #page 바로 아래 단계] */
		var chain = [app];
		var node = app;
		while (node.parentElement && node.parentElement.id !== 'page' && node.parentElement !== document.body && node.parentElement !== root) {
			node = node.parentElement;
			chain.push(node);
		}
		/* 화면에 상자로 보이는 요소(배경·그림·그림자·테두리)인지 */
		function looksLikeBox(el) {
			var cs;
			try { cs = window.getComputedStyle(el); } catch (e) { return false; }
			if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
			var bg = cs.backgroundColor || '';
			if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return true;
			if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
			if (cs.boxShadow && cs.boxShadow !== 'none') return true;
			if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') return true;
			return false;
		}
		/* 게시판을 감싼 상자: 사슬에서 가장 바깥쪽에 있는 '보이는 상자'.
		   Visual 영역 유무로 래퍼 구조가 달라져도 실제 계산값으로 고른다. 없으면 가장 바깥 조상. */
		var box = chain[chain.length - 1];
		for (var ci = chain.length - 2; ci >= 0; ci--) {
			if (looksLikeBox(chain[ci])) { box = chain[ci]; break; }
		}
		var boxBaseMt = box.style.marginTop;
		var raf = 0;
		/* 헤더 밑단과 게시판 상자 윗선 사이에 두는 여백(px). 0 이면 딱 붙어 잘려 보인다. */
		var HEAD_GAP = 10;
		var reserveDoc = 0;	/* 페이지 맨 위에서 본문이 비켜 줄 레이아웃 상단 메뉴 높이(문서 좌표, v0.3.2) */

		/* 레이아웃 상단 메뉴 측정(v0.3.2 — 항목 13)
		   · fixedBottom: 지금 화면 위쪽에 붙어 있는 position:fixed 메뉴의 아래 끝 → 뷰어 sticky 바의 top(--vrs-top-h)
		   · reserve    : 페이지 맨 위에서 본문이 비켜 줄 메뉴 높이(문서 좌표).
		     스크롤하면 사라지는 position:absolute 메뉴(mh_justice 의 '스크롤 시 숨김')도
		     rect.bottom + scrollY(문서 좌표)로 재서 반영한다. fixed 메뉴는 높이(rect.height)로 재고,
		     스크롤 중 hidden(display:none)이 되어도 마지막 값을 유지해 본문이 튀지 않게 한다. */
		function measureTopBars() {
			var y = window.pageYOffset || window.scrollY || 0;
			var fixedBottom = 0, measured = 0;
			for (var i = 0; i < bars.length; i++) {
				var el = bars[i], cs;
				try { cs = window.getComputedStyle(el); } catch (e) { continue; }
				if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
				var r = el.getBoundingClientRect();
				if (r.height <= 0 || r.width <= 0) continue;
				if (cs.position === 'fixed') {
					if (r.top <= 1 && r.bottom > 0 && r.bottom <= window.innerHeight * 0.5) {
						fixedBottom = Math.max(fixedBottom, r.bottom);
						measured = Math.max(measured, r.height);
					}
				} else if (cs.position === 'absolute') {
					var docTop = r.top + y, docBottom = r.bottom + y;
					if (docTop <= 1 && docBottom > 0 && docBottom <= window.innerHeight * 0.75) {
						measured = Math.max(measured, docBottom);
					}
				}
			}
			if (measured > 0) reserveDoc = measured;
			else if (y <= 1) reserveDoc = 0;
			return { fixedBottom: Math.round(fixedBottom), reserve: Math.round(reserveDoc) };
		}

		function apply() {
			raf = 0;
			var y = window.pageYOffset || window.scrollY || 0;
			var top = measureTopBars();
			root.style.setProperty('--vrs-top-h', top.fixedBottom + 'px');
			/* 상자 윗쪽은 레이아웃 메뉴 하단 + HEAD_GAP 에 오게 한다. v0.2.20 은 헤더 하단에 딱 붙여 0px 여백이었고,
			   그래서 둥근 모서리가 보이더라도 헤더에 잘려 붙은 것처럼 보였다(v0.2.21).
			   Visual 영역이 있을 때의 content_area 윗 여백(10px)과 같은 값. */
			var target = top.reserve > 0 ? top.reserve + HEAD_GAP : 0;
			/* 상자: 레이아웃이 준 margin-top 을 기준으로, 상자 윗쪽이 target 아래로 오도록 채운다.
			   margin 이 부모와 겹쳐 사라지는 레이아웃을 위해 실제 위치를 보며 몇 번 더 보정한다. */
			box.style.marginTop = boxBaseMt;
			app.style.marginTop = '';
			var base = parseFloat(window.getComputedStyle(box).marginTop) || 0;
			for (var i = 0; i < 6; i++) {
				var need = target - (box.getBoundingClientRect().top + y);
				if (need < 0.5 || need >= 240) break;
				base += Math.ceil(need);
				box.style.marginTop = base + 'px';
			}
			/* 상자 보정으로 부족하면(다른 레이아웃 등) 바 컨테이너에 남은 만큼만 더한다.
			   상자가 곧 #vrs-app 이면 위 보정이 이미 처리했으므로 건드리지 않는다. */
			if (box !== app) {
				var gap = target - (app.getBoundingClientRect().top + y);
				if (gap >= 0.5 && gap < 240) app.style.marginTop = Math.ceil(gap) + 'px';
			}
		}

		function schedule() {
			if (raf) return;
			raf = (window.requestAnimationFrame || window.setTimeout)(apply, 16);
		}

		apply();
		window.addEventListener('resize', schedule);
		window.addEventListener('load', schedule);
		/* 스크롤로 헤더 클래스(scrolled 등)나 높이가 바뀌는 경우까지 확실히 다시 잡는다 */
		window.addEventListener('scroll', schedule, { passive: true });
		/* 웹폰트·이미지·늦은 레이아웃으로 높이가 바뀌는 경우: 옵저버를 못 쓰는 환경에서도 다시 잡도록 */
		[60, 250, 700, 1500, 3000].forEach(function (ms) { window.setTimeout(schedule, ms); });
		/* 웹폰트가 늦게 붙어 헤더 높이가 바뀌는 경우를 놓치지 않는다 */
		if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
			try { document.fonts.ready.then(schedule); } catch (e) {}
		}
		if (window.ResizeObserver) {
			try {
				var ro = new ResizeObserver(schedule);
				bars.forEach(function (el) { ro.observe(el); });
			} catch (e) {}
		}
		/* 스크롤 시 헤더에 클래스(scrolled 등)가 붙어 높이·배경이 바뀌는 경우 */
		if (window.MutationObserver) {
			try {
				var mo = new MutationObserver(schedule);
				bars.forEach(function (el) { mo.observe(el, { attributes: true, attributeFilter: ['class', 'style'] }); });
			} catch (e) {}
		}
	}

	/* ------------------------------------------------------------------
	   본문 색 — 배경·글자색 (v1.2.5: 게시판별 localStorage vrs:colors:<mid>)
	     vrs:colors:<mid> = { bg: '#rrggbb', ink: '#rrggbb' }  (없는 키 = 테마 색)
	     mid 가 비어 있으면 vrs:colors:srl<module_srl> 을 쓴다.
	     게시판별 키가 없을 때만 예전 공통 키 vrs:colors 를 fallback 으로 읽는다(저장은 게시판별 키에만).
	     기본값으로 되돌리면 {} 를 게시판별 키에 남겨 fallback 이 다시 살아나지 않게 한다.
	   html.vrs-cc 클래스와 documentElement 의 --vrs-cc-* 변수만 바꾸고
	   레이아웃(#vrs-app 바깥)은 건드리지 않는다. 기본값으로 되돌리면
	   클래스가 빠져 라이트/다크 테마 색을 그대로 따른다.
	   ------------------------------------------------------------------ */
	function initReaderColors() {
		var btn = document.getElementById('vrs-color');
		var panel = document.getElementById('vrs-color-panel');
		if (!panel) return;

		var root = document.documentElement;
		var boardKeyId = (function () {
			var m = String(cfg.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
			if (m) return m;
			var s = String(cfg.moduleSrl || '').replace(/[^0-9]/g, '');
			return s ? 'srl' + s : 'default';
		})();
		var KEY = 'vrs:colors:' + boardKeyId;
		var LEGACY_KEY = 'vrs:colors';
		var HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
		var state = { bg: '', ink: '' };
		var bgHex = document.getElementById('vrs-color-bg-hex');
		var inkHex = document.getElementById('vrs-color-ink-hex');
		var msg = document.getElementById('vrs-color-msg');
		var warn = document.getElementById('vrs-color-warn');
		var resetBtn = document.getElementById('vrs-color-reset');
		var closeBtn = document.getElementById('vrs-color-x');

		function norm(v) {
			if (typeof v !== 'string') return '';
			v = v.trim().toLowerCase();
			if (!HEX.test(v)) return '';
			if (v.length === 4) v = '#' + v.charAt(1) + v.charAt(1) + v.charAt(2) + v.charAt(2) + v.charAt(3) + v.charAt(3);
			return v;
		}

		/* 스킨 설정의 기본 색(v1.0.2) — 방문자가 색을 고르지 않았을 때 이 색으로 보인다 */
		var DEF = {
			bg: norm(root.getAttribute('data-vrs-def-bg') || ''),
			ink: norm(root.getAttribute('data-vrs-def-ink') || '')
		};

		function load() {
			var raw = lsGet(KEY);
			if (raw === null) raw = lsGet(LEGACY_KEY);	/* 게시판별 키가 없을 때만 예전 공통 값 1회 fallback */
			if (!raw) return;
			try {
				var o = JSON.parse(raw);
				if (o && typeof o === 'object') { state.bg = norm(o.bg); state.ink = norm(o.ink); }
			} catch (e) {}
		}

		function save() {
			/* 저장은 항상 게시판별 키에만. 기본값으로 되돌린 경우({})도 남겨 예전 공통 값 fallback 이 되살아나지 않게 한다 */
			var o = {};
			if (state.bg) o.bg = state.bg;
			if (state.ink) o.ink = state.ink;
			lsSet(KEY, JSON.stringify(o));
		}

		function cssVar(name) {
			try { return window.getComputedStyle(app).getPropertyValue(name).trim(); } catch (e) { return ''; }
		}

		function toRgb(color) {
			if (!color) return null;
			color = String(color).trim().toLowerCase();
			var m = HEX.exec(color);
			if (m) {
				var h = m[1];
				if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
				return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
			}
			m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(color);
			if (m) return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
			return null;
		}

		function toHex(color) {
			var p = toRgb(color);
			if (!p) return '';
			var h = function (n) { n = Math.max(0, Math.min(255, Math.round(n))); return (n < 16 ? '0' : '') + n.toString(16); };
			return '#' + h(p[0]) + h(p[1]) + h(p[2]);
		}

		function luminance(color) {
			var p = toRgb(color);
			if (!p) return 0;
			var a = p.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
			return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
		}

		function contrast(a, b) {
			var l1 = luminance(a), l2 = luminance(b);
			return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		}

		function themeColors() {
			var dark = Theme.current() === 'dark' ||
				root.classList.contains('vrs-dark') ||
				!!(document.body && document.body.classList.contains('color_scheme_dark'));
			return {
				dark: dark,
				paper: cssVar(dark ? '--d-paper' : '--l-paper') || (dark ? '#16151a' : '#fcfaf5'),
				ink: cssVar(dark ? '--d-ink' : '--l-ink') || (dark ? '#e8e3d9' : '#221f1a'),
				accent: toHex(cssVar(dark ? '--d-accent' : '--l-accent')) || (dark ? '#e0a06a' : '#b06a34')
			};
		}

		function clearMsg() {
			if (msg) { msg.hidden = true; msg.textContent = ''; }
			[bgHex, inkHex].forEach(function (inp) {
				if (!inp) return;
				inp.classList.remove('is-bad');
				inp.removeAttribute('aria-invalid');
			});
		}

		function setMsg(text) {
			if (!msg) return;
			msg.textContent = text;
			msg.hidden = false;
		}

		function syncUI(bg, ink) {
			$$('.vrs-sw[data-vrs-bg]', panel).forEach(function (el) {
				var v = el.getAttribute('data-vrs-bg');
				el.setAttribute('aria-pressed', (v === 'default' ? !state.bg : v === state.bg) ? 'true' : 'false');
			});
			$$('.vrs-sw[data-vrs-ink]', panel).forEach(function (el) {
				var v = el.getAttribute('data-vrs-ink');
				el.setAttribute('aria-pressed', (v === 'default' ? !state.ink : v === state.ink) ? 'true' : 'false');
			});
			if (bgHex) {
				if (document.activeElement !== bgHex) bgHex.value = state.bg || '';
				bgHex.placeholder = bg;
			}
			if (inkHex) {
				if (document.activeElement !== inkHex) inkHex.value = state.ink || '';
				inkHex.placeholder = ink;
			}
			var cr = contrast(bg, ink);
			if (warn) {
				if (cr < 3) {
					warn.textContent = '글자가 잘 안 보여요 — 배경과 글자 대비가 낮아요 (' + (Math.round(cr * 10) / 10) + ':1, 기준 3:1)';
					warn.hidden = false;
				} else {
					warn.hidden = true;
					warn.textContent = '';
				}
			}
		}

		function apply() {
			var th = themeColors();
			var bg = state.bg || DEF.bg || th.paper;
			var ink = state.ink || DEF.ink || th.ink;
			var on = !!(state.bg || state.ink || DEF.bg || DEF.ink);
			if (on) {
				root.classList.add('vrs-cc');
				root.style.setProperty('--vrs-cc-bg', bg);
				root.style.setProperty('--vrs-cc-ink', ink);
				root.style.setProperty('--vrs-cc-theme-accent', th.accent);
				app.style.colorScheme = luminance(bg) < 0.4 ? 'dark' : 'light';
			} else {
				root.classList.remove('vrs-cc');
				root.style.removeProperty('--vrs-cc-bg');
				root.style.removeProperty('--vrs-cc-ink');
				root.style.removeProperty('--vrs-cc-theme-accent');
				app.style.colorScheme = '';
			}
			syncUI(bg, ink);
		}

		function commitHex(input, key) {
			if (!input) return;
			var raw = input.value.trim();
			if (raw === '') {
				state[key] = '';
				clearMsg();
				apply();
				save();
				return;
			}
			var v = norm(raw);
			if (!v) {
				input.classList.add('is-bad');
				input.setAttribute('aria-invalid', 'true');
				setMsg(/^#?[0-9a-f]{3}$|^#?[0-9a-f]{6}$/i.test(raw) && raw.charAt(0) !== '#'
					? '앞에 #을 붙여 주세요. 예: #0071e3'
					: '색상 코드는 #rgb 또는 #rrggbb 형식으로 넣어 주세요. 예: #0071e3');
				return;		/* 잘못된 값은 무시하고 이전 색을 지킨다 */
			}
			clearMsg();
			state[key] = v;
			input.value = v;
			apply();
			save();
		}

		function bindHex(input, key) {
			if (!input) return;
			input.addEventListener('keydown', function (e) {
				if (e.key === 'Enter') { e.preventDefault(); commitHex(input, key); }
			});
			input.addEventListener('change', function () { commitHex(input, key); });
			input.addEventListener('input', function () {
				input.classList.remove('is-bad');
				input.removeAttribute('aria-invalid');
				if (msg) { msg.hidden = true; msg.textContent = ''; }
			});
		}

		function setOpen(on) {
			panel.hidden = !on;
			if (btn) btn.setAttribute('aria-expanded', on ? 'true' : 'false');
			if (on) { clearMsg(); apply(); }
		}

		load();
		bindHex(bgHex, 'bg');
		bindHex(inkHex, 'ink');

		/* v0.3.2: 글 화면에서는 상단 바 색 버튼을 읽기 도구 패널의 [색] 탭으로 옮겼다(js/extras.js). btn 은 목록 화면·도구 끔 상태에만 있다 */
		if (btn) btn.addEventListener('click', function () { setOpen(panel.hidden); });
		if (closeBtn) closeBtn.addEventListener('click', function () { setOpen(false); if (btn) btn.focus(); });
		if (resetBtn) resetBtn.addEventListener('click', function () {
			state.bg = '';
			state.ink = '';
			if (bgHex) bgHex.value = '';
			if (inkHex) inkHex.value = '';
			clearMsg();
			apply();
			save();
		});
		panel.addEventListener('click', function (e) {
			var b = (e.target && e.target.closest) ? e.target.closest('.vrs-sw') : null;
			if (!b || !panel.contains(b)) return;
			if (b.hasAttribute('data-vrs-bg')) {
				var v = b.getAttribute('data-vrs-bg');
				state.bg = (v === 'default') ? '' : norm(v);
			} else if (b.hasAttribute('data-vrs-ink')) {
				var w = b.getAttribute('data-vrs-ink');
				state.ink = (w === 'default') ? '' : norm(w);
			} else return;
			clearMsg();
			apply();
			save();
		});
		document.addEventListener('click', function (e) {
			if (panel.hidden) return;
			var t = e.target;
			if (panel.contains(t) || (btn && btn.contains(t))) return;
			if (t && t.closest && (t.closest('#vrs-xp') || t.closest('#vrs-x-tg') || t.closest('#vrs-lxp') || t.closest('#vrs-lt-tg'))) return;	/* 읽기 도구 패널 안 탭 전환과 [도구] 버튼으로 열 때는 닫지 않는다 */
			setOpen(false);
		});
		document.addEventListener('keydown', function (e) {
			if ((e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) && !panel.hidden) {
				setOpen(false);
				if (btn) btn.focus();
			}
		});
		/* 라이트/다크 토글·레이아웃 rx:scheme 변경: 한쪽만 지정한 색의 반대쪽(테마 색)을 다시 계산 */
		document.addEventListener('vrs:scheme', function () { apply(); });

		/* v0.3.2: 읽기 도구 패널의 [색] 탭(js/extras.js)도 같은 패널을 연다 */
		window.vrsColors = {
			open: function () { setOpen(true); },
			close: function () { setOpen(false); },
			toggle: function () { setOpen(panel.hidden); },
			isOpen: function () { return !panel.hidden; }
		};

		apply();
	}

	/* ------------------------------------------------------------------
	   글 메뉴 동작 (v0.3.2) — 상단 메뉴바·우측 보조 내비의 공통 버튼
	     · data-vrs-jump="top|bottom" : 맨 위·맨 아래로
	     · data-vrs-print             : 인쇄
	     · data-vrs-copy-url="주소"   : 글 주소 복사(클립보드, 실패 시 임시 입력칸)
	   ------------------------------------------------------------------ */
	function copyText(text) {
		if (navigator.clipboard && window.isSecureContext !== false) {
			return navigator.clipboard.writeText(text);
		}
		return new Promise(function (resolve, reject) {
			try {
				var ta = document.createElement('textarea');
				ta.value = text;
				ta.setAttribute('readonly', '');
				ta.style.position = 'fixed';
				ta.style.top = '-1000px';
				ta.style.opacity = '0';
				document.body.appendChild(ta);
				ta.select();
				ta.setSelectionRange(0, ta.value.length);
				var ok = document.execCommand('copy');
				document.body.removeChild(ta);
				if (ok) resolve(); else reject(new Error('copy failed'));
			} catch (e) { reject(e); }
		});
	}

	/* v1.3.23: 글 하단 공유의 [AI에게] — 글 전체를 작은 .txt 파일로 만들어 휴대폰 공유 시트로 AI 앱에 보낸다.
	   PC·미지원 환경에서는 같은 글을 클립보드에 복사한다. */
	function isTouchShareUI() {
		try {
			return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
		} catch (e) { return false; }
	}
	function articleShareText(url) {
		var boardEl = document.querySelector('.vrs-brand-tx');
		var board = boardEl ? String(boardEl.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim() : '';
		var titleEl = document.querySelector('.vrs-article-t');
		var title = titleEl ? String(titleEl.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim() : String(document.title || '').trim();
		var bodyEl = document.getElementById('vrs-body');
		var plain = '';
		if (bodyEl) {
			var clone = bodyEl.cloneNode(true);
			var junk = clone.querySelectorAll('script, style, noscript, template, [hidden], .vrs-memo-sel, .view_copy, .view_copy_share_wrap');
			for (var i = 0; i < junk.length; i++) { if (junk[i].parentNode) junk[i].parentNode.removeChild(junk[i]); }
			var brs = clone.querySelectorAll('br');
			for (var j = 0; j < brs.length; j++) {
				brs[j].parentNode.replaceChild(document.createTextNode('\n'), brs[j]);
			}
			var blocks = clone.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, tr');
			for (var k = 0; k < blocks.length; k++) {
				blocks[k].appendChild(document.createTextNode('\n'));
			}
			plain = String(clone.textContent || '').replace(/\r/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
		}
		var head = '';
		if (board) head += '[' + board + '] ';
		if (title) head += title;
		return (head ? head + '\n' : '') + url + (plain ? '\n\n' + plain : '') + '\n';
	}
	function shareArticleWithAi(btn) {
		var name = btn.getAttribute('data-ai-name') || 'AI';
		var url = btn.getAttribute('data-url') || (location.origin + location.pathname);
		var text = articleShareText(url);
		var art = document.getElementById('vrs-article');
		var srl = (art && art.getAttribute('data-doc-srl')) || '';
		var safe = name.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'AI';
		var fn = safe + (srl ? '-' + srl : '') + '.txt';
		var okMsg = '글 전체를 복사했어요 — ' + name + ' 채팅에 붙여넣으면 돼요';
		var failMsg = '복사하지 못했습니다. 본문을 길게 눌러 복사해 주세요.';
		var file = null;
		try { file = new File([text], fn, { type: 'text/plain' }); } catch (e) { file = null; }
		if (file && isTouchShareUI() && navigator.share && navigator.canShare) {
			var can = false;
			try { can = navigator.canShare({ files: [file] }); } catch (e2) { can = false; }
			if (can) {
				try {
					var p = navigator.share({ files: [file], title: name + '에게' });
					if (p && p.then) {
						p.then(function () {}, function (err) {
							if (err && err.name === 'AbortError') return;
							copyText(text).then(function () { lastPageToast(okMsg); }).catch(function () { lastPageToast(failMsg); });
						});
					}
					return;
				} catch (e3) {
					if (e3 && e3.name === 'AbortError') return;
				}
			}
		}
		copyText(text).then(function () { lastPageToast(okMsg); }).catch(function () { lastPageToast(failMsg); });
	}

	/* v0.3.3: 게시물관리(dispDocumentManageDocument)는 스케치북처럼 별도 팝업 창으로 연다.
	   클릭(사용자 제스처) 안에서 window.open 을 부르고, 팝업이 차단돼 null 이면 링크의 target=_blank(새 탭)로 넘긴다.
	   v0.3.3: 세로는 화면의 사용 가능한 높이(availHeight)에 맞춰 최대 1400px까지 키우고(이전 800px 상한 제거),
	   가로·세로 모두 screen.availLeft/availTop 기준으로 가운데 정렬해 창이 화면 밖으로 나가지 않게 한다. */
	function openManagePopup(href) {
		try {
			var sc = window.screen || {};
			var sw = (sc.availWidth || sc.width || 0);
			var sh = (sc.availHeight || sc.height || 0);
			var al = (typeof sc.availLeft === 'number' && isFinite(sc.availLeft)) ? sc.availLeft : 0;
			var at = (typeof sc.availTop === 'number' && isFinite(sc.availTop)) ? sc.availTop : 0;
			var w = Math.min(1100, Math.max(360, sw ? sw - 40 : 1100));
			var h = Math.min(1400, Math.max(520, sh ? sh - 40 : 1000));
			if (sh && h > sh) h = Math.max(320, sh);	/* 작은 화면에서도 세로가 화면을 넘지 않게 */
			var l = Math.round(al + Math.max(0, (sw - w) / 2));
			var t = Math.round(at + Math.max(0, (sh - h) / 2));
			if (sw && w > sw) l = Math.round(al);
			if (sh && t + h > at + sh) t = Math.max(at, at + sh - h);	/* 아래로도 위로도 벗어나지 않게 */
			if (t < at) t = at;
			var win = window.open(href, 'manageDocument', 'width=' + w + ',height=' + h + ',left=' + l + ',top=' + t + ',scrollbars=yes,resizable=yes');
			if (!win) return false;
			try { win.focus(); } catch (err) {}
			return true;
		} catch (e) { return false; }
	}
	function initDocMenus() {
		app.addEventListener('click', function (e) {
			var t = e.target;
			if (!t || !t.closest) return;
			var ai = t.closest('[data-vrs-share-ai]');
			if (ai && app.contains(ai)) {
				e.preventDefault();
				shareArticleWithAi(ai);
				return;
			}
			var mp = t.closest('[data-vrs-manage-pop]');
			if (mp && app.contains(mp)) {
				if (openManagePopup(mp.href)) { e.preventDefault(); }
				return;	/* 팝업 차단이면 target=_blank 로 새 탭에서 열린다 */
			}
			var jump = t.closest('[data-vrs-jump]');
			if (jump && app.contains(jump)) {
				e.preventDefault();
				var to = jump.getAttribute('data-vrs-jump') === 'bottom'
					? Math.max(0, (document.documentElement.scrollHeight || document.body.scrollHeight) - window.innerHeight)
					: 0;
				window.scrollTo({ top: to, behavior: 'smooth' });
				return;
			}
			var pr = t.closest('[data-vrs-print]');
			if (pr && app.contains(pr)) {
				e.preventDefault();
				try { window.print(); } catch (err) {}
				return;
			}
			/* 카카오톡 공유(v0.3.2): 스킨 설정 kakao_key 가 있으면 Kakao.Link.sendScrap 으로 공유 창을 연다.
			   SDK 가 막혔거나 키가 없으면 링크의 기본 동작(카카오스토리 공유)으로 넘긴다. */
			var ka = t.closest('[data-vrs-kakao]');
			if (ka && app.contains(ka)) {
				if (typeof window.vrsKakaoShare === 'function') {
					try {
						if (window.vrsKakaoShare()) { e.preventDefault(); return; }
					} catch (errK) {}
				}
				lastPageToast('카카오 SDK를 불러오지 못해 카카오스토리 공유로 대신 엽니다.');
				return;
			}
			var cp = t.closest('[data-vrs-copy-url]');
			if (cp && app.contains(cp)) {
				e.preventDefault();
				var url = cp.getAttribute('data-vrs-copy-url') || window.location.href;
				copyText(url).then(function () {
					lastPageToast('글 주소를 복사했습니다.');
				}).catch(function () {
					lastPageToast('주소를 복사하지 못했습니다. 주소 창에서 복사해 주세요.');
				});
			}
		});
	}

	/* ------------------------------------------------------------------
	   좋아요(글 추천) v0.3.2 — document.procDocumentVoteUp
	     · 게시판이 추천을 허용할 때만 버튼이 그려진다(_read.html cond="$vrs_vote_show").
	     · 로그인했거나 게시판이 비회원 추천을 허용하면 바로 추천하고 수를 갱신한다.
	     · 비회원 추천이 허용되지 않았거나 서버가 로그인을 요구하면 로그인으로 안내한다.
	   ------------------------------------------------------------------ */
	function initVote() {
		var btn = document.getElementById('vrs-like');
		if (!btn) return;
		var numEl = btn.querySelector('.vrs-like-n');
		var srl = btn.getAttribute('data-srl') || '';
		var logged = btn.getAttribute('data-logged') === 'true';
		var allowGuest = btn.getAttribute('data-nonmember') === 'true';
		var loginUrl = btn.getAttribute('data-login-url') || '';
		var busy = false;
		function setOn(on) {
			btn.classList.toggle('is-on', !!on);
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		}
		function askLogin() {
			if (loginUrl && window.confirm('로그인 후 좋아요를 누를 수 있습니다. 로그인하시겠습니까?')) {
				window.location.href = loginUrl;
			}
		}
		btn.addEventListener('click', function () {
			if (busy) return;
			if (btn.classList.contains('is-on')) {
				lastPageToast('이미 좋아요를 누른 글입니다.');
				return;
			}
			if (!logged && !allowGuest) { askLogin(); return; }
			busy = true;
			btn.disabled = true;
			function done() { busy = false; btn.disabled = false; }
			if (window.Rhymix && window.Rhymix.ajax) {
				window.Rhymix.ajax('document.procDocumentVoteUp', { target_srl: srl, mid: cfg.mid }, function (res) {
					done();
					var c = res ? parseInt(res.voted_count, 10) : NaN;
					if (numEl) {
						var cur = parseInt(numEl.textContent, 10) || 0;
						numEl.textContent = String(isNaN(c) ? cur + 1 : c);
					}
					setOn(true);
					lastPageToast('좋아요를 눌렀습니다.');
				}, function (err) {
					done();
					if (!logged) { askLogin(); return; }
					var msg = (err && (err.message || err.error)) ? String(err.message || err.error) : '';
					lastPageToast(msg && msg !== 'success' ? msg : '좋아요를 누르지 못했습니다.');
				});
			} else if (window.doCallModuleAction) {
				done();
				window.doCallModuleAction('document', 'procDocumentVoteUp', srl);
			} else {
				done();
				lastPageToast('좋아요를 누르지 못했습니다.');
			}
		});
	}

	/* ------------------------------------------------------------------
	   시작
	   ------------------------------------------------------------------ */
	function boot() {
		Theme.init();
		initReaderColors();
		initTopBarOffset();
		initPwa();
		initListStyle();
		initListSort();
		initAdminPanel();
		initCardSummary();
		initCardCateLink();
		initListProgress();
		initRecentRecord();
		initRecentPopup();
		Viewer();
		initCommentToggle();
		initRelease();
		initHoldForm();
		initHoldApply();
		initDocMenus();
		initVote();
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
	else boot();
})(window, document);
