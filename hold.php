<?php
/**
 * MH Viewer — 관리자 전용(비공개)으로 되돌리기
 *
 * 위치: modules/board/skins/mh_viewer/hold.php
 *   POST (JSON 본문) { "srl": 문서번호 }
 *
 * 라이믹스 2.1.43 코어(procBoardInsertDocument)는 글을 저장할 때 게시 상태를
 * PUBLIC 또는 SECRET 으로 덮어쓴다. 그래서 스킨은 글쓰기 화면에서 '관리자 전용'을
 * 고른 저장을, 저장이 끝난 뒤 이 파일로 상태만 PRIVATE 로 바꾼다.
 * 공개 전환(PRIVATE → PUBLIC)은 release.php 가 맡는다.
 *
 * 안전장치
 *   - 최고관리자 또는 그 게시판 관리자만, 그리고 그 글의 작성자이거나 최고관리자일 때만
 *   - 방금 저장한 글만 (regdate/last_update 가 15분 이내)
 *   - 임시저장(TEMP) 글은 거부
 *   - 바꾼 뒤 DB 에서 다시 읽어 PRIVATE 인지 확인하고 답한다
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

function vrs_hold_json($data, $code = 200)
{
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST')
{
	vrs_hold_json(array('ok' => false, 'message' => 'POST 요청만 받습니다.'), 405);
}

$logged_info = Context::get('logged_info');
if (!$logged_info || empty($logged_info->member_srl))
{
	vrs_hold_json(array('ok' => false, 'message' => '로그인이 필요합니다.'), 401);
}

if (!Rhymix\Framework\Security::checkCSRF())
{
	vrs_hold_json(array('ok' => false, 'message' => '요청을 확인할 수 없습니다.'), 403);
}

$body = file_get_contents('php://input');
$input = json_decode($body, true);
if (!is_array($input))
{
	$input = $_POST;
}
$srl = (int)($input['srl'] ?? 0);
$mid = isset($input['mid']) ? preg_replace('/[^a-zA-Z0-9_]/', '', (string)$input['mid']) : '';

/* 글 번호 없이 게시판 id 만 왔을 때: 그 게시판에 로그인한 사람이 방금 저장한 글을 찾는다.
   (저장 뒤 목록 화면으로 돌아오는 경우를 위해) */
if ($srl <= 0)
{
	if ($mid === '')
	{
		vrs_hold_json(array('ok' => false, 'message' => '문서번호가 없습니다.'), 400);
	}
	$mid_info = ModuleModel::getModuleInfoByMid($mid);
	if (!$mid_info || empty($mid_info->module_srl))
	{
		vrs_hold_json(array('ok' => false, 'message' => '게시판을 찾을 수 없습니다.'), 404);
	}
	$mid_grant = ModuleModel::getGrant($mid_info, $logged_info);
	$mid_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
	if (!$mid_admin && empty($mid_grant->manager))
	{
		vrs_hold_json(array('ok' => false, 'message' => '이 게시판의 관리자만 쓸 수 있습니다.'), 403);
	}
	$recent_args = new stdClass();
	$recent_args->module_srl = (int)$mid_info->module_srl;
	$recent_args->list_count = 10;
	$recent_args->page = 1;
	$recent_args->sort_index = 'list_order';
	$recent_args->order_type = 'desc';
	$recent_args->statusList = array('PUBLIC', 'SECRET');
	$recent_args->isExtraVars = false;
	$recent_out = DocumentModel::getDocumentList($recent_args, false, false);
	$recent_list = ($recent_out->toBool() && is_array($recent_out->data)) ? $recent_out->data : array();
	$limit = date('YmdHis', time() - 900);
	foreach ($recent_list as $recent_doc)
	{
		$recent_stamp = max((string)$recent_doc->get('regdate'), (string)$recent_doc->get('last_update'));
		if ($recent_stamp < $limit)
		{
			continue;
		}
		if (!$mid_admin && abs((int)$recent_doc->get('member_srl')) !== (int)$logged_info->member_srl)
		{
			continue;
		}
		$srl = (int)$recent_doc->document_srl;
		break;
	}
	if ($srl <= 0)
	{
		vrs_hold_json(array('ok' => false, 'message' => '방금 저장한 글을 찾지 못했습니다. 글 수정 화면에서 다시 저장해 주세요.'), 404);
	}
}

$oDocument = DocumentModel::getDocument($srl, false, true, false);
if (!$oDocument->isExists())
{
	vrs_hold_json(array('ok' => false, 'message' => '글을 찾을 수 없습니다.'), 404);
}

/* 권한: 최고관리자이거나, 그 글이 있는 게시판의 관리자 */
$module_info = ModuleModel::getModuleInfoByModuleSrl((int)$oDocument->get('module_srl'));
if (!$module_info || empty($module_info->module_srl))
{
	vrs_hold_json(array('ok' => false, 'message' => '게시판 정보를 찾을 수 없습니다.'), 404);
}

$is_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
$grant = ModuleModel::getGrant($module_info, $logged_info);
if (!$is_admin && empty($grant->manager))
{
	vrs_hold_json(array('ok' => false, 'message' => '이 글을 관리자 전용으로 바꿀 권한이 없습니다.'), 403);
}

/* 남의 글을 건드리지 않도록: 작성자 본인이거나 최고관리자 */
$author_srl = abs((int)$oDocument->get('member_srl'));
if (!$is_admin && $author_srl !== (int)$logged_info->member_srl)
{
	vrs_hold_json(array('ok' => false, 'message' => '내가 쓴 글만 관리자 전용으로 바꿀 수 있습니다.'), 403);
}

$status = (string)$oDocument->get('status');
if ($status === 'PRIVATE')
{
	vrs_hold_json(array('ok' => true, 'message' => '이미 관리자 전용 글입니다.', 'status' => 'PRIVATE'));
}
if ($status === 'TEMP')
{
	/* 임시저장 글은 편집 화면에서 게시해야 한다 (2026-12-14 사고 이후 규칙) */
	vrs_hold_json(array('ok' => false, 'message' => '임시저장 글은 글 수정 화면에서 게시한 뒤 관리자 전용으로 바꿔 주세요.'), 409);
}

/* 방금 저장한 글만: 엉뚱한 글을 감추지 않도록 최근 15분으로 제한한다 */
$stamp = max((string)$oDocument->get('regdate'), (string)$oDocument->get('last_update'));
if ($stamp !== '' && $stamp < date('YmdHis', time() - 900))
{
	vrs_hold_json(array('ok' => false, 'message' => '방금 저장한 글만 바로 관리자 전용으로 바꿀 수 있습니다. 글 수정 화면에서 다시 저장해 주세요.'), 409);
}

/* 라이믹스 2.1.43의 documents 테이블에는 is_secret 컬럼이 없다(status 만 존재).
   코어의 document.updateDocumentStatus 쿼리는 is_secret 조건을 참조해 실패하므로,
   DB 클래스로 status 컬럼만 직접 갱신한다. */
$oDB = Rhymix\Framework\DB::getInstance();
$updated = false;
try
{
	$stmt = $oDB->query('UPDATE documents SET status = ? WHERE document_srl = ?', 'PRIVATE', $srl);
	$updated = !empty($stmt);
}
catch (\Throwable $e)
{
	$updated = false;
}

if (!$updated)
{
	vrs_hold_json(array('ok' => false, 'message' => '상태를 바꾸지 못했습니다.'), 500);
}

/* 정말 바뀌었는지 DB에서 다시 읽어 확인한다 (캐시를 거치지 않는다) */
$check = executeQuery('document.getDocument', array('document_srl' => $srl));
$new_status = (isset($check->data->status) && $check->data->status) ? $check->data->status : '';
if ($new_status !== 'PRIVATE')
{
	vrs_hold_json(array('ok' => false, 'message' => '상태가 비공개로 바뀌지 않았습니다. 글 수정 화면에서 다시 저장해 주세요.'), 500);
}

/* 문서 캐시 정리 (라이믹스 코어가 쓰는 키와 같은 방식) */
try
{
	Rhymix\Framework\Cache::delete('document_item:' . getNumberingPath($srl) . $srl);
	Rhymix\Framework\Cache::delete('seo:document_images:' . $srl);
	Rhymix\Framework\Cache::delete('site_and_module:document_srl:' . $srl);
}
catch (Exception $e)
{
	/* 캐시 정리는 실패해도 저장 자체는 유효하다 */
}

vrs_hold_json(array(
	'ok' => true,
	'message' => '관리자 전용(비공개)으로 저장했습니다.',
	'document_srl' => $srl,
	'status' => 'PRIVATE',
	'url' => $oDocument->getPermanentUrl(),
));
