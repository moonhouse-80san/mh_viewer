<?php
/**
 * MH Viewer — 회원별 이어 읽기 위치 저장소
 *
 * 위치: modules/board/skins/mh_viewer/resume.php
 *   GET  ?act=one&srl=문서번호      : 그 글의 저장 위치 하나
 *   GET  ?act=board&mid=게시판ID    : 그 게시판 글들의 저장 위치 전부
 *   POST (JSON 본문)                 : 위치 저장  { "srl":1, "p":12, "t":340, "r":0.34 }
 *
 * 비회원은 브라우저(localStorage)에만 저장하므로 이 파일은 회원 위치만 다룬다.
 * DB 스키마를 건드리지 않도록 files/vrs_readpos/<회원번호>.json 에 둔다.
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

function vrs_json($data, $code = 200)
{
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

$member_srl = 0;
$logged_info = Context::get('logged_info');
if ($logged_info && !empty($logged_info->member_srl))
{
	$member_srl = (int)$logged_info->member_srl;
}

$dir = RX_BASEDIR . 'files/vrs_readpos';

function vrs_load($dir, $member_srl)
{
	$file = $dir . '/' . $member_srl . '.json';
	if (!is_file($file))
	{
		return array();
	}
	$raw = @file_get_contents($file);
	if ($raw === false || $raw === '')
	{
		return array();
	}
	$data = json_decode($raw, true);
	return is_array($data) ? $data : array();
}

function vrs_store($dir, $member_srl, $data)
{
	if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir))
	{
		return false;
	}
	/* 오래된 것부터 정리해 한 회원당 400편까지만 남긴다 */
	if (count($data) > 400)
	{
		uasort($data, function ($a, $b) {
			return (int)($b['u'] ?? 0) - (int)($a['u'] ?? 0);
		});
		$data = array_slice($data, 0, 400, true);
	}
	$file = $dir . '/' . $member_srl . '.json';
	$tmp = $file . '.' . getmypid() . '.tmp';
	$ok = @file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE));
	if ($ok === false)
	{
		return false;
	}
	return @rename($tmp, $file);
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$act = isset($_GET['act']) ? (string)$_GET['act'] : 'one';

/* ------------------------------------------------------------------ 저장 */
if ($method === 'POST')
{
	if (!$member_srl)
	{
		vrs_json(array('ok' => false, 'message' => '로그인이 필요합니다.'), 401);
	}
	if (!Rhymix\Framework\Security::checkCSRF())
	{
		vrs_json(array('ok' => false, 'message' => '요청을 확인할 수 없습니다.'), 403);
	}

	$body = file_get_contents('php://input');
	$input = json_decode($body, true);
	if (!is_array($input))
	{
		vrs_json(array('ok' => false, 'message' => '잘못된 요청입니다.'), 400);
	}

	$srl = (int)($input['srl'] ?? 0);
	$p = (int)($input['p'] ?? 0);
	$t = (int)($input['t'] ?? 0);
	$r = (float)($input['r'] ?? 0);

	if ($srl <= 0 || $p < 0 || $p > 100000 || $t < 0 || $t > 100000)
	{
		vrs_json(array('ok' => false, 'message' => '값이 올바르지 않습니다.'), 400);
	}
	$r = max(0, min(1, $r));

	/* 너무 잦은 저장은 세션에서 막는다 (2초에 한 번) */
	$now = time();
	if (!empty($_SESSION['vrs_last_save']) && $now - (int)$_SESSION['vrs_last_save'] < 2)
	{
		vrs_json(array('ok' => true, 'skipped' => true));
	}

	$oDocument = DocumentModel::getDocument($srl, false, false, false);
	if (!$oDocument->isExists())
	{
		vrs_json(array('ok' => false, 'message' => '글이 없습니다.'), 404);
	}

	$data = vrs_load($dir, $member_srl);
	$data[(string)$srl] = array('p' => $p, 't' => $t, 'r' => round($r, 3), 'u' => $now);
	if (!vrs_store($dir, $member_srl, $data))
	{
		vrs_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
	}
	$_SESSION['vrs_last_save'] = $now;
	vrs_json(array('ok' => true));
}

/* ------------------------------------------------------------------ 읽기 */
if (!$member_srl)
{
	/* 비회원은 브라우저 저장소만 쓴다 */
	vrs_json(array('ok' => true, 'items' => (object)array(), 'item' => null));
}

$data = vrs_load($dir, $member_srl);

if ($act === 'board')
{
	vrs_json(array('ok' => true, 'items' => (object)$data));
}

$srl = (int)($_GET['srl'] ?? 0);
if ($srl <= 0)
{
	vrs_json(array('ok' => true, 'item' => null));
}

vrs_json(array('ok' => true, 'item' => isset($data[(string)$srl]) ? $data[(string)$srl] : null));
