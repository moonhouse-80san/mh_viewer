<?php
/**
 * MH Viewer — 회원별 이어 읽기 위치·북마크 저장소
 *
 * 위치: modules/board/skins/mh_viewer/resume.php
 *   GET  ?act=one&srl=문서번호      : 그 글의 저장 위치 하나
 *   GET  ?act=board&mid=게시판ID    : 저장된 위치 전부
 *   GET  ?act=bm                    : 내 북마크 { u: 수정시각, items: [...] }
 *   POST (JSON 본문)                : 위치 저장  { "srl":1, "p":12, "t":340, "r":0.34 }
 *   POST {"action":"bm","u":시각,"items":[...]} : 북마크 목록 통째로 저장
 *
 * 비회원은 브라우저(localStorage)에만 저장하므로 이 파일은 회원 것만 다룬다.
 * DB 스키마를 건드리지 않도록 files/vrs_readpos/ 아래 JSON 파일에 둔다.
 * 파일 이름은 추측할 수 없는 해시이고, 폴더는 웹에서 읽히지 않게 막는다(v0.3.0).
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();
require __DIR__ . '/vrs_lib.php';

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

/** 회원 파일 경로. 예전 이름(<회원번호>.json)이 있으면 새 이름으로 옮긴다 */
function vrs_file($dir, $kind, $member_srl)
{
	$file = $dir . '/' . vrs_hash_name($kind, $member_srl) . '.json';
	if ($kind === 'pos' && !is_file($file))
	{
		$legacy = $dir . '/' . $member_srl . '.json';
		if (is_file($legacy))
		{
			@rename($legacy, $file);
		}
	}
	return $file;
}

function vrs_read($file)
{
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

function vrs_write($dir, $file, $data)
{
	if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir))
	{
		return false;
	}
	vrs_ensure_deny($dir);
	$tmp = $file . '.' . getmypid() . '.tmp';
	if (@file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE)) === false)
	{
		return false;
	}
	return @rename($tmp, $file);
}

/** 북마크 한 개를 검사해 깨끗한 값만 돌려준다 (잘못되면 null) */
function vrs_clean_bm($it)
{
	if (!is_array($it))
	{
		return null;
	}
	$id = isset($it['id']) ? (string)$it['id'] : '';
	$srl = (int)($it['srl'] ?? 0);
	$p = (int)($it['p'] ?? -1);
	$url = isset($it['url']) ? (string)$it['url'] : '';
	if (!preg_match('/^[A-Za-z0-9_\-]{1,40}$/', $id) || $srl <= 0 || $p < 0 || $p > 100000)
	{
		return null;
	}
	if ($url === '' || $url[0] !== '/' || substr($url, 0, 2) === '//' || preg_match('/[\x00-\x1f\\\\]/', $url) || strlen($url) > 300)
	{
		return null;
	}
	return array(
		'id' => $id,
		'srl' => $srl,
		'p' => $p,
		't' => mb_substr(trim((string)($it['t'] ?? '')), 0, 120),
		's' => mb_substr(trim((string)($it['s'] ?? '')), 0, 80),
		'url' => $url,
		'at' => (int)($it['at'] ?? 0),
	);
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

	/* 북마크 목록 저장 */
	if (($input['action'] ?? '') === 'bm')
	{
		$list = array();
		$seen = array();
		foreach (is_array($input['items'] ?? null) ? $input['items'] : array() as $it)
		{
			$clean = vrs_clean_bm($it);
			if ($clean && !isset($seen[$clean['id']]))
			{
				$seen[$clean['id']] = 1;
				$list[] = $clean;
			}
			if (count($list) >= 200)
			{
				break;
			}
		}
		$stored = array('u' => time(), 'items' => $list);
		$bm_file = vrs_file($dir, 'bm', $member_srl);
		$ok = vrs_with_lock($bm_file, function () use ($dir, $bm_file, $stored) {
			return vrs_write($dir, $bm_file, $stored);
		});
		if (!$ok)
		{
			vrs_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
		}
		vrs_json(array('ok' => true, 'bm' => $stored));
	}

	/* 읽은 위치 저장 */
	$srl = (int)($input['srl'] ?? 0);
	$p = (int)($input['p'] ?? 0);
	$t = (int)($input['t'] ?? 0);
	$r = (float)($input['r'] ?? 0);

	if ($srl <= 0 || $p < 0 || $p > 100000 || $t < 0 || $t > 100000)
	{
		vrs_json(array('ok' => false, 'message' => '값이 올바르지 않습니다.'), 400);
	}
	$r = max(0, min(1, $r));

	/* 같은 글·같은 위치가 2초 안에 또 오면 건너뛴다 (다른 위치는 마지막 저장을 버리지 않는다) */
	$now = time();
	$sig = $srl . ':' . $p;
	if (!empty($_SESSION['vrs_last_sig']) && $_SESSION['vrs_last_sig'] === $sig
		&& !empty($_SESSION['vrs_last_save']) && $now - (int)$_SESSION['vrs_last_save'] < 2)
	{
		vrs_json(array('ok' => true, 'skipped' => true));
	}

	$oDocument = DocumentModel::getDocument($srl, false, false, false);
	if (!$oDocument->isExists())
	{
		vrs_json(array('ok' => false, 'message' => '글이 없습니다.'), 404);
	}

	$pos_file = vrs_file($dir, 'pos', $member_srl);
	$ok = vrs_with_lock($pos_file, function () use ($dir, $pos_file, $srl, $p, $t, $r, $now) {
		$data = vrs_read($pos_file);
		$data[(string)$srl] = array('p' => $p, 't' => $t, 'r' => round($r, 3), 'u' => $now);
		/* 오래된 것부터 정리해 한 회원당 400편까지만 남긴다 */
		if (count($data) > 400)
		{
			uasort($data, function ($a, $b) {
				return (int)($b['u'] ?? 0) - (int)($a['u'] ?? 0);
			});
			$data = array_slice($data, 0, 400, true);
		}
		return vrs_write($dir, $pos_file, $data);
	});
	if (!$ok)
	{
		vrs_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
	}
	$_SESSION['vrs_last_save'] = $now;
	$_SESSION['vrs_last_sig'] = $sig;
	vrs_json(array('ok' => true));
}

/* ------------------------------------------------------------------ 읽기 */
if (!$member_srl)
{
	/* 비회원은 브라우저 저장소만 쓴다 */
	vrs_json(array('ok' => true, 'items' => (object)array(), 'item' => null, 'bm' => array('u' => 0, 'items' => array())));
}

if ($act === 'bm')
{
	$bm = vrs_read(vrs_file($dir, 'bm', $member_srl));
	vrs_json(array('ok' => true, 'bm' => array(
		'u' => (int)($bm['u'] ?? 0),
		'items' => is_array($bm['items'] ?? null) ? $bm['items'] : array(),
	)));
}

$data = vrs_read(vrs_file($dir, 'pos', $member_srl));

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
