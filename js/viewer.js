/**
 * MH Viewer — 뷰어 전용 게시판 스킨 스크립트
 *
 *  · 이어 읽기: 문단 단위 위치를 회원별로 기억한다(브라우저 + 서버).
 *  · 읽기 방식: 스크롤 / 책 넘김(다단 조판) 두 가지. 책 넘김의 마우스 휠 넘김은
 *    게시판 스킨 설정(book_wheel)이 기본값이고, 뷰어의 '휠 넘김' 버튼으로 켜고 끄면
 *    그 선택이 우선한다(localStorage vrs:wheel). 끄면 브라우저 스크롤 그대로.
 *  · 테마: 라이믹스 코어의 다크모드(body.color_scheme_dark, 쿠키 rx_color_scheme)를
 *    따라가고, Oday_horizon 레이아웃의 :root[color-theme] 속성도 함께 맞춘다.
 *  · 아이콘: CSS 배경이미지 없이 인라인 SVG(currentColor)만 쓴다.
 */
(function (window, document) {
	'use strict';

	var app = document.getElementById('vrs-app');
	if (!app) return;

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
		listStyle: d.listStyle === 'line' ? 'line' : 'card',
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
				/* 페이지를 떠날 때도 확실히 보낸다 */
				var blob = new Blob([body], { type: 'application/json' });
				if (navigator.sendBeacon(cfg.api, blob)) return;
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
	   사용자 기기 안에만 남으며 서버로 보내지 않는다. 목록에 들어오면
	   이 게시판(mid·module_srl)의 최근 글로 이어가는 팝업을 띄운다(initRecentPopup).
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

		return { load: load, save: save, touch: touch };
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

		function bump() { Recent.touch(cfg.mid, cfg.moduleSrl, srl); }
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
		var OFF_KEY = 'vrs:recent_off';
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

		/* 최근 기록을 읽어 팝업 내용을 채운다. 띄울 것이 없으면 false */
		function maybeShow() {
			if (isOpen) return true;
			if (dismissed()) return false;
			var rec = Recent.load(cfg.mid, cfg.moduleSrl);
			if (!rec) return false;
			var when = whenLabel(rec.at);
			if (titleEl) titleEl.textContent = rec.title || '제목 없는 글';
			if (whenEl) whenEl.textContent = when ? ('마지막으로 본 때 · ' + when) : '마지막으로 읽던 글';
			goEl.setAttribute('href', safeHref(rec.url, rec));
			scheduleOpen();
			return true;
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
	}

	/* ------------------------------------------------------------------
	   목록의 읽은 위치 표시
	   ------------------------------------------------------------------ */
	function initListProgress() {
		if (!cfg.resume) return;
		var nodes = $$('[data-pg]');
		if (!nodes.length) return;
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
		});
	}

	/* ------------------------------------------------------------------
	   목록 모양 (카드형 / 줄 목록) — 목록 화면 위 토글로 바로 바꾸고 기억한다
	   ------------------------------------------------------------------ */
	function initListStyle() {
		var tog = document.getElementById('vrs-listtog');
		var list = document.getElementById('vrs-docs');
		if (!tog && !list) return;
		var stored = lsGet('vrs:list_style');
		var style = (stored === 'card' || stored === 'line') ? stored : cfg.listStyle;
		apply(style, false);

		function apply(next, remember) {
			style = next === 'line' ? 'line' : 'card';
			var root = document.documentElement;
			root.classList.toggle('vrs-ls-line', style === 'line');
			root.classList.toggle('vrs-ls-card', style === 'card');
			if (list) list.setAttribute('data-list-style', style);
			if (tog) {
				$$('[data-list-style]', tog).forEach(function (b) {
					var on = b.getAttribute('data-list-style') === style;
					b.setAttribute('aria-pressed', on ? 'true' : 'false');
				});
			}
			if (remember) lsSet('vrs:list_style', style);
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
		var mode = null;
		var book = null;
		var spread = 1;
		var spreadBox = document.getElementById('vrs-spread');
		var wheelBtn = document.getElementById('vrs-wheel');
		/* 방문자가 뷰어에서 고른 값(vrs:wheel)이 있으면 그것, 없으면 게시판 스킨 설정(book_wheel) */
		var storedWheel = lsGet('vrs:wheel');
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

		function paintProgress() {
			var r = scrollRatio();
			if (progressBar) progressBar.style.width = (r * 100).toFixed(2) + '%';
			if (topBtn) topBtn.hidden = window.pageYOffset < 500;
			current = measure();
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
			var y = el.getBoundingClientRect().top + window.pageYOffset - 90;
			window.scrollTo({ top: y, behavior: 'smooth' });
			jumped = true;
			if (flash) {
				el.classList.add('vrs-flash');
				window.setTimeout(function () { el.classList.remove('vrs-flash'); }, 2200);
			}
		}

		function showResume(pos) {
			if (!resumeBox || !cfg.resumeNotice) return;
			if (!pos || (pos.p || 0) <= 0) return;
			if (resumeTx) {
				resumeTx.innerHTML = '지난번 <b>' + percent(pos) + '%</b> 읽은 대목부터 이어 봅니다.';
			}
			resumeBox.hidden = false;
			var go = document.getElementById('vrs-resume-go');
			var first = document.getElementById('vrs-resume-first');
			var close = document.getElementById('vrs-resume-x');
			if (go) go.addEventListener('click', function () { goTo(saved, true); });
			if (first) first.addEventListener('click', function () {
				if (mode === 'book' && book) { book.first(); paintProgress(); }
				else window.scrollTo({ top: 0, behavior: 'smooth' });
				resumeBox.hidden = true;
				Pos.save(srl, { p: 0, t: total, r: 0 });
			});
			if (close) close.addEventListener('click', function () { resumeBox.hidden = true; });
		}

		/* --- 책 넘김 --- */
		function Book() {
			var wrap = document.createElement('div');
			wrap.className = 'vrs-book';
			var bar = document.createElement('div');
			bar.className = 'vrs-book-bar';
			bar.innerHTML = '<button type="button" class="vrs-btn vrs-btn-sm vrs-btn-i" data-nav="prev" aria-label="이전 쪽" title="이전 쪽">' +
				'<svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-left"></use></svg></button>' +
				'<span class="vrs-book-pg"></span>' +
				'<button type="button" class="vrs-btn vrs-btn-sm vrs-btn-i" data-nav="next" aria-label="다음 쪽" title="다음 쪽">' +
				'<svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-right"></use></svg></button>';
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

			function layout(keepPara) {
				var paraIdx = typeof keepPara === 'number' ? keepPara : current;
				var width = view.clientWidth || (win.clientWidth - (parseFloat(getComputedStyle(win).paddingLeft) * 2));
				per = (effectiveSpread() === 2) ? 2 : 1;
				gap = per === 2 ? 80 : 0;
				col = Math.floor((width - gap * (per - 1)) / per);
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
				h = Math.max(220, Math.round(window.innerHeight * (isNarrow() ? 0.62 : 0.72)));
				flow.style.columnWidth = col + 'px';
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
				if (next) next.disabled = page >= pages - 1;
			}

			function go(delta) {
				var next = page + delta;
				if (next < 0) return;
				if (next > pages - 1) {
					var link = delta > 0 ? viewer.getAttribute('data-next-url') : viewer.getAttribute('data-prev-url');
					if (link) window.location.href = link;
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
				if (e.target.closest && e.target.closest('.vrs-book-zone')) {
					go(e.target.classList.contains('next') ? 1 : -1);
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
			lsSet('vrs:wheel', wheelOn ? '1' : '0');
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
			lsSet('vrs:spread', String(spread));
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
					var y = el.getBoundingClientRect().top + window.pageYOffset - 90;
					window.scrollTo(0, Math.max(0, y));
				}
			}
			$$('[data-mode]').forEach(function (b) {
				var on = b.getAttribute('data-mode') === mode;
				b.setAttribute('aria-pressed', on ? 'true' : 'false');
				b.classList.toggle('on', on);
			});
			if (remember) lsSet('vrs:mode', mode);
			paintProgress();
		}

		/* --- 글자 크기 --- */
		function initFont() {
			var base = cfg.font || (isNarrow() ? 18 : 17);
			var stored = parseInt(lsGet('vrs:font'), 10);
			var size = (stored >= 13 && stored <= 30) ? stored : base;
			var label = document.getElementById('vrs-font-lv');
			function apply(n, remember) {
				size = Math.max(13, Math.min(30, n));
				app.style.setProperty('--vrs-font', size + 'px');
				if (label) label.textContent = size;
				if (remember) lsSet('vrs:font', String(size));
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
				if (!nodes.length) return;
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
				t.textContent = drawerTitle(li);
				link.appendChild(t);
				var pg = document.createElement('span');
				pg.className = 'vrs-pg vrs-pg-sm';
				pg.setAttribute('data-pg', srl);
				pg.hidden = true;
				pg.appendChild(document.createElement('i'));
				link.appendChild(pg);
				item.appendChild(link);
				return item;
			}

			function loadDrawerPage(href) {
				if (paging || !window.fetch || !window.DOMParser) return;
				paging = true;
				if (pagerBox) pagerBox.setAttribute('aria-busy', 'true');
				window.fetch(href, { credentials: 'same-origin' })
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

			/* 처음 읽던 자리 불러오기 */
			var initial = cfg.resume ? Pos.loadOne(srl) : Promise.resolve(null);
			initial.then(function (pos) {
				saved = pos;
				if (!pos || (pos.p || 0) <= 0) return;
				showResume(pos);
				/* 책 넘김으로 열렸다면 조판 뒤에 자리를 잡는다 */
				if (mode === 'book') {
					book.gotoPara(parseInt(pos.p, 10) || 0);
					paintProgress();
				} else {
					window.setTimeout(function () { goTo(pos, true); }, 120);
				}
			});

			/* 한 화면에 보일 쪽 수: 방문자가 고른 값이 있으면 그것, 없으면 게시판 설정 */
			var storedSpread = parseInt(lsGet('vrs:spread'), 10);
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

			var defaultMode = lsGet('vrs:mode') || cfg.readDefault;
			setMode(defaultMode, false);

			window.addEventListener('scroll', function () { paintProgress(); scheduleSave(); }, { passive: true });
			window.addEventListener('resize', function () {
				syncSpread();
				if (mode === 'book' && book) book.layout(current);
				paintProgress();
			});
			window.addEventListener('pagehide', function () { persist(true); });
			document.addEventListener('visibilitychange', function () {
				if (document.visibilityState === 'hidden') persist(true);
			});

			var ms = document.getElementById('vrs-mode-scroll');
			var mb = document.getElementById('vrs-mode-book');
			if (ms) ms.addEventListener('click', function () { setMode('scroll', true); });
			if (mb) mb.addEventListener('click', function () { setMode('book', true); });

			if (topBtn) topBtn.addEventListener('click', function () {
				if (mode === 'book' && book) { book.layout(0); return; }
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
		}

		init();
	}

	/* ------------------------------------------------------------------
	   댓글 접기/열기 — 머리글 줄(댓글 N)을 누르면 댓글 목록과 작성창이 열린다
	   · 처음에는 접힌 상태. html.vrs-fb-js 가 있을 때만 CSS 가 패널을 감춘다.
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
	   첫 화면에서 바 윗쪽이 메뉴 바에 가리지 않도록 컨테이너를 그만큼 내린다.
	   ------------------------------------------------------------------ */
	function initTopBarOffset() {
		var hd = document.getElementById('vrs-hd');
		if (!hd) return;
		var root = document.documentElement;
		var bars = $$('nav, header, [role="banner"]').filter(function (el) {
			return !app.contains(el) && !el.contains(app);
		});
		var raf = 0;

		function fixedHeaderBottom() {
			var bottom = 0;
			for (var i = 0; i < bars.length; i++) {
				var el = bars[i];
				var cs;
				try { cs = window.getComputedStyle(el); } catch (e) { continue; }
				if (!cs || cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
				var r = el.getBoundingClientRect();
				if (r.height <= 0 || r.width <= 0) continue;
				if (r.top > 1 || r.bottom <= 0) continue;
				if (r.bottom > window.innerHeight * 0.5) continue;
				bottom = Math.max(bottom, r.bottom);
			}
			return Math.round(bottom);
		}

		function apply() {
			raf = 0;
			var bottom = fixedHeaderBottom();
			root.style.setProperty('--vrs-top-h', bottom + 'px');
			/* 첫 위치가 헤더 아래로 내려와 있지 않으면 그만큼 내린다(과하게 밀지 않도록 240px 한도) */
			app.style.marginTop = '';
			var appTop = app.getBoundingClientRect().top + (window.pageYOffset || window.scrollY || 0);
			var gap = Math.ceil(bottom - appTop);
			if (gap > 0 && gap < 240) app.style.marginTop = gap + 'px';
		}

		function schedule() {
			if (raf) return;
			raf = (window.requestAnimationFrame || window.setTimeout)(apply, 16);
		}

		apply();
		window.addEventListener('resize', schedule);
		window.addEventListener('load', schedule);
		if (window.ResizeObserver) {
			try {
				var ro = new ResizeObserver(schedule);
				bars.forEach(function (el) { ro.observe(el); });
			} catch (e) {}
		}
	}

	/* ------------------------------------------------------------------
	   본문 색 — 배경·글자색 (localStorage vrs:colors)
	     vrs:colors = { bg: '#rrggbb', ink: '#rrggbb' }  (없는 키 = 테마 색)
	   html.vrs-cc 클래스와 documentElement 의 --vrs-cc-* 변수만 바꾸고
	   레이아웃(#vrs-app 바깥)은 건드리지 않는다. 기본값으로 되돌리면
	   클래스가 빠져 라이트/다크 테마 색을 그대로 따른다.
	   ------------------------------------------------------------------ */
	function initReaderColors() {
		var btn = document.getElementById('vrs-color');
		var panel = document.getElementById('vrs-color-panel');
		if (!btn || !panel) return;

		var root = document.documentElement;
		var KEY = 'vrs:colors';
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

		function load() {
			var raw = lsGet(KEY);
			if (!raw) return;
			try {
				var o = JSON.parse(raw);
				if (o && typeof o === 'object') { state.bg = norm(o.bg); state.ink = norm(o.ink); }
			} catch (e) {}
		}

		function save() {
			if (!state.bg && !state.ink) { lsRemove(KEY); return; }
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
			var bg = state.bg || th.paper;
			var ink = state.ink || th.ink;
			var on = !!(state.bg || state.ink);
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
			btn.setAttribute('aria-expanded', on ? 'true' : 'false');
			if (on) { clearMsg(); apply(); }
		}

		load();
		bindHex(bgHex, 'bg');
		bindHex(inkHex, 'ink');

		btn.addEventListener('click', function () { setOpen(panel.hidden); });
		if (closeBtn) closeBtn.addEventListener('click', function () { setOpen(false); btn.focus(); });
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
			if (panel.contains(t) || btn.contains(t)) return;
			setOpen(false);
		});
		document.addEventListener('keydown', function (e) {
			if ((e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) && !panel.hidden) {
				setOpen(false);
				btn.focus();
			}
		});
		/* 라이트/다크 토글·레이아웃 rx:scheme 변경: 한쪽만 지정한 색의 반대쪽(테마 색)을 다시 계산 */
		document.addEventListener('vrs:scheme', function () { apply(); });

		apply();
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
		initListProgress();
		initRecentRecord();
		initRecentPopup();
		Viewer();
		initCommentToggle();
		initRelease();
		initHoldForm();
		initHoldApply();
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
	else boot();
})(window, document);
