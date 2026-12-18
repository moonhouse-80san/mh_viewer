<?php
/**
 * MH Viewer 웹앱(PWA) 서비스 워커 진입점
 *
 * 위치: modules/board/skins/mh_viewer/sw.php
 *
 * 같은 폴더의 sw.js 를 그대로 내보내면서 Service-Worker-Allowed: / 헤더를 붙인다.
 * 서비스 워커 파일이 스킨 폴더 안에 있어도 사이트 전체(/)를 범위(scope)로
 * 등록할 수 있게 하는 표준 방법이다(스킨 폴더 밖에 파일을 두지 않기 위함).
 * 라이믹스를 부팅하지 않는 가벼운 PHP 파일이고, 아무 값도 저장하지 않는다.
 */

header('Content-Type: application/javascript; charset=UTF-8');
header('Service-Worker-Allowed: /');
header('Cache-Control: no-cache, no-store, must-revalidate');
header('X-Content-Type-Options: nosniff');

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
if ($method === 'HEAD')
{
	exit;
}
if ($method !== 'GET')
{
	http_response_code(405);
	header('Allow: GET, HEAD');
	exit;
}

readfile(__DIR__ . '/sw.js');
