/* MH Viewer — 목록 상단 바 도구 (검색·북마크·글꼴·색) (v1.3.5)
   · 버튼은 상단 바(.vrs-hd-set) [메모] 왼쪽 하나 — #vrs-lt-tg [도구]. 패널(#vrs-lxp)은 상단 바 바로 아래에 펼친다.
   · 패널 탭 4개: 검색 | 북마크 | 글꼴 | 색. 읽기(낭독)·오프라인은 본문 전용이라 목록 도구에는 넣지 않는다.
   · 검색  : 이 게시판의 전체 게시글(제목·본문)을 list_tools.php?act=search 로 찾는다.
             결과의 줄을 누르면 그 글의 그 줄(#vrsln<줄번호>)로 바로 간다.
             v1.3.4: 입력칸이 비면 상태 문구·결과를 즉시 지우고 진행 중인 요청을 무효화한다. 새 검색은 이전 결과를 먼저 지우고 '검색 중…'을 보여 준다.
   · 북마크: 이 게시판의 전체 글 북마크(vrs:bm:<uid>, 로그인 회원은 resume.php 와 동기화).
             "9장 六화 12째줄" 모양으로 보여 주고, 누르면 그 문단(#vrsp<문단>.<위치>)으로 간다. 배지는 [도구] 버튼에 붙는다.
   · 글꼴  : 본문 [도구] 패널의 글꼴 탭과 같은 설정(localStorage vrs:type:<mid> {font, lh})을 읽고 쓴다 —
             고른 글꼴·줄 간격은 목록 글과 본문(.vrs-body)에 함께 적용된다.
   · 색    : 본문·목록 색 설정 패널(#vrs-color-panel, window.vrsColors)을 [색] 탭 안으로 옮겨 쓴다(본문 도구 패널과 같은 방식). */
(function (window, document) {
	'use strict';

	var cfg = window.vrsListToolsConfig || null;
	var panel = document.getElementById('vrs-lxp');
	var app = document.getElementById('vrs-app');
	if (!cfg || !panel || !app) return;

	var xBtn = document.getElementById('vrs-lxp-x');
	var tgBtn = document.getElementById('vrs-lt-tg');
	var tabs = Array.prototype.slice.call(panel.querySelectorAll('[data-lt-tab]'));
	var panes = {};
	Array.prototype.slice.call(panel.querySelectorAll('[data-lt-pane]')).forEach(function (s) {
		panes[s.getAttribute('data-lt-pane')] = s;
	});
	var qIn = document.getElementById('vrs-lq');
	var qGo = document.getElementById('vrs-lq-go');
	var qCnt = document.getElementById('vrs-lq-cnt');
	var qList = document.getElementById('vrs-lq-list');
	var bmNote = document.getElementById('vrs-lb-note');
	var bmList = document.getElementById('vrs-lb-list');
	var bmCount = document.getElementById('vrs-lt-bm-n');
	if (!tgBtn || !tabs.length) return;

	var uid = String(cfg.uid || 'guest');
	var loggedIn = !!cfg.loggedIn;
	var BM_KEY = 'vrs:bm:' + uid;

	/* ------------------------------------------------------------------ 도우미 */
	function $(sel, r) { return (r || document).querySelector(sel); }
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
	function csrf() {
		var m = $("meta[name='csrf-token']");
		return m ? (m.getAttribute('content') || '') : '';
	}
	function getJson(url, signal) {
		var opt = { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } };
		if (signal) opt.signal = signal;
		return window.fetch(url, opt).then(function (r) { return r.json(); });
	}
	function postJson(url, json) {
		var headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
		var token = csrf();
		if (token) headers['X-CSRF-Token'] = token;
		return window.fetch(url, { method: 'POST', credentials: 'same-origin', headers: headers, body: JSON.stringify(json) })
			.then(function (r) { return r.json(); });
	}
	/* 게시판별 저장 꼬리표 (v1.2.10) — mid → srl<module_srl> → default (viewer.js·extras.js 와 같은 규칙) */
	function boardBid() {
		var m = String(cfg.mid || '').replace(/[^A-Za-z0-9_-]/g, '');
		if (m) return m;
		var s = String(cfg.moduleSrl || '').replace(/[^0-9]/g, '');
		return (s && s !== '0') ? ('srl' + s) : 'default';
	}

	/* ------------------------------------------------------------------ 패널 열기/닫기 · 탭 */
	var curTab = 'find';
	function showTab(name) {
		if (!panes[name]) name = 'find';
		curTab = name;
		tabs.forEach(function (b) {
			b.setAttribute('aria-selected', b.getAttribute('data-lt-tab') === name ? 'true' : 'false');
		});
		Object.keys(panes).forEach(function (k) { panes[k].hidden = (k !== name); });
		if (name === 'color') {
			if (window.vrsColors) window.vrsColors.open();
		} else if (window.vrsColors) {
			window.vrsColors.close();
		}
		if (name === 'find') {
			/* v1.3.4: 입력칸이 비어 있으면 상태·결과 영역도 비어 있게 */
			if (!(qIn.value || '').trim()) { cancelSearch(); clearSearch(); }
			window.setTimeout(function () { try { qIn.focus(); } catch (e) {} }, 30);
		}
		if (name === 'bm') {
			renderBm();
			bmPull();
		}
		if (name === 'type') drawType();
	}
	function setOpen(open) {
		panel.hidden = !open;
		tgBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
		tgBtn.classList.toggle('is-on', !!open);
		if (open) {
			showTab(curTab);
		} else {
			if (window.vrsColors) window.vrsColors.close();
			cancelSearch();
		}
	}

	/* ------------------------------------------------------------------ 검색 */
	var searchSeq = 0, searchTimer = 0, searchAbort = null;

	/* 상태 문구·결과 목록을 즉시 비운다 */
	function clearSearch() {
		qCnt.textContent = '';
		qList.textContent = '';
	}
	/* 대기 중인 자동 검색을 멈추고, 진행 중인 요청은 무효(seq 증가 + abort)로 만든다 */
	function cancelSearch() {
		searchSeq++;
		window.clearTimeout(searchTimer);
		if (searchAbort) {
			try { searchAbort.abort(); } catch (e) {}
			searchAbort = null;
		}
	}

	function renderSearch(res) {
		qList.textContent = '';
		if (!res || !res.ok) {
			qCnt.textContent = (res && res.message) || '검색하지 못했습니다.';
			return;
		}
		var items = res.items || [];
		if (!items.length) {
			qCnt.textContent = '‘' + res.q + '’ — 검색 결과가 없습니다.';
			return;
		}
		qCnt.textContent = '‘' + res.q + '’ — 글 ' + res.total_docs + '편 · ' + res.total_hits + '곳'
			+ (res.capped ? ' (일부만 표시)' : '');
		items.forEach(function (it) {
			var box = mk('div', 'vrs-lxp-doc');
			var a = mk('a', 'vrs-lxp-doc-h');
			if (it.url) a.href = it.url;
			a.appendChild(mk('span', 'vrs-lxp-doc-l', it.label || it.title || ''));
			if (it.label && it.title && it.label !== it.title) a.appendChild(mk('span', 'vrs-lxp-doc-t', it.title));
			if (it.status === 'PRIVATE') a.appendChild(mk('span', 'vrs-lxp-tag', '관리자 전용'));
			box.appendChild(a);
			(it.hits || []).forEach(function (h) {
				var ha = mk('a', 'vrs-lxp-hit');
				ha.href = (it.url || '') + '#vrsln' + h.l;
				ha.appendChild(mk('span', 'vrs-lxp-hit-l', h.l + '째줄'));
				var tx = mk('span', 'vrs-lxp-hit-t');
				tx.appendChild(document.createTextNode(h.pre || ''));
				var m = document.createElement('mark');
				m.textContent = h.hit || '';
				tx.appendChild(m);
				tx.appendChild(document.createTextNode(h.post || ''));
				ha.appendChild(tx);
				box.appendChild(ha);
			});
			if (it.more > 0) box.appendChild(mk('p', 'vrs-lxp-more', '이 글에 ' + it.more + '곳 더 있습니다.'));
			if (!(it.hits || []).length) box.appendChild(mk('p', 'vrs-lxp-more', '제목에서 찾았습니다.'));
			qList.appendChild(box);
		});
	}

	function runSearch() {
		var q = (qIn.value || '').trim();
		cancelSearch();
		if (!q) { clearSearch(); return; }
		var seq = searchSeq;
		/* v1.3.4: 새 검색은 이전 결과를 먼저 비우고 '검색 중…' 표시 */
		qList.textContent = '';
		qCnt.textContent = '검색 중…';
		var ctl = (typeof window.AbortController === 'function') ? new window.AbortController() : null;
		searchAbort = ctl;
		var url = cfg.api + '?act=search&mid=' + encodeURIComponent(cfg.mid) + '&q=' + encodeURIComponent(q);
		getJson(url, ctl ? ctl.signal : null).then(function (res) {
			if (seq !== searchSeq) return;
			searchAbort = null;
			renderSearch(res);
		}).catch(function () {
			if (seq !== searchSeq) return;
			searchAbort = null;
			qCnt.textContent = '검색하지 못했습니다. 잠시 뒤 다시 해 보세요.';
		});
	}

	/* ------------------------------------------------------------------ 북마크 */
	var BM = (function () {
		var o = jget(BM_KEY, null);
		return (o && Array.isArray(o.items)) ? o : { u: 0, items: [] };
	})();
	var docMeta = {};	/* srl(문자열) → 이 게시판 글 정보, 이 게시판 글이 아니거나 볼 수 없으면 null */
	var pushTimer = 0, pullBusy = false;

	function bmStore(touch) {
		if (touch) BM.u = nowSec();
		lsSet(BM_KEY, JSON.stringify(BM));
		if (touch && loggedIn) {
			window.clearTimeout(pushTimer);
			pushTimer = window.setTimeout(bmPush, 700);
		}
	}
	function bmPush() {
		if (!cfg.resume) return;
		postJson(cfg.resume, { action: 'bm', items: BM.items, u: BM.u }).then(function (j) {
			if (j && j.ok && j.bm) { BM.u = j.bm.u; lsSet(BM_KEY, JSON.stringify(BM)); }
		}).catch(function () {});
	}
	function bmPull() {
		if (!loggedIn || !cfg.resume || pullBusy) return;
		pullBusy = true;
		getJson(cfg.resume + '?act=bm').then(function (j) {
			pullBusy = false;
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
			renderBm();
		}).catch(function () { pullBusy = false; });
	}
	function bmDel(id) {
		BM.items = BM.items.filter(function (b) { return b.id !== id; });
		bmStore(true);
		renderBm();
	}

	function bmLine(b) {
		return (typeof b.l === 'number' && b.l > 0) ? b.l : ((parseInt(b.p, 10) || 0) > 0 ? (parseInt(b.p, 10) || 0) : 1);
	}
	function bmHref(b, d) {
		var base = (d && d.url) ? d.url : '';
		if (!base) return '';
		var h = '#vrsp' + (parseInt(b.p, 10) || 0);
		var q3 = Math.round((parseFloat(b.q) || 0) * 1000);
		if (q3 > 0 && q3 < 1000) h += '.' + ('00' + q3).slice(-3);
		return base + h;
	}
	function bmLabel(b, d) {
		var head = (d && d.label) ? d.label : (b.t || '북마크');
		return head + ' ' + bmLine(b) + '째줄';
	}
	function missingSrls() {
		var miss = [];
		BM.items.forEach(function (b) {
			var k = String(b.srl || 0);
			if (k !== '0' && !(k in docMeta) && miss.indexOf(k) < 0) miss.push(k);
		});
		return miss.slice(0, 100);
	}
	function loadDocs(srls) {
		var url = cfg.api + '?act=docs&mid=' + encodeURIComponent(cfg.mid) + '&srls=' + encodeURIComponent(srls.join(','));
		return getJson(url).then(function (j) {
			var docs = (j && j.ok && j.docs) ? j.docs : {};
			srls.forEach(function (k) { docMeta[k] = docs[k] || null; });
		}).catch(function () {});
	}
	function updateBadge(count) {
		if (!bmCount) return;
		bmCount.textContent = count > 0 ? String(count) : '';
		bmCount.hidden = !(count > 0);
	}
	/* 이 게시판 글에 붙은 북마크만 — 글 정보(docs)를 받은 뒤에 센다 */
	function boardItems() {
		return BM.items.filter(function (b) { return !!docMeta[String(b.srl || 0)]; });
	}
	function renderBm() {
		if (!bmList) return;
		if (bmNote) {
			bmNote.textContent = loggedIn
				? '로그인한 회원은 다른 기기와 자동으로 맞춰집니다.'
				: '비회원은 이 브라우저에만 저장됩니다. 로그인하면 다른 기기에서도 볼 수 있어요.';
		}
		var miss = missingSrls();
		if (miss.length) {
			bmList.textContent = '';
			bmList.appendChild(mk('p', 'vrs-xp-empty', '불러오는 중…'));
			loadDocs(miss).then(function () { renderBm(); });
			return;
		}
		var items = boardItems().slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
		updateBadge(items.length);
		bmList.textContent = '';
		if (!items.length) {
			bmList.appendChild(mk('p', 'vrs-xp-empty', '이 게시판에 북마크한 글이 없습니다.'));
			return;
		}
		items.forEach(function (b) {
			var d = docMeta[String(b.srl)];
			var href = bmHref(b, d);
			var row = mk('div', 'vrs-lxp-bm');
			var a = mk('a', 'vrs-lxp-bm-a');
			if (href) a.href = href;
			a.appendChild(mk('span', 'vrs-lxp-bm-l', bmLabel(b, d)));
			var sub = b.s || (d && d.title) || '';
			if (sub) a.appendChild(mk('span', 'vrs-lxp-bm-s', sub));
			row.appendChild(a);
			var del = mk('button', 'vrs-btn vrs-btn-sm vrs-lxp-bm-x', '삭제');
			del.type = 'button';
			del.setAttribute('aria-label', '북마크 삭제: ' + bmLabel(b, d));
			del.addEventListener('click', function () { bmDel(b.id); });
			row.appendChild(del);
			bmList.appendChild(row);
		});
	}

	/* ------------------------------------------------------------------ 글꼴 · 줄 간격 (본문 도구 패널과 같은 설정) */
	var FONTS = [
		{ k: '', n: '기본' },
		{ k: 'serif', n: '명조', css: '"Noto Serif KR","Noto Serif CJK KR","Nanum Myeongjo","Batang","바탕","AppleMyungjo","Source Han Serif K",serif' },
		{ k: 'sans', n: '고딕', css: '"Noto Sans KR","Noto Sans CJK KR","Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif' }
	];
	var LHS = [{ k: '', n: '기본' }, { k: '1.65', n: '좁게' }, { k: '2.3', n: '넓게' }];
	var TYPE_KEY = 'vrs:type:' + boardBid();
	var TY = jget(TYPE_KEY, {});
	if (!TY || typeof TY !== 'object') TY = {};
	function saveType() { lsSet(TYPE_KEY, JSON.stringify(TY)); }
	var origLH = app.style.getPropertyValue('--vrs-line-height');

	function applyType() {
		var f = null;
		FONTS.forEach(function (x) { if (x.k === (TY.font || '')) f = x; });
		if (f && f.css) { app.style.setProperty('--vrs-xfont', f.css); app.classList.add('vrs-xf'); }
		else { app.style.removeProperty('--vrs-xfont'); app.classList.remove('vrs-xf'); }
		if (TY.lh) app.style.setProperty('--vrs-line-height', TY.lh);
		else if (origLH) app.style.setProperty('--vrs-line-height', origLH);
		else app.style.removeProperty('--vrs-line-height');
	}
	function segBuild(box, list, cur, onPick) {
		if (!box) return;
		box.textContent = '';
		list.forEach(function (o) {
			var b = mk('button', 'vrs-xp-segb' + (o.k === cur ? ' is-on' : ''), o.n);
			b.type = 'button';
			b.setAttribute('aria-pressed', o.k === cur ? 'true' : 'false');
			b.addEventListener('click', function () { onPick(o.k); });
			box.appendChild(b);
		});
	}
	function drawType() {
		segBuild(document.getElementById('vrs-lt-font'), FONTS, TY.font || '', function (k) { TY.font = k; saveType(); applyType(); drawType(); });
		segBuild(document.getElementById('vrs-lt-lh'), LHS, TY.lh || '', function (k) { TY.lh = k; saveType(); applyType(); drawType(); });
	}

	/* ------------------------------------------------------------------ 색 (본문 도구 패널과 같은 색 설정 패널을 [색] 탭 안으로 옮긴다) */
	var colorPanel = document.getElementById('vrs-color-panel');
	if (colorPanel && panes.color) {
		panes.color.appendChild(colorPanel);
		colorPanel.hidden = true;
	}

	/* ------------------------------------------------------------------ 묶기 */
	tgBtn.addEventListener('click', function () { setOpen(panel.hidden); });
	if (xBtn) {
		xBtn.addEventListener('click', function () {
			setOpen(false);
			try { tgBtn.focus(); } catch (e) {}
		});
	}
	tabs.forEach(function (b) {
		b.addEventListener('click', function () { showTab(b.getAttribute('data-lt-tab')); });
	});
	document.addEventListener('keydown', function (e) {
		if (e.key === 'Escape' && !panel.hidden) setOpen(false);
	});
	/* 패널 안이나 [도구] 버튼을 누른 것이 아니면 닫는다 — 버튼은 여기서 닫지 않고 click 에서 열고 닫는다 */
	function inTools(t) {
		if (!t) return false;
		if (panel.contains(t)) return true;
		return tgBtn === t || tgBtn.contains(t);
	}
	document.addEventListener('pointerdown', function (e) {
		if (panel.hidden) return;
		if (inTools(e.target)) return;
		setOpen(false);
	});
	qGo.addEventListener('click', runSearch);
	qIn.addEventListener('input', function () {
		window.clearTimeout(searchTimer);
		/* v1.3.4: 입력칸이 비면 이전 검색 내용을 즉시 지운다 */
		if (!(qIn.value || '').trim()) {
			cancelSearch();
			clearSearch();
			return;
		}
		searchTimer = window.setTimeout(function () {
			if ((qIn.value || '').trim()) runSearch();
		}, 350);
	});
	qIn.addEventListener('keydown', function (e) {
		if (e.key === 'Enter') { e.preventDefault(); window.clearTimeout(searchTimer); runSearch(); }
	});

	applyType();	/* 글꼴·줄 간격 저장값을 목록에도 적용 */
	renderBm();	/* 북마크 배지 숫자 */
})(window, document);
