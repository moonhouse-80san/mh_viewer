/**
 * MH Viewer — 뷰어로 보기(전체 화면) 로그인 팝업 (v1.3.15)
 *
 * 전체 화면 상단 바의 [로그인] 버튼(#vrs-loginbtn)이 라이믹스 로그인 화면으로 떠나지 않고,
 * 보던 뷰어 화면 위에 로그인 폼(#vrs-login-modal)을 팝업으로 띄운다.
 *  - 로그인이 틀려 error_return_url 로 되돌아오면 .vrs-lm-msg 가 있으므로 팝업을 자동으로 다시 연다.
 *  - 로그인 성공 시 success_return_url 이 지금 보고 있던 주소(vrs_full=1 포함)라 이 화면으로 돌아온다.
 *  - JS 가 없거나 링크를 새 창으로 열면 버튼의 href(로그인 페이지)가 그대로 동작한다.
 */
(function (window, document) {
	'use strict';

	var modal = document.getElementById('vrs-login-modal');
	if (!modal) return;

	var openBtn = document.getElementById('vrs-loginbtn');
	var closeBtn = document.getElementById('vrs-lm-x');
	var bg = document.getElementById('vrs-lm-bg');
	var form = document.getElementById('vrs-lm-form');
	var uid = document.getElementById('vrs-lm-uid');
	var upw = document.getElementById('vrs-lm-upw');
	var submitBtn = document.getElementById('vrs-lm-sub');
	var lastFocus = null;

	function isOpen() {
		return !modal.hidden;
	}

	function focusFirst() {
		var target = (uid && uid.value) ? upw : uid;
		if (target && target.focus) {
			try { target.focus(); } catch (e) {}
		}
	}

	function open() {
		if (isOpen()) return;
		lastFocus = document.activeElement;
		modal.hidden = false;
		document.documentElement.classList.add('vrs-lm-open');
		window.setTimeout(focusFirst, 20);
	}

	function close() {
		if (!isOpen()) return;
		modal.hidden = true;
		document.documentElement.classList.remove('vrs-lm-open');
		if (lastFocus && lastFocus.focus) {
			try { lastFocus.focus(); } catch (e) {}
		}
		lastFocus = null;
	}

	if (openBtn) {
		openBtn.addEventListener('click', function (e) {
			/* 새 창으로 열기 등은 기본 동작(로그인 페이지)에 맡긴다 */
			if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
			e.preventDefault();
			open();
		});
	}
	if (closeBtn) closeBtn.addEventListener('click', close);
	if (bg) bg.addEventListener('click', close);

	/* Esc 로 닫기 — 뷰어의 다른 Esc 단축키보다 먼저 받는다 */
	document.addEventListener('keydown', function (e) {
		if (!isOpen()) return;
		if (e.key === 'Escape' || e.keyCode === 27) {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	}, true);

	if (form) {
		form.addEventListener('submit', function () {
			if (submitBtn) {
				submitBtn.disabled = true;
				submitBtn.textContent = '로그인 중…';
			}
		});
	}

	/* 로그인 실패로 되돌아온 경우: 오류 문구가 있으면 팝업을 바로 다시 연다 */
	if (document.getElementById('vrs-lm-msg')) {
		open();
	}
})(window, document);
