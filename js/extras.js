/* MH Viewer — 읽기 도구 (v0.3.0)
   상단 바의 [도구] 버튼 하나에 모아 둔다.
     · 검색      : 본문 안에서 낱말 찾기 (CSS Custom Highlight 로 표시, 본문 DOM 은 건드리지 않는다)
     · 북마크    : 문단 단위 책갈피. 회원은 resume.php 로 기기 간 동기화, 비회원은 이 브라우저에만
     · 글꼴      : 글꼴 종류(명조/고딕)와 줄 간격 — 시스템 글꼴 목록만 써서 외부 글꼴을 받지 않는다
     · 읽기      : 음성으로 읽어주기(speechSynthesis) + 끝까지 읽으면 다음 글로 자동 이동
     · 오프라인  : 이 글을 기기에 저장해 인터넷 없이 다시 읽기 (sw.js 와 함께 동작)
   viewer.js 가 내놓는 window.vrsViewer 창구만 쓴다(문단 목록·이동·현재 위치·진행률).
   설정은 localStorage 'vrs:x'(패널 탭·읽어주기)와 'vrs:type:<mid>'(v1.2.10 게시판별 글꼴·줄 간격),
   북마크는 'vrs:bm:<회원>', 오프라인 목록은 'vrs:off'. */
(function (window, document) {
	'use strict';

	var app = document.getElementById('vrs-app');
	var viewerEl = document.getElementById('vrs-viewer');
	if (!app || !viewerEl) return;
	var ds = app.dataset || {};
	if (ds.xTools === 'N') return;

	var uid = ds.uid || '';
	var cfg = {
		api: ds.api || '',
		pwa: ds.pwa || '',
		mid: ds.mid || '',
		moduleSrl: ds.moduleSrl || '0',
		offline: ds.xOffline !== 'N',
		srl: viewerEl.getAttribute('data-srl') || '',
		uid: uid || 'guest',
		loggedIn: !!uid && uid !== '0' && uid !== 'guest',
		nextUrl: viewerEl.getAttribute('data-next-url') || '',
		nextTitle: viewerEl.getAttribute('data-next-title') || ''
	};
	var V = null;

	/* ------------------------------------------------------------------ 도우미 */
	function $(sel, root) { return (root || document).querySelector(sel); }
	function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
	function mk(tag, cls, text) {
		var e = document.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	}
	function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
	function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
	function jget(k, def) {
		var raw = lsGet(k);
		if (!raw) return def;
		try { var o = JSON.parse(raw); return (o === null || o === undefined) ? def : o; } catch (e) { return def; }
	}
	function nowSec() { return Math.floor(Date.now() / 1000); }
	function genId() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
	/* 게시판별 저장 꼬리표 (v1.2.10) — mid → srl<module_srl> → default (viewer.js 의 boardBid 와 같은 규칙) */
	function boardBid() {
		var m = String(cfg.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
		if (m) return m;
		var s = String(cfg.moduleSrl || '').replace(/[^0-9]/g, '');
		return (s && s !== '0') ? ('srl' + s) : 'default';
	}
	function csrf() {
		var m = $("meta[name='csrf-token']");
		return m ? (m.getAttribute('content') || '') : '';
	}
	function pageUrl() { return window.location.href.split('#')[0]; }
	function pathUrl() { return window.location.pathname + window.location.search; }
	function articleTitle() {
		var t = $('.vrs-article-t');
		return t ? (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100) : (document.title || '').slice(0, 100);
	}
	function api(method, query, json) {
		if (!cfg.api || !window.fetch) return Promise.reject(new Error('no api'));
		var headers = { Accept: 'application/json' };
		var token = csrf();
		if (token) headers['X-CSRF-Token'] = token;
		var opts = { method: method, credentials: 'same-origin', headers: headers };
		if (json) {
			headers['Content-Type'] = 'application/json';
			opts.body = JSON.stringify(json);
		}
		return window.fetch(cfg.api + (query || ''), opts).then(function (r) { return r.json(); });
	}

	var X = jget('vrs:x', {});
	if (!X || typeof X !== 'object') X = {};
	function saveX() { lsSet('vrs:x', JSON.stringify(X)); }

	/* v1.2.10: 글꼴·줄 간격은 게시판별 키 vrs:type:<mid> 에 { font, lh } 로 따로 기억한다.
	   이 게시판에서 고른 값이 없으면 스킨 기본(시스템 글꼴·스킨 줄 간격)을 따르고, 예전 공통 vrs:x 의
	   font·lh 는 읽지 않는다. 패널 마지막 탭(tab)과 읽어주기(voice·rate·next)는 기기 설정이라 vrs:x 공통으로 둔다. */
	var TYPE_KEY = 'vrs:type:' + boardBid();
	var TY = jget(TYPE_KEY, {});
	if (!TY || typeof TY !== 'object') TY = {};
	function saveType() { lsSet(TYPE_KEY, JSON.stringify(TY)); }

	/* ------------------------------------------------------------------ 시작 */
	function start() {
		V = window.vrsViewer;
		if (!V) return;
		buildPanel();
		applyType();
		bmInit();
		autoNextInit();
		hashJump();
		window.addEventListener('pagehide', function () {
			try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
		});
	}
	/* ------------------------------------------------------------------ 패널 틀 */
	var panel = null, toggleBtn = null;
	var panes = {}, tabs = {};

	function setOpen(open) {
		if (!panel) return;
		panel.hidden = !open;
		/* 패널이 열려 있는 동안 상단 바를 자동 스크롤 퀵메뉴(#vrs-as) 위로 올린다(css/extras.css, v0.3.1) */
		document.documentElement.classList.toggle('vrs-xp-open', !!open);
		toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
		if (open) {
			renderBm();
			renderOff();
		} else {
			clearFind();
			/* v0.3.2: [색] 탭으로 옮겨 둔 색 설정 패널도 함께 닫는다 */
			if (panes.color && window.vrsColors) window.vrsColors.close();
		}
	}

	function showPane(name) {
		Object.keys(panes).forEach(function (k) {
			panes[k].hidden = (k !== name);
			tabs[k].setAttribute('aria-selected', k === name ? 'true' : 'false');
		});
		if (name === 'bm') renderBm();
		if (name === 'off') renderOff();
		if (name === 'color' && window.vrsColors) window.vrsColors.open();	/* v0.3.2: 색 설정 패널을 펼친다 */
		if (name === 'find') {
			var q = $('#vrs-xs-q');
			if (q) window.setTimeout(function () { try { q.focus(); } catch (e) {} }, 30);
		}
	}

	function buildPanel() {
		var hd = document.getElementById('vrs-hd');
		if (!hd) return;
		var offlineOk = cfg.offline && cfg.pwa === 'Y' && ('caches' in window) && ('serviceWorker' in navigator);
		/* v0.3.2: 글 화면의 색 설정 패널(#vrs-color-panel)을 읽기 도구 안 [색] 탭으로 옮긴다.
		   옛 상단 바 색 버튼이 없으므로(목록 화면에만 남음) 여기서 들어 옮긴다. */
		var colorPanel = document.getElementById('vrs-color-panel');

		toggleBtn = mk('button', 'vrs-btn vrs-x-tg');
		toggleBtn.type = 'button';
		toggleBtn.id = 'vrs-x-tg';
		toggleBtn.setAttribute('aria-haspopup', 'dialog');
		toggleBtn.setAttribute('aria-expanded', 'false');
		toggleBtn.setAttribute('aria-controls', 'vrs-xp');
		toggleBtn.title = '읽기 도구 — 검색·북마크·글꼴·색·읽어주기';
		toggleBtn.setAttribute('aria-label', '읽기 도구');
		toggleBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2 4.5h6M11.5 4.5H14M2 11.5h2.5M8 11.5h6"/><circle cx="9.7" cy="4.5" r="1.7"/><circle cx="6.2" cy="11.5" r="1.7"/></svg><span class="vrs-btn-tx">도구</span>';
		var anchor = document.getElementById('vrs-color') || document.getElementById('vrs-memo-tg') || document.getElementById('vrs-fullbtn');
		var holder = anchor ? anchor.parentNode : ($('.vrs-hd-set', hd) || $('.vrs-hd-in', hd) || hd);
		if (anchor) holder.insertBefore(toggleBtn, anchor); else holder.appendChild(toggleBtn);

		panel = mk('div', 'vrs-xp');
		panel.id = 'vrs-xp';
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-label', '읽기 도구');
		panel.hidden = true;
		panel.innerHTML =
			'<div class="vrs-xp-hd"><strong class="vrs-xp-t">읽기 도구</strong>' +
			'<button type="button" class="vrs-btn vrs-btn-sm vrs-btn-i" id="vrs-xp-x" aria-label="닫기" title="닫기"><svg width="16" height="16" aria-hidden="true"><use href="#vrs-i-close"></use></svg></button></div>' +
			'<div class="vrs-xp-tabs" role="tablist">' +
			'<button type="button" role="tab" data-xp="find">검색</button>' +
			'<button type="button" role="tab" data-xp="bm">북마크</button>' +
			'<button type="button" role="tab" data-xp="type">글꼴</button>' +
			(colorPanel ? '<button type="button" role="tab" data-xp="color">색</button>' : '') +
			'<button type="button" role="tab" data-xp="read">읽기</button>' +
			(offlineOk ? '<button type="button" role="tab" data-xp="off">오프라인</button>' : '') +
			'</div>' +
			'<section class="vrs-xp-pane" data-xp-pane="find">' +
			'<div class="vrs-xp-row"><input type="search" id="vrs-xs-q" class="vrs-xp-in" placeholder="본문에서 찾기" autocomplete="off" aria-label="본문에서 찾기">' +
			'<button type="button" class="vrs-btn vrs-btn-sm" id="vrs-xs-prev" aria-label="이전 결과" title="이전 (Shift+Enter)">▲</button>' +
			'<button type="button" class="vrs-btn vrs-btn-sm" id="vrs-xs-next" aria-label="다음 결과" title="다음 (Enter)">▼</button></div>' +
			'<p class="vrs-xp-note" id="vrs-xs-cnt" aria-live="polite">낱말을 입력하면 본문 안에서 찾아 표시합니다.</p></section>' +
			'<section class="vrs-xp-pane" data-xp-pane="bm" hidden>' +
			'<div class="vrs-xp-row"><button type="button" class="vrs-btn vrs-btn-sm vrs-xp-primary" id="vrs-xb-add">지금 위치에 북마크</button></div>' +
			'<p class="vrs-xp-note" id="vrs-xb-note"></p><div class="vrs-xp-list" id="vrs-xb-list"></div></section>' +
			'<section class="vrs-xp-pane" data-xp-pane="type" hidden>' +
			'<div class="vrs-xp-lbl">글꼴</div><div class="vrs-xp-seg" id="vrs-xt-font"></div>' +
			'<div class="vrs-xp-lbl">줄 간격</div><div class="vrs-xp-seg" id="vrs-xt-lh"></div>' +
			'<p class="vrs-xp-note">기기에 설치된 글꼴을 씁니다. 없는 글꼴은 비슷한 글꼴로 대신 보입니다.</p></section>' +
			(colorPanel ? '<section class="vrs-xp-pane" data-xp-pane="color" hidden></section>' : '') +
			'<section class="vrs-xp-pane" data-xp-pane="read" hidden>' +
			'<div class="vrs-xp-lbl">음성으로 읽어주기</div>' +
			'<div class="vrs-xp-row" id="vrs-xr-ctl"><button type="button" class="vrs-btn vrs-btn-sm vrs-xp-primary" id="vrs-xr-play">▶ 지금 위치부터 읽기</button>' +
			'<button type="button" class="vrs-btn vrs-btn-sm" id="vrs-xr-stop">■ 정지</button></div>' +
			'<div class="vrs-xp-row"><label class="vrs-xp-sel">속도 <select id="vrs-xr-rate"></select></label>' +
			'<label class="vrs-xp-sel">목소리 <select id="vrs-xr-voice"></select></label></div>' +
			'<p class="vrs-xp-note" id="vrs-xr-note"></p>' +
			'<div class="vrs-xp-lbl">이동</div>' +
			'<label class="vrs-xp-chk"><input type="checkbox" id="vrs-xr-next"> 끝까지 읽으면 다음 글로 자동 이동 (5초 전에 알려 드려요)</label>' +
			'<p class="vrs-xp-note" id="vrs-xr-nextnote"></p></section>' +
			(offlineOk ? '<section class="vrs-xp-pane" data-xp-pane="off" hidden>' +
			'<div class="vrs-xp-row"><button type="button" class="vrs-btn vrs-btn-sm vrs-xp-primary" id="vrs-xo-save">이 글 오프라인 저장</button>' +
			'<button type="button" class="vrs-btn vrs-btn-sm" id="vrs-xo-all">모두 지우기</button></div>' +
			'<p class="vrs-xp-note" id="vrs-xo-note"></p><div class="vrs-xp-list" id="vrs-xo-list"></div>' +
			'<p class="vrs-xp-note">저장한 글은 이 기기에 남습니다. 공용 기기에서는 저장하지 말고, 썼다면 [모두 지우기]를 눌러 주세요.</p></section>' : '');
		hd.appendChild(panel);

		$$('[data-xp]', panel).forEach(function (b) {
			tabs[b.getAttribute('data-xp')] = b;
			b.addEventListener('click', function () { showPane(b.getAttribute('data-xp')); });
		});
		$$('[data-xp-pane]', panel).forEach(function (s) { panes[s.getAttribute('data-xp-pane')] = s; });
		if (colorPanel && panes.color) {
			panes.color.appendChild(colorPanel);
			colorPanel.hidden = true;
		}

		toggleBtn.addEventListener('click', function () {
			var open = panel.hidden;
			setOpen(open);
			if (open) showPane(X.tab && panes[X.tab] ? X.tab : 'find');
		});
		$('#vrs-xp-x', panel).addEventListener('click', function () { setOpen(false); toggleBtn.focus(); });
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && !panel.hidden) { setOpen(false); }
		});
		document.addEventListener('pointerdown', function (e) {
			if (panel.hidden) return;
			if (panel.contains(e.target) || toggleBtn.contains(e.target)) return;
			setOpen(false);
		});
		Object.keys(tabs).forEach(function (k) {
			tabs[k].addEventListener('click', function () { X.tab = k; saveX(); });
		});

		findInit();
		bmUiInit();
		typeInit();
		readInit();
		if (offlineOk) offInit();
	}

	/* ------------------------------------------------------------------ 검색 */
	var S = { q: '', hits: [], i: -1, ranges: [] };
	var hasHL = !!(window.CSS && window.CSS.highlights && window.Highlight);

	function textNodesOf(el) {
		var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
		var a = [], n;
		while ((n = w.nextNode())) a.push(n);
		return a;
	}
	function rangeFor(el, start, len) {
		var nodes = textNodesOf(el), pos = 0, sNode = null, sOff = 0, eNode = null, eOff = 0;
		for (var k = 0; k < nodes.length; k++) {
			var l = nodes[k].nodeValue.length;
			if (!sNode && start < pos + l) { sNode = nodes[k]; sOff = start - pos; }
			if (sNode && start + len <= pos + l) { eNode = nodes[k]; eOff = start + len - pos; break; }
			pos += l;
		}
		if (!sNode || !eNode) return null;
		var r = document.createRange();
		try { r.setStart(sNode, sOff); r.setEnd(eNode, eOff); } catch (e) { return null; }
		return r;
	}
	function clearFind() {
		if (hasHL) { window.CSS.highlights.delete('vrs-find'); window.CSS.highlights.delete('vrs-find-cur'); }
	}
	function paintFind() {
		if (!hasHL) return;
		clearFind();
		var all = S.ranges.filter(Boolean);
		if (all.length) {
			var hl = new window.Highlight();
			all.forEach(function (r) { hl.add(r); });
			window.CSS.highlights.set('vrs-find', hl);
		}
		var cur = S.ranges[S.i];
		if (cur) window.CSS.highlights.set('vrs-find-cur', new window.Highlight(cur));
	}
	function findCount() {
		var c = $('#vrs-xs-cnt');
		if (!c) return;
		if (!S.q) c.textContent = '낱말을 입력하면 본문 안에서 찾아 표시합니다.';
		else if (!S.hits.length) c.textContent = '찾은 곳이 없습니다.';
		else c.textContent = (S.i + 1) + ' / ' + S.hits.length + (S.hits.length >= 500 ? ' (앞의 500곳까지)' : '');
	}
	function runFind(q) {
		S.q = q; S.hits = []; S.i = -1; S.ranges = [];
		clearFind();
		if (!q) { findCount(); return; }
		var ql = q.toLowerCase();
		var ps = V.paras();
		for (var i = 0; i < ps.length && S.hits.length < 500; i++) {
			var t = ps[i].textContent || '';
			var tl = t.toLowerCase();
			if (tl.length !== t.length) tl = t;
			var from = 0, k;
			while ((k = tl.indexOf(ql, from)) >= 0 && S.hits.length < 500) {
				S.hits.push({ p: i, s: k, l: ql.length });
				from = k + ql.length;
			}
		}
		S.ranges = S.hits.map(function (h) { return rangeFor(ps[h.p], h.s, h.l); });
		if (S.hits.length) { S.i = 0; showHit(); }
		else findCount();
	}
	function showHit() {
		var h = S.hits[S.i];
		if (!h) return;
		findCount();
		paintFind();
		var r = S.ranges[S.i];
		if (V.mode() !== 'book' && r) {
			var rect = r.getBoundingClientRect();
			window.scrollTo({ top: rect.top + window.pageYOffset - window.innerHeight * 0.3, behavior: 'smooth' });
		} else {
			V.goPara(h.p, !hasHL);
		}
	}
	function stepHit(d) {
		if (!S.hits.length) return;
		S.i = (S.i + d + S.hits.length) % S.hits.length;
		showHit();
	}
	function findInit() {
		var q = $('#vrs-xs-q'), t = null;
		q.addEventListener('input', function () {
			window.clearTimeout(t);
			t = window.setTimeout(function () { runFind(q.value.trim()); }, 250);
		});
		q.addEventListener('keydown', function (e) {
			if (e.key === 'Enter') { e.preventDefault(); if (S.q !== q.value.trim()) runFind(q.value.trim()); else stepHit(e.shiftKey ? -1 : 1); }
		});
		$('#vrs-xs-prev').addEventListener('click', function () { stepHit(-1); });
		$('#vrs-xs-next').addEventListener('click', function () { stepHit(1); });
	}

	/* ------------------------------------------------------------------ 북마크 */
	var BM_KEY = 'vrs:bm:' + cfg.uid;
	var BM = (function () {
		var o = jget(BM_KEY, null);
		return (o && Array.isArray(o.items)) ? o : { u: 0, items: [] };
	})();
	var pushTimer = null;

	function bmStore(touch) {
		if (touch) BM.u = nowSec();
		lsSet(BM_KEY, JSON.stringify(BM));
		if (touch && cfg.loggedIn) {
			window.clearTimeout(pushTimer);
			pushTimer = window.setTimeout(bmPush, 700);
		}
	}
	function bmPush() {
		api('POST', '', { action: 'bm', items: BM.items, u: BM.u }).then(function (j) {
			if (j && j.ok && j.bm) { BM.u = j.bm.u; lsSet(BM_KEY, JSON.stringify(BM)); }
		}).catch(function () {});
	}
	function bmPull() {
		api('GET', '?act=bm').then(function (j) {
			if (!j || !j.ok || !j.bm) return;
			var sv = j.bm;
			if (BM.u === 0 && BM.items.length && (sv.items || []).length) {
				var ids = {};
				BM.items.forEach(function (b) { ids[b.id] = 1; });
				(sv.items || []).forEach(function (b) { if (!ids[b.id]) BM.items.push(b); });
				bmStore(true);
			} else if (sv.u > BM.u) {
				BM = { u: sv.u, items: sv.items || [] };
				bmStore(false);
			} else if (BM.u > sv.u) {
				bmPush();
			}
			markParas();
			renderBm();
		}).catch(function () {});
	}
	/* v0.3.2: 북마크는 '지금 읽는 문단(화면 위쪽 기준)'이 아니라 마우스 커서가 본문 위에서 가리키던 문단을 저장한다.
	   (터치·모바일처럼 포인터가 없으면 기존 V.current() 로 폴백) */
	var bmPtr = null, bmPtrOn = false;
	function bmTrackPointer() {
		if (bmPtrOn) return;
		bmPtrOn = true;
		/* v0.3.6: 커서가 본문 위에 있는 순간의 '문서 좌표'를 220ms 기다리지 않고 즉시 기억한다.
		   예전에는 dwell 뒤에만 기록하고 clientY만 저장해, 본문을 가리키자마자 북마크 버튼으로 커서를 옮기면
		   기록되지 않거나(scrollY를 더할 때) 스크롤한 만큼 위치가 어긋났다. 패널·버튼 위의 mousemove는 무시한다. */
		document.addEventListener('mousemove', function (e) {
			var t = e.target;
			if (!t || !t.closest || !t.closest('#vrs-body')) return;
			bmPtr = { y: e.clientY + (window.pageYOffset || window.scrollY || 0), at: Date.now() };
		}, { passive: true });
		document.addEventListener('click', function (e) {
			var t = e.target;
			if (t && t.closest && t.closest('#vrs-body')) bmPtr = { y: e.clientY + (window.pageYOffset || window.scrollY || 0), at: Date.now() };
		}, true);
	}
	function bmPtrDocY() {
		return bmPtr ? bmPtr.y : 0;
	}
	function bmPointerPara(ps) {
		if (!bmPtr || !ps || !ps.length) return -1;
		var y = bmPtrDocY(), off = window.pageYOffset || window.scrollY || 0;
		var best = -1, bestD = Infinity;
		for (var i = 0; i < ps.length; i++) {
			var r = ps[i].getBoundingClientRect();
			if (!r.width && !r.height) continue;
			var top = r.top + off, bot = top + r.height;
			if (y >= top && y <= bot) return i;
			var d = y < top ? (top - y) : (y - bot);
			if (d < bestD) { bestD = d; best = i; }
		}
		return best;
	}
	function bmInit() {
		markParas();
		bmTrackPointer();
		if (cfg.loggedIn) bmPull();
	}
	function markParas() {
		if (!V) return;
		var ps = V.paras();
		ps.forEach(function (p) { p.classList.remove('vrs-bm'); });
		BM.items.forEach(function (b) {
			if (String(b.srl) === String(cfg.srl) && ps[b.p]) ps[b.p].classList.add('vrs-bm');
		});
	}
	function bmAdd() {
		var ps = V.paras();
		var pp = bmPointerPara(ps);          /* 커서가 가리키던 문단 */
		var p = (pp >= 0) ? pp : Math.max(0, Math.min(ps.length - 1, V.current()));
		if (!ps[p]) return;
		/* 커서가 문단의 어느 높이에 있었는지(0~1) — 같은 문단 안에서도 그 줄로 돌아가게 미세 보정 */
		var q = 0;
		if (pp >= 0 && bmPtr) {
			var pr = ps[p].getBoundingClientRect();
			var ptop = pr.top + (window.pageYOffset || window.scrollY || 0);
			if (pr.height > 0) q = Math.max(0, Math.min(1, (bmPtrDocY() - ptop) / pr.height));
			q = Math.round(q * 1000) / 1000;
		}
		var snippet = (ps[p].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
		BM.items = BM.items.filter(function (b) { return !(String(b.srl) === String(cfg.srl) && b.p === p); });
		BM.items.unshift({ id: genId(), srl: Number(cfg.srl), p: p, q: q, t: articleTitle(), s: snippet, url: pathUrl(), at: nowSec() });
		if (BM.items.length > 200) BM.items.length = 200;
		bmStore(true);
		markParas();
		renderBm();
	}
	function bmDel(id) {
		BM.items = BM.items.filter(function (b) { return b.id !== id; });
		bmStore(true);
		markParas();
		renderBm();
	}
	function safeUrl(u) {
		return typeof u === 'string' && u.charAt(0) === '/' && u.slice(0, 2) !== '//';
	}
	function renderBm() {
		var list = $('#vrs-xb-list'), note = $('#vrs-xb-note');
		if (!list) return;
		list.textContent = '';
		note.textContent = cfg.loggedIn ? '로그인한 회원은 다른 기기와 자동으로 맞춰집니다.' : '비회원은 이 브라우저에만 저장됩니다. 로그인하면 다른 기기에서도 볼 수 있어요.';
		var items = BM.items.slice().sort(function (a, b) {
			var ah = String(a.srl) === String(cfg.srl) ? 1 : 0, bh = String(b.srl) === String(cfg.srl) ? 1 : 0;
			return (bh - ah) || ((b.at || 0) - (a.at || 0));
		});
		if (!items.length) { list.appendChild(mk('p', 'vrs-xp-empty', '북마크가 없습니다.')); return; }
		items.forEach(function (b) {
			if (!safeUrl(b.url)) return;
			var here = String(b.srl) === String(cfg.srl);
			var row = mk('div', 'vrs-xp-item' + (here ? ' is-here' : ''));
			var a = mk('a', 'vrs-xp-item-a');
			a.href = b.url + '#vrsp' + b.p;
			a.appendChild(mk('span', 'vrs-xp-item-t', b.t || '북마크'));
			a.appendChild(mk('span', 'vrs-xp-item-s', b.s || ''));
			a.addEventListener('click', function (e) {
				if (here) {
					e.preventDefault();
					if (V.goParaAt) V.goParaAt(b.p, b.q || 0, true); else V.goPara(b.p, true);
					setOpen(false);
				}
			});
			var del = mk('button', 'vrs-btn vrs-btn-sm vrs-xp-del', '삭제');
			del.type = 'button';
			del.addEventListener('click', function () { bmDel(b.id); });
			row.appendChild(a);
			row.appendChild(del);
			list.appendChild(row);
		});
	}
	function bmUiInit() {
		$('#vrs-xb-add').addEventListener('click', bmAdd);
	}
	function hashJump() {
		var m = /^#vrsp(\d+)$/.exec(window.location.hash || '');
		if (!m) return;
		var idx = parseInt(m[1], 10);
		/* 이어 읽기 복원이 끝난 뒤에 이동한다 */
		window.setTimeout(function () {
			V.goPara(idx, true);
			try { window.history.replaceState(null, '', pageUrl()); } catch (e) {}
		}, 900);
	}

	/* ------------------------------------------------------------------ 글꼴·줄 간격 */
	var FONTS = [
		{ k: '', n: '기본' },
		{ k: 'serif', n: '명조', css: '"Noto Serif KR","Nanum Myeongjo","Batang","AppleMyungjo","Source Han Serif K",serif' },
		{ k: 'sans', n: '고딕', css: '"Noto Sans KR","Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif' }
	];
	var LHS = [{ k: '', n: '기본' }, { k: '1.65', n: '좁게' }, { k: '2.3', n: '넓게' }];
	var origLH = app.style.getPropertyValue('--vrs-line-height');

	function applyType() {
		var f = null;
		FONTS.forEach(function (x) { if (x.k === (TY.font || '')) f = x; });
		if (f && f.css) { app.style.setProperty('--vrs-xfont', f.css); app.classList.add('vrs-xf'); }
		else { app.style.removeProperty('--vrs-xfont'); app.classList.remove('vrs-xf'); }
		if (TY.lh) app.style.setProperty('--vrs-line-height', TY.lh);
		else if (origLH) app.style.setProperty('--vrs-line-height', origLH);
		else app.style.removeProperty('--vrs-line-height');
		if (V) V.relayout();
	}
	function segBuild(boxId, list, cur, onPick) {
		var box = $(boxId);
		box.textContent = '';
		list.forEach(function (o) {
			var b = mk('button', 'vrs-xp-segb' + (o.k === cur ? ' is-on' : ''), o.n);
			b.type = 'button';
			b.addEventListener('click', function () { onPick(o.k); });
			box.appendChild(b);
		});
	}
	function typeInit() {
		function draw() {
			segBuild('#vrs-xt-font', FONTS, TY.font || '', function (k) { TY.font = k; saveType(); applyType(); draw(); });
			segBuild('#vrs-xt-lh', LHS, TY.lh || '', function (k) { TY.lh = k; saveType(); applyType(); draw(); });
		}
		draw();
	}

	/* ------------------------------------------------------------------ 읽어주기 */
	var T = { state: 'idle', run: 0, chunks: [], k: 0, curP: -1, voices: [] };
	var synth = window.speechSynthesis;

	function hardSplit(s) {
		var out = [];
		while (s.length > 200) {
			var cut = s.lastIndexOf(' ', 200);
			if (cut < 60) cut = 200;
			out.push(s.slice(0, cut));
			s = s.slice(cut);
		}
		if (s.trim()) out.push(s);
		return out;
	}
	function chunkify(from) {
		var out = [], ps = V.paras();
		for (var i = from; i < ps.length; i++) {
			var t = (ps[i].textContent || '').replace(/\s+/g, ' ').trim();
			if (!t) continue;
			var parts = t.match(/[^.!?。…]+[.!?。…]*["'”’)]*\s*/g) || [t];
			var buf = '';
			parts.forEach(function (s) {
				if (buf && (buf + s).length > 170) { hardSplit(buf).forEach(function (c) { out.push({ p: i, t: c }); }); buf = ''; }
				buf += s;
			});
			if (buf.trim()) hardSplit(buf).forEach(function (c) { out.push({ p: i, t: c }); });
		}
		return out;
	}
	function ttsMark(p) {
		if (p === T.curP) return;
		var ps = V.paras();
		if (ps[T.curP]) ps[T.curP].classList.remove('vrs-tts-on');
		T.curP = p;
		if (ps[p]) { ps[p].classList.add('vrs-tts-on'); V.goPara(p, false); }
	}
	function ttsUnmark() {
		var ps = V.paras();
		if (ps[T.curP]) ps[T.curP].classList.remove('vrs-tts-on');
		T.curP = -1;
	}
	function pickVoice() {
		var want = X.voice, found = null;
		T.voices.forEach(function (v) { if (v.voiceURI === want) found = v; });
		return found || T.voices[0] || null;
	}
	function ttsLabel() {
		var b = $('#vrs-xr-play');
		if (!b) return;
		b.textContent = T.state === 'play' ? '❚❚ 일시정지' : (T.state === 'pause' ? '▶ 이어서 읽기' : '▶ 지금 위치부터 읽기');
	}
	function ttsSpeak() {
		if (T.state !== 'play') return;
		if (T.k >= T.chunks.length) { ttsFinish(); return; }
		var c = T.chunks[T.k], run = T.run;
		ttsMark(c.p);
		var u = new window.SpeechSynthesisUtterance(c.t);
		var v = pickVoice();
		u.lang = v ? v.lang : 'ko-KR';
		if (v) u.voice = v;
		u.rate = X.rate || 1;
		u.onend = function () { if (run !== T.run) return; T.k++; ttsSpeak(); };
		u.onerror = function (e) {
			if (run !== T.run) return;
			if (e && (e.error === 'interrupted' || e.error === 'canceled')) return;
			T.k++; ttsSpeak();
		};
		synth.speak(u);
	}
	function ttsGo() {
		T.run++;
		synth.cancel();
		window.setTimeout(ttsSpeak, 60);
	}
	function ttsFinish() {
		T.state = 'idle';
		T.run++;
		ttsUnmark();
		ttsLabel();
		if (X.next) autoNextBegin(true);
	}
	function ttsToggle() {
		if (T.state === 'play') { T.state = 'pause'; T.run++; synth.cancel(); ttsLabel(); return; }
		if (T.state === 'pause') { T.state = 'play'; ttsLabel(); ttsGo(); return; }
		T.chunks = chunkify(Math.max(0, V.current()));
		T.k = 0;
		if (!T.chunks.length) return;
		T.state = 'play';
		ttsLabel();
		ttsGo();
	}
	function ttsStop() {
		T.state = 'idle';
		T.run++;
		synth.cancel();
		ttsUnmark();
		ttsLabel();
	}
	function readInit() {
		var note = $('#vrs-xr-note');
		var chk = $('#vrs-xr-next'), nnote = $('#vrs-xr-nextnote');
		chk.checked = !!X.next;
		nnote.textContent = cfg.nextUrl ? ('다음 글: ' + (cfg.nextTitle || '')) : '다음 글이 없는 글입니다.';
		chk.disabled = !cfg.nextUrl;
		chk.addEventListener('change', function () {
			X.next = chk.checked; saveX();
			if (X.next) autoNextArm(); else autoNextCancel(true);
		});

		var rateSel = $('#vrs-xr-rate'), voiceSel = $('#vrs-xr-voice');
		[0.8, 1, 1.2, 1.5, 2].forEach(function (r) {
			var o = mk('option', '', r + '배');
			o.value = String(r);
			if ((X.rate || 1) === r) o.selected = true;
			rateSel.appendChild(o);
		});
		if (!synth || !window.SpeechSynthesisUtterance) {
			note.textContent = '이 브라우저는 읽어주기를 지원하지 않습니다.';
			$('#vrs-xr-ctl').hidden = true;
			rateSel.disabled = voiceSel.disabled = true;
			return;
		}
		function loadVoices() {
			var all = synth.getVoices() || [];
			T.voices = all.filter(function (v) { return /^ko/i.test(v.lang); });
			voiceSel.textContent = '';
			if (!T.voices.length) {
				voiceSel.appendChild(mk('option', '', '기본'));
				note.textContent = '한국어 목소리를 찾지 못했습니다. 기기 설정에서 한국어 음성을 설치하면 더 자연스럽게 들립니다.';
				return;
			}
			note.textContent = '';
			T.voices.forEach(function (v) {
				var o = mk('option', '', v.name);
				o.value = v.voiceURI;
				if (X.voice === v.voiceURI) o.selected = true;
				voiceSel.appendChild(o);
			});
		}
		loadVoices();
		if (synth.addEventListener) synth.addEventListener('voiceschanged', loadVoices);
		rateSel.addEventListener('change', function () {
			X.rate = parseFloat(rateSel.value) || 1; saveX();
			if (T.state === 'play') ttsGo();
		});
		voiceSel.addEventListener('change', function () {
			X.voice = voiceSel.value; saveX();
			if (T.state === 'play') ttsGo();
		});
		$('#vrs-xr-play').addEventListener('click', ttsToggle);
		$('#vrs-xr-stop').addEventListener('click', ttsStop);
	}

	/* ------------------------------------------------------------------ 자동 다음 글 */
	var AN = { timer: null, tick: null, box: null, armed: false, seenLow: false, t0: Date.now(), left: 0, done: false };

	function nextOk() {
		try { return !!cfg.nextUrl && new URL(cfg.nextUrl, window.location.href).origin === window.location.origin; } catch (e) { return false; }
	}
	function autoNextInit() {
		if (X.next) autoNextArm();
	}
	function autoNextArm() {
		if (AN.armed || !nextOk()) return;
		AN.armed = true;
		AN.done = false;
		AN.t0 = Date.now();
		AN.seenLow = false;
		AN.timer = window.setInterval(function () {
			if (!X.next || AN.done) return;
			var r = V.ratio();
			if (r < 0.95) AN.seenLow = true;
			var ae = document.activeElement;
			if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
			var dwell = Date.now() - AN.t0;
			if (r >= 0.995 && dwell > 6000 && (AN.seenLow || dwell > 15000)) autoNextBegin(false);
		}, 600);
	}
	function autoNextCancel(disarm) {
		if (AN.tick) { window.clearInterval(AN.tick); AN.tick = null; }
		if (AN.box && AN.box.parentNode) AN.box.parentNode.removeChild(AN.box);
		AN.box = null;
		document.removeEventListener('keydown', autoNextAbort, true);
		document.removeEventListener('wheel', autoNextAbort, true);
		document.removeEventListener('touchmove', autoNextAbort, true);
		if (disarm) {
			if (AN.timer) { window.clearInterval(AN.timer); AN.timer = null; }
			AN.armed = false;
		}
	}
	function autoNextAbort(e) {
		if (AN.box && e && e.target && AN.box.contains(e.target)) return;
		AN.done = true;	/* 이 화면에서는 다시 묻지 않는다 */
		autoNextCancel(true);
	}
	function autoNextBegin(force) {
		if (AN.box || !nextOk() || (!force && AN.done)) return;
		AN.done = true;
		AN.left = 5;
		AN.box = mk('div', 'vrs-xn');
		AN.box.setAttribute('role', 'alert');
		var tx = mk('span', 'vrs-xn-tx');
		var go = mk('button', 'vrs-btn vrs-btn-sm vrs-xp-primary', '지금 이동');
		var no = mk('button', 'vrs-btn vrs-btn-sm', '취소');
		go.type = no.type = 'button';
		AN.box.appendChild(tx); AN.box.appendChild(go); AN.box.appendChild(no);
		document.body.appendChild(AN.box);
		function paint() { tx.textContent = AN.left + '초 뒤 다음 글로 이동합니다' + (cfg.nextTitle ? ' — ' + cfg.nextTitle : ''); }
		function leave() { autoNextCancel(true); window.location.href = cfg.nextUrl; }
		paint();
		go.addEventListener('click', leave);
		no.addEventListener('click', function () { autoNextCancel(true); });
		AN.tick = window.setInterval(function () {
			AN.left--;
			if (AN.left <= 0) { leave(); return; }
			paint();
		}, 1000);
		document.addEventListener('keydown', autoNextAbort, true);
		document.addEventListener('wheel', autoNextAbort, true);
		document.addEventListener('touchmove', autoNextAbort, true);
	}

	/* ------------------------------------------------------------------ 오프라인 저장 */
	var OFF_KEY = 'vrs:off';
	var OFF_CACHE = 'vrs-pages-v1';
	var OFF_MAX = 30;
	function offList() { var a = jget(OFF_KEY, []); return Array.isArray(a) ? a : []; }
	function offStore(a) { lsSet(OFF_KEY, JSON.stringify(a)); }
	function offNote(t) { var n = $('#vrs-xo-note'); if (n) n.textContent = t; }

	function offSave() {
		offNote('저장하는 중…');
		var url = pageUrl();
		window.caches.open(OFF_CACHE).then(function (cache) {
			return window.fetch(url, { credentials: 'same-origin', cache: 'reload' }).then(function (res) {
				var type = res.headers.get('Content-Type') || '';
				if (!res.ok || type.indexOf('text/html') < 0) throw new Error('bad');
				return cache.put(new Request(url), res);
			}).then(function () {
				var list = offList().filter(function (x) { return x.url !== pathUrl(); });
				list.unshift({ url: pathUrl(), title: articleTitle(), srl: Number(cfg.srl), at: nowSec() });
				while (list.length > OFF_MAX) {
					var old = list.pop();
					cache.delete(window.location.origin + old.url);
				}
				offStore(list);
				offNote('저장했습니다. 인터넷이 끊겨도 이 글을 열 수 있어요.');
				renderOff();
			});
		}).catch(function () { offNote('저장하지 못했습니다. 연결 상태를 확인해 주세요.'); });
	}
	function offDelete(item) {
		window.caches.open(OFF_CACHE).then(function (cache) { return cache.delete(window.location.origin + item.url); }).catch(function () {}).then(function () {
			offStore(offList().filter(function (x) { return x.url !== item.url; }));
			renderOff();
		});
	}
	function offClear() {
		window.caches.delete(OFF_CACHE).catch(function () {}).then(function () {
			offStore([]);
			offNote('저장한 글을 모두 지웠습니다.');
			renderOff();
		});
	}
	function renderOff() {
		var list = $('#vrs-xo-list');
		if (!list) return;
		list.textContent = '';
		var items = offList();
		var saved = items.some(function (x) { return x.url === pathUrl(); });
		$('#vrs-xo-save').textContent = saved ? '이 글 다시 저장(새 내용으로)' : '이 글 오프라인 저장';
		$('#vrs-xo-all').disabled = !items.length;
		if (!items.length) { list.appendChild(mk('p', 'vrs-xp-empty', '저장한 글이 없습니다.')); return; }
		items.forEach(function (it) {
			if (!safeUrl(it.url)) return;
			var row = mk('div', 'vrs-xp-item');
			var a = mk('a', 'vrs-xp-item-a');
			a.href = it.url;
			a.appendChild(mk('span', 'vrs-xp-item-t', it.title || it.url));
			a.appendChild(mk('span', 'vrs-xp-item-s', new Date((it.at || 0) * 1000).toLocaleString()));
			var del = mk('button', 'vrs-btn vrs-btn-sm vrs-xp-del', '삭제');
			del.type = 'button';
			del.addEventListener('click', function () { offDelete(it); });
			row.appendChild(a);
			row.appendChild(del);
			list.appendChild(row);
		});
	}
	function offInit() {
		$('#vrs-xo-save').addEventListener('click', offSave);
		$('#vrs-xo-all').addEventListener('click', function () {
			if (window.confirm('저장한 글을 모두 지울까요?')) offClear();
		});
		if (navigator.onLine === false) offNote('지금은 오프라인입니다. 저장은 인터넷에 연결된 상태에서만 할 수 있어요.');
	}

	/* 모든 변수·함수가 선언된 뒤에 시작한다 (viewer.js 가 먼저 준비돼 있어도 안전하도록 파일 맨 끝에 둔다) */
	if (window.vrsViewer) start();
	else document.addEventListener('vrs:ready', start, { once: true });
})(window, document);
