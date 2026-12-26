/**
 * MH Viewer — 자동 스크롤 퀵메뉴 (스킨 자체 기능, v0.2.25)
 *
 * 글 화면(스크롤 읽기 모드)에서만 동작한다. 책 넘김 모드(is-book)나 목록 화면에서는
 * 퀵메뉴를 숨기고 스크롤도 멈춘다. 뷰어로 보기(전체 페이지 모드, vrs_full=1)에서도 그대로 동작한다.
 *
 * 저장 키는 모두 vrs:as_* — 사이트의 자동스크롤 애드온(autoScrollState 등)과 겹치지 않는다.
 *   v1.2.10: 상태·속도·닫기 기한·접힘은 게시판별 키(...:<mid>, mid 없으면 srl<module_srl>, 없으면 default)에
 *   따로 기억한다. 퀵메뉴 위치(vrs:as_pos)만 화면 위 위젯 자리라 기기 공통이다.
 *   vrs:as_state:<mid>    'ON' | 'OFF'   시작 상태(새로고침 시 이어서 시작)
 *   vrs:as_speed:<mid>    '0.9'          다이얼로 고른 속도 (0.2 ~ 2.0)
 *   vrs:as_pos      {"rx":..,"top":..}  끌어서 옮긴 위치 — rx 는 본문 오른쪽 선 기준 가로 오프셋, top 은 화면 기준 top
 *                   (v1.0.1 이전 {"top","left"} 는 처음 적용할 때 rx 로 한 번 옮긴다)
 *   vrs:as_hidden_until:<mid>  닫기(X) 후 다시 보일 시각(ms)
 *   vrs:as_collapsed:<mid> 'Y' | 'N'      라벨 두 번 누르기로 접은 상태
 *
 * 설정값은 _header.html 이 window.vrsAutoscrollConfig 로 넣어 준다(skin.xml 의 자동 스크롤 항목).
 */
(function (window, document) {
	'use strict';

	var cfg = window.vrsAutoscrollConfig;
	if (!cfg) return;
	var app = document.getElementById('vrs-app');
	var viewer = document.getElementById('vrs-viewer');
	if (!app || !viewer) return;

	/* 게시판별 저장 꼬리표 (v1.2.10) — mid → srl<module_srl> → default (viewer.js 의 boardBid 와 같은 규칙) */
	function boardBid() {
		var ds = app.dataset || {};
		var m = String(ds.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
		if (m) return m;
		var s = String(ds.moduleSrl || '').replace(/[^0-9]/g, '');
		return (s && s !== '0') ? ('srl' + s) : 'default';
	}
	var BB = boardBid();

	/* PC/모바일 출력 여부 (스킨 설정) — 모바일은 폭 768px 이하 또는 모바일 UA */
	var isMobile = (function () {
		if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) return true;
		return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
	})();
	if (isMobile ? cfg.mobile !== 'Y' : cfg.pc === 'N') return;

	var K = {
		state: 'vrs:as_state:' + BB,
		speed: 'vrs:as_speed:' + BB,
		pos: 'vrs:as_pos',
		until: 'vrs:as_hidden_until:' + BB,
		collapsed: 'vrs:as_collapsed:' + BB
	};
	var MIN_SPEED = 0.2, MAX_SPEED = 2.0;
	var GAP_EXTRA = 12;            /* 상단 바 아래 최소 여백 */
	var SCROLL_UP_SPEED = 30;      /* 끝에 있을 때 맨 위로 돌아가는 속도(px/프레임) */
	var TOP_PAUSE_MS = 2000;       /* 맨 위에서 다시 내려오기까지 쉬는 시간 */
	var DOUBLE_TAP_MS = 350;
	var TAP_MOVE_TOLERANCE = 10;

	function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
	function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
	function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }
	function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }
	function scrollY() { return window.pageYOffset || document.documentElement.scrollTop || 0; }

	var raf = window.requestAnimationFrame ? function (fn) { return window.requestAnimationFrame(fn); } : function (fn) { return window.setTimeout(fn, 16); };
	var caf = window.cancelAnimationFrame ? function (id) { window.cancelAnimationFrame(id); } : function (id) { window.clearTimeout(id); };

	function isBook() { return app.classList.contains('is-book'); }

	/* ------------------------------------------------------------------
	   퀵메뉴 만들기
	   ------------------------------------------------------------------ */
	var showDial = cfg.dial !== 'N';
	var hideHours = isNaN(parseFloat(cfg.hideHours)) ? 24 : Math.max(0, parseFloat(cfg.hideHours));

	var speed = (function () {
		var s = parseFloat(lsGet(K.speed));
		if (isNaN(s)) s = parseFloat(cfg.speed);
		if (isNaN(s)) s = 0.9;
		return clamp(s, MIN_SPEED, MAX_SPEED);
	})();

	var dialHtml = showDial ?
		'<div class="vrs-as-speed" id="vrs-as-speed" title="돌려서 속도 조절 (0.2 ~ 2.0)">' +
			'<svg class="vrs-as-svg" viewBox="0 0 36 36" aria-hidden="true">' +
				'<circle class="vrs-as-track" cx="18" cy="18" r="14"></circle>' +
				'<circle class="vrs-as-fill" id="vrs-as-fill" cx="18" cy="18" r="14"></circle>' +
				'<circle class="vrs-as-dial-dot" id="vrs-as-dial-dot" cx="18" cy="4" r="3.5"></circle>' +
			'</svg>' +
			'<div class="vrs-as-val" id="vrs-as-val">' + speed.toFixed(1) + 'x</div>' +
		'</div>' : '';

	var box = document.createElement('div');
	box.className = 'vrs-as';
	box.id = 'vrs-as';
	box.setAttribute('role', 'region');
	box.setAttribute('aria-label', '자동 스크롤');
	box.innerHTML =
		'<button type="button" class="vrs-as-x" id="vrs-as-x" title="닫기 (설정한 동안 숨김)" aria-label="자동 스크롤 메뉴 닫기">×</button>' +
		'<button type="button" class="vrs-as-top" id="vrs-as-top" title="자동 스크롤을 멈추고 맨 위로">▲ Top</button>' +
		'<div class="vrs-as-label" id="vrs-as-handle" role="button" tabindex="0" title="끌어서 옮기기 · 두 번 누르면 접기/펼치기" aria-label="자동 스크롤 메뉴 옮기기, 두 번 누르면 접기">자동<br>스크롤</div>' +
		dialHtml +
		'<button type="button" class="vrs-as-tg" id="vrs-as-tg" aria-pressed="false" title="자동 스크롤 시작">▶ Start</button>';
	document.body.appendChild(box);

	var tg = document.getElementById('vrs-as-tg');
	var topBtn = document.getElementById('vrs-as-top');
	var closeBtn = document.getElementById('vrs-as-x');
	var handle = document.getElementById('vrs-as-handle');
	var svg = showDial ? document.querySelector('#vrs-as-speed .vrs-as-svg') : null;
	var fillEl = document.getElementById('vrs-as-fill');
	var dotEl = document.getElementById('vrs-as-dial-dot');
	var valEl = document.getElementById('vrs-as-val');

	/* ------------------------------------------------------------------
	   위치 (v1.0.1) — 뷰포트 오른쪽 끝이 아니라 본문 오른쪽 선에 바짝 붙는 자리.
	   기준은 우측 보조 내비(js/viewer.js snavEdge)와 같다 — 일반 보기는 레이아웃 본문 상자
	   (.content_area), 전체 보기(?vrs_full=1)는 글 본문 단(#vrs-viewer). 창 폭을 바꾸거나
	   전체 보기·책 넘김으로 전환할 때마다 다시 계산해 본문 오른쪽 선을 따라간다.
	   화면이 좁거나 창 밖으로 나가면 화면 안으로 당겨온다. 끌어서 옮기면 vrs:as_pos
	   {"rx":..,"top":..} 에 저장 — rx 는 본문 오른쪽 선 기준 가로 오프셋, top 은 화면 기준 top.
	   ------------------------------------------------------------------ */
	var posSaved = null;
	(function () {
		var raw = lsGet(K.pos);
		if (!raw) return;
		try {
			var o = JSON.parse(raw);
			/* v1.0.1: {"rx","top"} — rx 는 본문 오른쪽 선 기준 가로 오프셋, top 은 화면(뷰포트) 기준 top */
			if (o && typeof o.rx === 'number' && typeof o.top === 'number' && isFinite(o.rx) && isFinite(o.top)) {
				posSaved = { rx: o.rx, top: o.top };
			} else if (o && typeof o.top === 'number' && typeof o.left === 'number' && isFinite(o.top) && isFinite(o.left)) {
				/* 예전 화면 좌표 {"left","top"} — 처음 적용할 때 rx 만 본문 선 기준으로 옮긴다 */
				posSaved = { legacyLeft: o.left, top: o.top };
			}
		} catch (e) {}
	})();

	/* 본문 오른쪽 선 — js/viewer.js snavEdge 와 같은 기준 */
	function edgeX() {
		var box = document.querySelector('.content_area') || viewer || app;
		var r = box ? box.getBoundingClientRect() : null;
		return r ? Math.round(r.right) : (document.documentElement.clientWidth || window.innerWidth || 0);
	}
	function metrics() {
		return {
			w: box.offsetWidth || 52,
			h: box.offsetHeight || 0,
			cw: document.documentElement.clientWidth || window.innerWidth || 0,
			ch: window.innerHeight || document.documentElement.clientHeight || 0
		};
	}
	function convertLegacyPos() {
		if (!posSaved || typeof posSaved.legacyLeft !== 'number') return;
		posSaved = { rx: Math.round(posSaved.legacyLeft - edgeX()), top: Math.round(posSaved.top) };
		lsSet(K.pos, JSON.stringify(posSaved));
	}
	function applySavedPos() {
		var m = metrics();
		var maxL = Math.max(0, m.cw - m.w);
		var maxT = Math.max(0, m.ch - m.h);
		var left = Math.round(clamp(edgeX() + posSaved.rx, 0, maxL));
		if (left < 4) left = 4;
		box.style.right = 'auto';
		box.style.left = left + 'px';
		box.style.top = Math.round(clamp(posSaved.top, 0, maxT)) + 'px';
	}
	function defaultPos() {
		var m = metrics();
		var margin = isMobile ? 10 : 16;
		var maxL = Math.max(0, m.cw - m.w - margin);
		var left = Math.min(edgeX(), maxL);
		if (left < 4) left = 4;
		box.style.right = 'auto';
		box.style.left = Math.round(left) + 'px';
		var hd = document.getElementById('vrs-hd');
		var top = 90;
		if (hd) {
			var r = hd.getBoundingClientRect();
			if (r.height > 0) top = r.bottom + 12;
		}
		box.style.top = Math.max(12, Math.round(top)) + 'px';
	}
	function reposition() {
		if (box.hidden) return;
		if (posSaved) { convertLegacyPos(); applySavedPos(); }
		else defaultPos();
	}

	/* ------------------------------------------------------------------
	   접힘 — 라벨 두 번 누르기(더블클릭/더블탭)로 토글, 스크롤 중에는 자동으로 접힌다
	   ------------------------------------------------------------------ */
	var savedCollapsed = lsGet(K.collapsed) === 'Y';
	function applyCollapsed(c) {
		box.classList.toggle('is-collapsed', !!c);
		/* 접힘/펼침으로 높이가 바뀌면 화면 밖으로 나가지 않게 다시 잡는다 */
		if (!box.hidden && box.offsetHeight) reposition();
	}
	function toggleCollapsed() {
		savedCollapsed = !box.classList.contains('is-collapsed');
		applyCollapsed(savedCollapsed);
		lsSet(K.collapsed, savedCollapsed ? 'Y' : 'N');
	}

	/* 라벨 끌기 (마우스·터치) */
	var drag = null, tapStart = null, lastTapTime = 0;
	function point(e) {
		if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
		if (e.changedTouches && e.changedTouches.length) return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
		return { x: e.clientX, y: e.clientY };
	}
	function dragStart(e) {
		if (e.type === 'mousedown' && e.button !== 0) return;
		var r = box.getBoundingClientRect();
		var p = point(e);
		drag = { x: p.x, y: p.y, top: r.top, left: r.left, w: r.width, h: r.height, moved: false };
		if (e.type === 'mousedown' && e.preventDefault) e.preventDefault();
		if (e.type === 'touchstart') tapStart = { x: p.x, y: p.y };
	}
	function dragMove(e) {
		if (!drag) return;
		var p = point(e);
		var dx = p.x - drag.x, dy = p.y - drag.y;
		if (!drag.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
			drag.moved = true;
			box.classList.add('is-dragging');
		}
		if (!drag.moved) return;
		var maxT = Math.max(0, window.innerHeight - drag.h);
		var maxL = Math.max(0, window.innerWidth - drag.w);
		box.style.right = 'auto';
		box.style.top = Math.round(clamp(drag.top + dy, 0, maxT)) + 'px';
		box.style.left = Math.round(clamp(drag.left + dx, 0, maxL)) + 'px';
		if (e.type === 'touchmove' && e.cancelable) e.preventDefault();
	}
	function dragEnd() {
		if (!drag) return;
		var moved = drag.moved;
		drag = null;
		box.classList.remove('is-dragging');
		if (moved) {
			var r = box.getBoundingClientRect();
			/* 놓은 자리를 본문 오른쪽 선 기준 가로 오프셋(rx) + 화면(뷰포트) 기준 top 으로 기억한다 */
			posSaved = { rx: Math.round(r.left - edgeX()), top: Math.round(r.top) };
			lsSet(K.pos, JSON.stringify(posSaved));
			applySavedPos();
		}
	}

	handle.addEventListener('mousedown', dragStart);
	document.addEventListener('mousemove', dragMove);
	document.addEventListener('mouseup', dragEnd);
	handle.addEventListener('touchstart', dragStart, { passive: true });
	document.addEventListener('touchmove', dragMove, { passive: false });
	document.addEventListener('touchend', dragEnd);
	document.addEventListener('touchcancel', dragEnd);

	handle.addEventListener('dblclick', function (e) { e.preventDefault(); toggleCollapsed(); });
	handle.addEventListener('touchend', function (e) {
		if (!tapStart) return;
		var t = e.changedTouches && e.changedTouches[0];
		var start = tapStart;
		tapStart = null;
		if (!t) return;
		var moved = Math.sqrt(Math.pow(t.clientX - start.x, 2) + Math.pow(t.clientY - start.y, 2));
		if (moved > TAP_MOVE_TOLERANCE) return;
		var now = Date.now();
		if (now - lastTapTime < DOUBLE_TAP_MS) {
			if (e.cancelable) e.preventDefault();
			toggleCollapsed();
			lastTapTime = 0;
		} else {
			lastTapTime = now;
		}
	});
	handle.addEventListener('keydown', function (e) {
		if (e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32) {
			e.preventDefault();
			toggleCollapsed();
		}
	});

	/* ------------------------------------------------------------------
	   속도 다이얼 (0.2 ~ 2.0)
	   ------------------------------------------------------------------ */
	var CX = 18, CY = 18, R = 14;
	var CIRC = 2 * Math.PI * R;

	function renderDial(v) {
		v = clamp(v, MIN_SPEED, MAX_SPEED);
		var fraction = (v - MIN_SPEED) / (MAX_SPEED - MIN_SPEED);
		var angle = fraction * Math.PI * 2;
		if (fillEl) {
			fillEl.setAttribute('stroke-dasharray', (fraction * CIRC).toFixed(2) + ' ' + CIRC.toFixed(2));
		}
		if (dotEl) {
			dotEl.setAttribute('cx', (CX + R * Math.sin(angle)).toFixed(2));
			dotEl.setAttribute('cy', (CY - R * Math.cos(angle)).toFixed(2));
		}
		if (valEl) valEl.textContent = v.toFixed(1) + 'x';
		return v;
	}
	renderDial(speed);

	if (showDial && svg) {
		var dialDrag = false;
		function dialValueFromEvent(e) {
			var rect = svg.getBoundingClientRect();
			var p = (e.touches && e.touches.length) ? e.touches[0] : e;
			var dx = p.clientX - (rect.left + rect.width / 2);
			var dy = p.clientY - (rect.top + rect.height / 2);
			var angle = Math.atan2(dx, -dy);
			if (angle < 0) angle += Math.PI * 2;
			return clamp(MIN_SPEED + (angle / (Math.PI * 2)) * (MAX_SPEED - MIN_SPEED), MIN_SPEED, MAX_SPEED);
		}
		function dialMove(e) {
			if (!dialDrag) return;
			speed = renderDial(dialValueFromEvent(e));
			if (e.type === 'touchmove' && e.cancelable) e.preventDefault();
		}
		function dialStart(e) {
			if (e.type === 'mousedown' && e.button !== 0) return;
			dialDrag = true;
			dialMove(e);
			if (e.type === 'mousedown' && e.preventDefault) e.preventDefault();
		}
		function dialEnd() {
			if (!dialDrag) return;
			dialDrag = false;
			lsSet(K.speed, String(speed));
		}
		svg.addEventListener('mousedown', dialStart);
		document.addEventListener('mousemove', dialMove);
		document.addEventListener('mouseup', dialEnd);
		svg.addEventListener('touchstart', dialStart, { passive: false });
		document.addEventListener('touchmove', dialMove, { passive: false });
		document.addEventListener('touchend', dialEnd);
		document.addEventListener('touchcancel', dialEnd);
	}

	/* ------------------------------------------------------------------
	   스크롤 대상과 멈출 자리
	   ------------------------------------------------------------------ */
	var targetList = String(cfg.target || '.vrs-article-ft')
		.split(',')
		.map(function (s) { return String(s).trim(); })
		.filter(function (s) { return s.length > 0; });

	function findTarget() {
		for (var i = 0; i < targetList.length; i++) {
			try {
				var el = document.querySelector(targetList[i]);
				if (el) return el;
			} catch (e) {}
		}
		/* 설정한 자리가 이 글에 없으면(예: 이전·다음 글이 없는 글) 본문 끝 → 맨 아래 순으로 대신한다 */
		return document.querySelector('.vrs-article-ft') || document.querySelector('.fbFooter');
	}
	function maxScrollY() {
		var de = document.documentElement;
		var sh = Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0);
		return Math.max(0, sh - window.innerHeight);
	}
	/* 레이아웃 꼬리말 등 실측으로 끝까지 내려가 본 위치(maxSeenY)가 scrollHeight 로 계산한
	   최대값보다 조금 작은 경우가 있다(이 사이트 mh_justice 꼬리말에서 21px). 실제로 닿은
	   가장 아래 위치를 기준으로 하여 "이미 끝"과 "끝에서 멈춤"이 어긋나지 않게 한다. */
	var maxSeenY = 0;
	window.addEventListener('scroll', function () {
		var y = scrollY();
		if (y > maxSeenY) maxSeenY = y;
	}, { passive: true });
	function realMaxScrollY() {
		var m = maxScrollY();
		if (maxSeenY > 0 && maxSeenY < m && (m - maxSeenY) <= 200) return maxSeenY;
		return m;
	}
	function stopY() {
		var y = scrollY();
		var el = findTarget();
		var hd = document.getElementById('vrs-hd');
		var stickyBottom = 0;
		if (hd) {
			var r = hd.getBoundingClientRect();
			/* 상단 바(스티키)가 화면 위쪽에 떠 있으면 그 아래쪽 높이만큼은 가리지 않게 한다
			   (일반 화면: 사이트 메뉴 91px + 뷰어 상단 바 → 아래 148px, 전체 화면: 뷰어 상단 바 아래 57px) */
			if (r.height > 0 && r.bottom > 0 && r.top < window.innerHeight * 0.5) stickyBottom = Math.max(0, r.bottom);
		}
		var gap = Math.max(parseFloat(cfg.gap) || 0, stickyBottom + GAP_EXTRA);
		var end;
		if (el) {
			var docTop = el.getBoundingClientRect().top + y;
			end = docTop - gap;
		} else {
			end = maxScrollY();
		}
		return Math.min(Math.max(0, end), realMaxScrollY());
	}

	/* ------------------------------------------------------------------
	   자동 스크롤 본체
	   ------------------------------------------------------------------ */
	var running = false, rafId = 0, pauseTimer = 0, precise = 0, sessionHidden = false, reshowTimer = 0;

	function syncRunningUi() {
		tg.classList.toggle('active', running);
		tg.textContent = running ? '▣ Stop' : '▶ Start';
		tg.setAttribute('aria-pressed', running ? 'true' : 'false');
		tg.title = running ? '자동 스크롤 멈추기' : '자동 스크롤 시작';
		box.classList.toggle('is-running', running);
	}

	function stopAutoScroll(changeStorage) {
		running = false;
		if (rafId) { caf(rafId); rafId = 0; }
		if (pauseTimer) { window.clearTimeout(pauseTimer); pauseTimer = 0; }
		syncRunningUi();
		applyCollapsed(savedCollapsed);   /* 사용자가 저장한 접힘 상태로 되돌림 */
		if (changeStorage !== false) lsSet(K.state, 'OFF');
	}

	var stallFrames = 0, prevStepY = null;
	function step() {
		if (!running) return;
		var end = stopY();
		var y = scrollY();
		if (y >= end - 1) { stopAutoScroll(true); return; }
		precise = Math.min(end, precise + speed);
		var want = Math.round(precise);
		window.scrollTo(0, want);
		/* 스크롤해야 할 위치까지 갔는데도 화면이 조금도 더 내려가지 않으면(레이아웃 꼬리말 등으로
		   scrollHeight 가 실제 스크롤 끝보다 큰 경우) 실제 바닥으로 보고 멈춘다.
		   scrollTo 직후의 scrollY 는 다음 프레임에 되돌아오므로 '이전 프레임의 실제 위치(prevStepY)'와 견준다. */
		if (want > y + 0.5) {
			if (prevStepY !== null && y <= prevStepY + 0.05) {
				stallFrames++;
				if (stallFrames >= 4) {
					stallFrames = 0; prevStepY = null;
					maxSeenY = y;
					stopAutoScroll(true);
					return;
				}
			} else {
				stallFrames = 0;
			}
			prevStepY = y;
		} else {
			stallFrames = 0;
			prevStepY = null;
		}
		rafId = raf(step);
	}

	/* 이미 끝에 있을 때: 맨 위로 (비교적 빠르게) 올라가 잠시 쉬었다가 다시 내려온다 */
	function scrollUpThenRestart() {
		var y = scrollY();
		function up() {
			if (!running) return;
			y -= SCROLL_UP_SPEED;
			if (y <= 0) {
				window.scrollTo(0, 0);
				precise = 0;
				rafId = 0;
				pauseTimer = window.setTimeout(function () {
					pauseTimer = 0;
					if (!running) return;
					if (isBook()) { stopAutoScroll(true); return; }
					precise = scrollY();
					rafId = raf(step);
				}, TOP_PAUSE_MS);
				return;
			}
			window.scrollTo(0, Math.round(y));
			rafId = raf(up);
		}
		rafId = raf(up);
	}

	function startAutoScroll(changeStorage) {
		if (isBook()) return;
		if (rafId || pauseTimer) { caf(rafId); window.clearTimeout(pauseTimer); rafId = 0; pauseTimer = 0; }
		running = true;
		syncRunningUi();
		stallFrames = 0;
		prevStepY = null;
		if (changeStorage !== false) lsSet(K.state, 'ON');
		applyCollapsed(true);   /* 스크롤하는 동안에는 라벨만 남겨 본문을 가리지 않게 */
		precise = scrollY();
		if (precise >= stopY() - 1) scrollUpThenRestart();
		else rafId = raf(step);
	}

	tg.addEventListener('click', function () {
		if (running) stopAutoScroll(true);
		else startAutoScroll(true);
	});

	topBtn.addEventListener('click', function () {
		stopAutoScroll(true);
		try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
	});

	function inHiddenWindow() {
		var u = parseInt(lsGet(K.until), 10) || 0;
		return u > 0 && Date.now() < u;
	}
	function scheduleReshow() {
		if (reshowTimer) { window.clearTimeout(reshowTimer); reshowTimer = 0; }
		var u = parseInt(lsGet(K.until), 10) || 0;
		if (!u) return;
		var wait = u - Date.now();
		if (wait <= 0) { lsDel(K.until); return; }
		reshowTimer = window.setTimeout(function () {
			reshowTimer = 0;
			if (Date.now() >= (parseInt(lsGet(K.until), 10) || 0)) {
				lsDel(K.until);
				updateLive();
				if (lsGet(K.state) === 'ON' && !isBook()) startAutoScroll(false);
			}
		}, Math.min(wait + 200, 2147483000));
	}

	closeBtn.addEventListener('click', function (e) {
		e.preventDefault();
		e.stopPropagation();
		stopAutoScroll(true);
		if (hideHours > 0) {
			lsSet(K.until, String(Date.now() + hideHours * 3600 * 1000));
			scheduleReshow();
		} else {
			sessionHidden = true;   /* 현재 페이지만 숨김 — 새로 들어오면 다시 보임 */
		}
		updateLive();
	});

	/* 도중에 휠·터치·키·다른 곳 클릭을 하면 정지 */
	function onUserInput(e) {
		if (!running) return;
		var t = e.target;
		if (t && t.closest && t.closest('#vrs-as')) return;
		stopAutoScroll(true);
	}
	['wheel', 'DOMMouseScroll', 'touchstart', 'mousedown', 'keydown'].forEach(function (name) {
		window.addEventListener(name, onUserInput, (name === 'wheel' || name === 'touchstart') ? { passive: true } : false);
	});

	/* ------------------------------------------------------------------
	   보이기/숨기기 — 글 화면의 '스크롤' 모드에서만, 닫힘 기간이 아닐 때만
	   ------------------------------------------------------------------ */
	function updateLive() {
		var hidden = sessionHidden || inHiddenWindow();
		var show = !isBook() && !hidden;
		if (show) {
			box.hidden = false;
			reposition();
		} else {
			box.hidden = true;
		}
		document.documentElement.classList.toggle('vrs-as-live', show);
	}

	function onModeMaybeChanged() {
		if (isBook()) {
			if (running || lsGet(K.state) === 'ON') stopAutoScroll(true);
		}
		updateLive();
	}

	/* 책 넘김 ↔ 스크롤 전환은 #vrs-app 의 is-book 클래스로 드러난다(viewer.js setMode) */
	if (window.MutationObserver) {
		try {
			new MutationObserver(onModeMaybeChanged).observe(app, { attributes: true, attributeFilter: ['class'] });
		} catch (e) {}
	}

	window.addEventListener('resize', function () { if (!box.hidden) reposition(); });

	/* ------------------------------------------------------------------
	   시작
	   ------------------------------------------------------------------ */
	applyCollapsed(savedCollapsed);
	syncRunningUi();
	updateLive();
	scheduleReshow();

	/* 새로고침 시 ON 상태 복원 (책 넘김 모드이거나 닫힘 기간이면 시작하지 않음) */
	window.setTimeout(function () {
		updateLive();
		if (!isBook() && lsGet(K.state) === 'ON' && !sessionHidden && !inHiddenWindow()) {
			startAutoScroll(false);
		}
	}, 220);
})(window, document);
