<?php
/**
 * MH Viewer 웹앱(PWA) 매니페스트 (동적)
 *
 * 위치: modules/board/skins/mh_viewer/manifest.php
 *   GET  mid=게시판 id  title=앱 이름  [short=짧은 이름]  start=시작 주소
 *   → application/manifest+json
 *
 * 스킨이 페이지에 <link rel="manifest" href="...manifest.php?mid=...&title=...&start=...">
 * 를 넣어 주면, 안드로이드 크롬·웨일·삼성 인터넷 등이 이 JSON 을 읽어
 * "홈 화면에 추가 / 앱 설치" 판단을 한다(HTTPS + icons 192/512 + fetch 핸들러가
 * 있는 서비스 워커 sw.php 가 함께 있어야 설치 안내가 뜬다).
 *
 * 라이믹스를 부팅하지 않는 가벼운 PHP 파일이다. 받은 값은 모두 정리해서 쓰고,
 * start 주소는 이 사이트(같은 호스트)의 주소만 허용한다.
 */

header('Content-Type: application/manifest+json; charset=UTF-8');
header('Cache-Control: public, max-age=300');
header('X-Content-Type-Options: nosniff');

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
if ($method !== 'GET' && $method !== 'HEAD')
{
	http_response_code(405);
	header('Allow: GET, HEAD');
	exit;
}

/** GET 문자열 하나를 안전하게 정리한다 (태그·제어문자 제거, 길이 제한) */
function vrs_pwa_param($key, $max)
{
	$v = isset($_GET[$key]) && is_string($_GET[$key]) ? $_GET[$key] : '';
	$v = strip_tags($v);
	$v = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $v);
	$v = preg_replace('/\s+/u', ' ', $v);
	$v = trim((string)$v);
	if (function_exists('mb_substr'))
	{
		$v = mb_substr($v, 0, $max, 'UTF-8');
	}
	elseif (strlen($v) > $max)
	{
		$v = substr($v, 0, $max);
	}
	return $v;
}

$mid = isset($_GET['mid']) && is_string($_GET['mid']) ? preg_replace('/[^A-Za-z0-9_]/', '', $_GET['mid']) : '';
$title = vrs_pwa_param('title', 60);
if ($title === '')
{
	$title = $host !== '' ? $host : 'Viewer';
}
$short = vrs_pwa_param('short', 16);
if ($short === '')
{
	$short = (function_exists('mb_substr')) ? mb_substr($title, 0, 12, 'UTF-8') : substr($title, 0, 12);
}

/* v1.2.10: 게시판별 웹앱 아이콘 — icon=book|memo|lock 프리셋(img/pwa/<preset>-192.png · -512.png),
   또는 icon_url=직접 이미지 주소(있으면 프리셋보다 우선, 192·512 모두 이 주소). 없으면 기본 문하우스 아이콘.
   icon_url 은 같은 사이트가 헤더·설정에서 정리해 넘기지만, 공개 주소라 여기서도 한 번 더 거른다. */
$icon = isset($_GET['icon']) && is_string($_GET['icon']) ? strtolower(trim($_GET['icon'])) : '';
if (!in_array($icon, array('book', 'memo', 'lock'), true))
{
	$icon = '';
}
$icon_url = isset($_GET['icon_url']) && is_string($_GET['icon_url']) ? trim($_GET['icon_url']) : '';
if ($icon_url !== '' && (strlen($icon_url) > 300 || !preg_match('#^(https?://[^\s"\'<>]+|/[^\s"\'<>]*)$#i', $icon_url)))
{
	$icon_url = '';
}

/* 요청한 사이트 주소 (뒤에서 start 주소를 검증·보정하는 데 쓴다) */
$host = isset($_SERVER['HTTP_HOST']) ? strtolower($_SERVER['HTTP_HOST']) : '';
if (!preg_match('/^[a-z0-9.\-]+(:[0-9]{1,5})?$/', $host))
{
	$host = isset($_SERVER['SERVER_NAME']) ? strtolower((string)$_SERVER['SERVER_NAME']) : '';
}
$https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
	|| (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);
$scheme = $https ? 'https' : 'http';

/* start: 같은 호스트의 http/https 주소만 받는다. 아니면 게시판 주소로 대신한다 */
$start = isset($_GET['start']) && is_string($_GET['start']) ? trim($_GET['start']) : '';
$start_ok = false;
$start_path = '';
if ($start !== '' && strpos($start, "\n") === false && strpos($start, "\r") === false)
{
	$parts = parse_url($start);
	if (is_array($parts) && !empty($parts['path']) && $parts['path'][0] === '/')
	{
		$p_host = isset($parts['host']) ? strtolower($parts['host']) : '';
		$p_scheme = isset($parts['scheme']) ? strtolower($parts['scheme']) : '';
		if (($p_host === '' || $p_host === $host) && ($p_scheme === '' || $p_scheme === 'http' || $p_scheme === 'https'))
		{
			$start_path = $parts['path'] . (isset($parts['query']) && $parts['query'] !== '' ? '?' . $parts['query'] : '');
			$start = $scheme . '://' . $host . $start_path;
			$start_ok = true;
		}
	}
}
if (!$start_ok)
{
	$start_path = $mid !== '' ? '/index.php?mid=' . rawurlencode($mid) : '/';
	$start = $scheme . '://' . $host . $start_path;
}

/* 아이콘 목록 — v1.2.10: 직접 URL > 프리셋(book/memo/lock) > 기본(문하우스 뷰어) 순으로 고른다.
   프리셋 PNG 는 바탕을 꽉 채우고 심볼을 가운데 60% 안에 두어 'any' 와 'maskable' 둘 다에 쓴다. */
$icons = array(
	array('src' => 'img/icon-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'),
	array('src' => 'img/icon-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'),
	array('src' => 'img/icon-maskable-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'maskable'),
	array('src' => 'img/icon-maskable-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'),
	array('src' => 'img/icon.svg', 'sizes' => 'any', 'type' => 'image/svg+xml', 'purpose' => 'any'),
);
if ($icon_url !== '')
{
	$icons = array(
		array('src' => $icon_url, 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'),
		array('src' => $icon_url, 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'),
	);
}
elseif ($icon !== '')
{
	$preset = 'img/pwa/' . $icon;
	$icons = array(
		array('src' => $preset . '-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'),
		array('src' => $preset . '-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'),
		array('src' => $preset . '-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'maskable'),
		array('src' => $preset . '-512.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'),
	);
}

/* 같은 앱임을 알아보는 id (출처 기준 경로). scope 는 사이트 전체 */
$manifest = array(
	'id' => $start_path,
	'name' => $title,
	'short_name' => $short,
	'description' => $title . ' — ' . $host,
	'lang' => 'ko',
	'dir' => 'ltr',
	'start_url' => $start,
	'scope' => '/',
	'display' => 'standalone',
	'display_override' => array('standalone', 'minimal-ui'),
	'orientation' => 'any',
	'theme_color' => '#1c1610',
	'background_color' => '#f6f2e9',
	'icons' => $icons,
	'prefer_related_applications' => false,
);

if ($method !== 'HEAD')
{
	echo json_encode($manifest, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
}
