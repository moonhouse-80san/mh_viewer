<?php
/**
 * MH Viewer — 관리자 전용 글 한 번에 배포
 *
 * 위치: modules/board/skins/mh_viewer/release.php
 *   POST (JSON 본문) { "srl": 문서번호 }
 *
 * 관리자 전용 글(게시 상태 PRIVATE 등)의 상태만 PUBLIC 으로 바꾼다.
 * 제목·본문·확장변수·첨부는 건드리지 않으므로 글 수정 화면을 거치지 않고도
 * 안전하게 배포할 수 있다. 되돌리기(공개 → 비공개)는 하지 않는다.
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

function vrs_release_json($data, $code = 200)
{
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST')
{
	vrs_release_json(array('ok' => false, 'message' => 'POST 요청만 받습니다.'), 405);
}

$logged_info = Context::get('logged_info');
if (!$logged_info || empty($logged_info->member_srl))
{
	vrs_release_json(array('ok' => false, 'message' => '로그인이 필요합니다.'), 401);
}

if (!Rhymix\Framework\Security::checkCSRF())
{
	vrs_release_json(array('ok' => false, 'message' => '요청을 확인할 수 없습니다.'), 403);
}

$body = file_get_contents('php://input');
$input = json_decode($body, true);
$srl = is_array($input) ? (int)($input['srl'] ?? 0) : (int)($_POST['srl'] ?? 0);
if ($srl <= 0)
{
	vrs_release_json(array('ok' => false, 'message' => '문서번호가 없습니다.'), 400);
}

$oDocument = DocumentModel::getDocument($srl, false, true, false);
if (!$oDocument->isExists())
{
	vrs_release_json(array('ok' => false, 'message' => '글을 찾을 수 없습니다.'), 404);
}

/* 권한: 최고관리자이거나, 그 글이 있는 게시판의 관리자 */
$module_info = ModuleModel::getModuleInfoByModuleSrl((int)$oDocument->get('module_srl'));
if (!$module_info || empty($module_info->module_srl))
{
	vrs_release_json(array('ok' => false, 'message' => '게시판 정보를 찾을 수 없습니다.'), 404);
}

$is_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
$grant = ModuleModel::getGrant($module_info, $logged_info);
if (!$is_admin && empty($grant->manager))
{
	vrs_release_json(array('ok' => false, 'message' => '이 글을 배포할 권한이 없습니다.'), 403);
}

$status = (string)$oDocument->get('status');
if ($status === 'PUBLIC' || $status === 'SECRET')
{
	vrs_release_json(array('ok' => true, 'message' => '이미 공개된 글입니다.', 'status' => $status));
}
if ($status === 'TEMP')
{
	/* 임시저장 글은 포인트·통계 처리가 따로 있어 글 수정 화면에서 게시해야 한다 */
	vrs_release_json(array('ok' => false, 'message' => '임시저장 글은 글 수정 화면에서 게시해 주세요.'), 409);
}

/* 라이믹스 2.1.43의 documents 테이블에는 is_secret 컬럼이 없다(status 만 존재).
   코어의 document.updateDocumentStatus 쿼리는 is_secret 조건을 참조해 실패하므로,
   DB 클래스로 status 컬럼만 직접 갱신한다. */
$oDB = Rhymix\Framework\DB::getInstance();
$updated = false;
try
{
	$stmt = $oDB->query('UPDATE documents SET status = ? WHERE document_srl = ?', 'PUBLIC', $srl);
	$updated = !empty($stmt);
}
catch (\Throwable $e)
{
	$updated = false;
}

if (!$updated)
{
	vrs_release_json(array('ok' => false, 'message' => '상태를 바꾸지 못했습니다.'), 500);
}

/* 정말 바뀌었는지 DB에서 다시 읽어 확인한다 (캐시를 거치지 않는다) */
$check = executeQuery('document.getDocument', array('document_srl' => $srl));
$new_status = (isset($check->data->status) && $check->data->status) ? $check->data->status : '';
if ($new_status !== 'PUBLIC')
{
	vrs_release_json(array('ok' => false, 'message' => '상태가 공개로 바뀌지 않았습니다. 글 수정 화면에서 게시 상태를 공개로 저장해 주세요.'), 500);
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
	/* 캐시 정리는 실패해도 배포 자체는 유효하다 */
}

vrs_release_json(array(
	'ok' => true,
	'message' => '배포했습니다.',
	'document_srl' => $srl,
	'status' => 'PUBLIC',
	'url' => $oDocument->getPermanentUrl(),
));
