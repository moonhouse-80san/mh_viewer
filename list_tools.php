<?php
/**
 * MH Viewer — 목록 위 도구 줄(검색·북마크) 서버 쪽
 *
 * 위치: modules/board/skins/mh_viewer/list_tools.php
 *   GET ?act=search&mid=게시판ID&q=낱말
 *        이 게시판의 전체 게시글(제목+본문)에서 낱말을 찾는다.
 *        → { ok, q, total_docs, total_hits, capped, items:[
 *              { srl, label, title, cat, chap, status, url,
 *                hits:[ { l:몇째줄, pre, hit, post } ], more:N, matches:N } ] }
 *        · 글은 최신 글부터(게시판 기본 정렬), 비공개(PRIVATE) 글은 최고관리자·게시판 관리자에게만,
 *          비밀(SECRET) 글은 관리자·작성자·비밀번호를 통과한 사람에게만 돌려준다.
 *        · 줄 번호(l)는 뷰어의 "몇째 줄"(js/memo.js buildLineMap·memo.php 와 같은 규칙, 빈 줄 제외,
 *          view_copy 같은 본문 밖 UI 제외)이다. 클라이언트는 이 번호로 그 글의 그 줄(#vrsln<l>)에 바로 간다.
 *   GET ?act=docs&mid=게시판ID&srls=1,2,3
 *        북마크가 가리키는 글들의 표시용 정보(제목·분류·회차·상태·주소)를 돌려준다.
 *        이 게시판(같은 module_srl)의 글이 아니거나 볼 수 없는 비공개 글이면 빠진다.
 *        → { ok, docs: { "<srl>": { title, cat, chap, label, status, url } } }
 *
 * 읽기만 한다(DB를 바꾸지 않는다). 결과는 캐시하지 않는다(no-store).
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();
require __DIR__ . '/vrs_lib.php';

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

function vrs_lt_json($data, $code = 200)
{
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
	exit;
}

/* ------------------------------------------------------------------
   본문 줄 펴기 — js/memo.js buildLineMap / memo.php vrs_memo_line_model 과 같은 규칙.
   텍스트 노드·개행을 그대로 두고 <br>·블록(<p>/<div>/<li> …) 경계를 줄바꿈으로 보고,
   빈 줄은 세지 않는다. view_copy / vrs-memo-skip 안의 글(본문 밖 UI)과 script·style 등은 뺀다.
   ------------------------------------------------------------------ */
function vrs_lt_html_split($content)
{
	$parts = preg_split('/(<!--.*?-->|<[^>]*>)/s', $content, -1, PREG_SPLIT_DELIM_CAPTURE);
	return is_array($parts) ? $parts : array($content);
}

function vrs_lt_flat_decode($raw, &$map)
{
	$dec = '';
	$map = array();
	$n = strlen($raw);
	$i = 0;
	while ($i < $n)
	{
		$map[strlen($dec)] = $i;
		$c = $raw[$i];
		if ($c === '&' && preg_match('/\G&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/', $raw, $m, 0, $i))
		{
			$ent = $m[0];
			$d = html_entity_decode($ent, ENT_QUOTES | ENT_HTML5, 'UTF-8');
			$dec .= ($d === '' || $d === "\xC2\xA0") ? ' ' : $d;
			$i += strlen($ent);
			continue;
		}
		$b = ord($c);
		$len = 1;
		if ($b >= 0xF0) $len = 4;
		elseif ($b >= 0xE0) $len = 3;
		elseif ($b >= 0xC0) $len = 2;
		$ch = substr($raw, $i, $len);
		if ($ch === "\r")
		{
			$i += $len;
			if ($i < $n && $raw[$i] === "\n") $i++;
			$dec .= "\n";
			continue;
		}
		if ($ch === "\xC2\xA0" || $ch === "\t") $ch = ' ';
		$dec .= $ch;
		$i += $len;
	}
	$map[strlen($dec)] = $n;
	return $dec;
}

function vrs_lt_line_model($content)
{
	$parts = vrs_lt_html_split((string)$content);
	$flat = '';
	$skip = array();
	$BLOCK = array('P' => 1, 'DIV' => 1, 'LI' => 1, 'UL' => 1, 'OL' => 1, 'DL' => 1, 'DT' => 1, 'DD' => 1, 'H1' => 1, 'H2' => 1, 'H3' => 1, 'H4' => 1, 'H5' => 1, 'H6' => 1, 'BLOCKQUOTE' => 1, 'PRE' => 1, 'SECTION' => 1, 'ARTICLE' => 1, 'HEADER' => 1, 'FOOTER' => 1, 'ASIDE' => 1, 'TABLE' => 1, 'TBODY' => 1, 'THEAD' => 1, 'TFOOT' => 1, 'TR' => 1, 'TD' => 1, 'TH' => 1, 'FIGURE' => 1, 'FIGCAPTION' => 1, 'HR' => 1, 'ADDRESS' => 1);
	$VOID = array('BR' => 1, 'HR' => 1, 'IMG' => 1, 'INPUT' => 1, 'META' => 1, 'LINK' => 1, 'AREA' => 1, 'BASE' => 1, 'COL' => 1, 'EMBED' => 1, 'SOURCE' => 1, 'TRACK' => 1, 'WBR' => 1);
	$KEEP = array('SCRIPT' => 1, 'STYLE' => 1, 'NOSCRIPT' => 1, 'TEMPLATE' => 1, 'SVG' => 1, 'BUTTON' => 1, 'SELECT' => 1, 'TEXTAREA' => 1);
	$nparts = count($parts);
	for ($i = 0; $i < $nparts; $i++)
	{
		$part = $parts[$i];
		if ($i % 2 === 1)
		{
			if ($part !== '' && strncmp($part, '<!--', 4) !== 0
				&& preg_match('/^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>$/', $part, $m))
			{
				$isClose = ($m[1] === '/');
				$name = strtoupper($m[2]);
				$attrs = $m[3];
				$selfClose = (@substr(rtrim($part), -2) === '/>') || isset($VOID[$name]);
				$ns = count($skip);
				if ($ns > 0)
				{
					$top = $ns - 1;
					if ($isClose && $skip[$top]['tag'] === $name)
					{
						$skip[$top]['depth']--;
						if ($skip[$top]['depth'] <= 0) array_pop($skip);
					}
					elseif (!$isClose && !$selfClose && $skip[$top]['tag'] === $name)
					{
						$skip[$top]['depth']++;
					}
				}
				elseif (!$isClose)
				{
					$isSkip = isset($KEEP[$name]);
					if (!$isSkip && preg_match('/\bclass\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))/i', $attrs, $cm))
					{
						$cls = (isset($cm[1]) && $cm[1] !== '') ? $cm[1] : ((isset($cm[2]) && $cm[2] !== '') ? $cm[2] : (isset($cm[3]) ? $cm[3] : ''));
						if (preg_match('/(^|\s)(view_copy|vrs-memo-skip)(\s|$)/', $cls)) $isSkip = true;
					}
					if ($isSkip)
					{
						if (!$selfClose) $skip[] = array('tag' => $name, 'depth' => 1);
					}
					elseif ($name === 'BR')
					{
						$flat .= "\n";
					}
					elseif (isset($BLOCK[$name]))
					{
						if ($flat !== '' && substr($flat, -1) !== "\n") $flat .= "\n";
					}
				}
				else
				{
					if (count($skip) === 0 && isset($BLOCK[$name]))
					{
						if ($flat !== '' && substr($flat, -1) !== "\n") $flat .= "\n";
					}
				}
			}
			continue;
		}
		if ($part !== '' && count($skip) === 0)
		{
			$map = array();
			$flat .= vrs_lt_flat_decode($part, $map);
		}
	}

	/* 빈 줄을 뺀 줄 번호(1부터)와 줄마다 [시작, 끝, 번호] */
	$ranges = array();
	$n = strlen($flat);
	$lineNo = 0;
	$i = 0;
	while ($i < $n)
	{
		$j = strpos($flat, "\n", $i);
		if ($j === false) $j = $n;
		$seg = str_replace("\xC2\xA0", ' ', substr($flat, $i, $j - $i));
		$norm = preg_replace('/^[\s\p{Z}\x{FEFF}]+|[\s\p{Z}\x{FEFF}]+$/u', '', $seg);
		if ($norm === null) $norm = trim($seg);
		if ($norm !== '')
		{
			$lineNo++;
			$ranges[] = array($i, $j, $lineNo);
		}
		$i = $j + 1;
	}
	return array('flat' => $flat, 'ranges' => $ranges, 'lines' => $lineNo);
}

/* 본문에서 낱말이 있는 줄을 찾는다 — 줄마다 앞뒤 문맥(pre/hit/post)을 잘라 준다 */
function vrs_lt_find_hits($content, $q, $max_hits = 5)
{
	$out = array('hits' => array(), 'matches' => 0);
	if ($content === '' || $q === '') return $out;
	$model = vrs_lt_line_model($content);
	$ql = function_exists('mb_strtolower') ? mb_strtolower($q, 'UTF-8') : strtolower($q);
	$qlen = function_exists('mb_strlen') ? mb_strlen($q, 'UTF-8') : strlen($q);
	$matches = 0;
	foreach ($model['ranges'] as $rg)
	{
		$line = substr($model['flat'], $rg[0], $rg[1] - $rg[0]);
		$plain = trim(preg_replace('/[\s\x{FEFF}]+/u', ' ', $line));
		$pl = function_exists('mb_strtolower') ? mb_strtolower($plain, 'UTF-8') : strtolower($plain);
		$cnt = 0; $off = 0;
		$firstPos = -1;
		while (($p = strpos($pl, $ql, $off)) !== false)
		{
			$cnt++;
			if ($firstPos < 0) $firstPos = $p;
			$off = $p + max(1, strlen($ql));
			if ($cnt >= 20) break;
		}
		if (!$cnt) continue;
		$matches += $cnt;
		if (count($out['hits']) >= $max_hits) continue;
		/* 바이트가 아니라 글자 수로 앞뒤를 자른다(한글 3바이트) */
		$cutBefore = 26; $cutAfter = 34;
		if (function_exists('mb_substr'))
		{
			$posChars = mb_strlen(substr($plain, 0, $firstPos), 'UTF-8');
			$qchars = max(1, (int)mb_strlen($q, 'UTF-8'));
			$total = mb_strlen($plain, 'UTF-8');
			$cs = max(0, $posChars - $cutBefore);
			$ce = min($total, $posChars + $qchars + $cutAfter);
			$pre = ($cs > 0 ? '…' : '') . mb_substr($plain, $cs, $posChars - $cs, 'UTF-8');
			$hit = mb_substr($plain, $posChars, $qchars, 'UTF-8');
			$post = mb_substr($plain, $posChars + $qchars, max(0, $ce - ($posChars + $qchars)), 'UTF-8') . ($ce < $total ? '…' : '');
		}
		else
		{
			$len = strlen($plain);
			$s = max(0, $firstPos - $cutBefore);
			$e = min($len, $firstPos + strlen($ql) + $cutAfter);
			$pre = ($s > 0 ? '…' : '') . substr($plain, $s, $firstPos - $s);
			$hit = substr($plain, $firstPos, strlen($ql));
			$post = substr($plain, $firstPos + strlen($ql), $e - ($firstPos + strlen($ql))) . ($e < $len ? '…' : '');
		}
		$out['hits'][] = array('l' => $rg[2], 'pre' => $pre, 'hit' => $hit, 'post' => $post, 'n' => $cnt);
	}
	$out['matches'] = $matches;
	return $out;
}

/* 제목의 화수 — "9장 · 잠든 화로 : 六. 남겨진 사람들" → "六화" */
function vrs_lt_chap($title)
{
	if ($title === '') return '';
	$parts = preg_split('/[:：]/u', $title);
	$tail = trim((string)end($parts));
	if (preg_match('/^([一二三四五六七八九十]+|[0-9]+)\s*(?:\.|화)/u', $tail, $m)) return $m[1] . '화';
	if (preg_match('/^([一二三四五六七八九十]+|[0-9]+)\s*(?:\.|화)/u', $title, $m)) return $m[1] . '화';
	return '';
}

function vrs_lt_plain_title($doc)
{
	$t = (string)$doc->get('title');
	$t = html_entity_decode(strip_tags($t), ENT_QUOTES, 'UTF-8');
	$t = preg_replace('/\s+/u', ' ', $t);
	return trim((string)$t);
}

function vrs_lt_cat($doc, $category_list)
{
	$csrl = (int)$doc->get('category_srl');
	if ($csrl && isset($category_list[$csrl]))
	{
		$c = trim(html_entity_decode(strip_tags((string)$category_list[$csrl]->title), ENT_QUOTES, 'UTF-8'));
		if ($c !== '') return $c;
	}
	$title = vrs_lt_plain_title($doc);
	if (preg_match('/^([0-9]+장)/u', $title, $m)) return $m[1];
	return '';
}

function vrs_lt_doc_url($doc)
{
	$u = (string)$doc->getPermanentUrl();
	$p = parse_url($u);
	if (!empty($p['path'])) return $p['path'] . (isset($p['query']) && $p['query'] !== '' ? '?' . $p['query'] : '');
	return $u;
}

function vrs_lt_meta($doc, $category_list)
{
	$title = vrs_lt_plain_title($doc);
	$cat = vrs_lt_cat($doc, $category_list);
	$chap = vrs_lt_chap($title);
	$label = trim($cat . ' ' . $chap);
	if ($label === '') $label = $title;
	return array(
		'title' => $title,
		'cat' => $cat,
		'chap' => $chap,
		'label' => $label,
		'status' => (string)$doc->get('status'),
		'url' => vrs_lt_doc_url($doc),
	);
}

/* 이 글을 지금 보는 사람이 볼 수 있는가 — 목록·뷰어와 같은 규칙 */
function vrs_lt_can_see($doc, $is_manager, $member_srl)
{
	$st = (string)$doc->get('status');
	if ($st === 'PRIVATE') return (bool)$is_manager;
	if ($st === 'SECRET')
	{
		if ($is_manager) return true;
		if ($member_srl > 0 && (int)$doc->get('member_srl') === $member_srl) return true;
		return method_exists($doc, 'isAccessible') ? (bool)$doc->isAccessible() : false;
	}
	return $st === 'PUBLIC';
}

/* ------------------------------------------------------------------ 요청 확인 */
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method !== 'GET')
{
	vrs_lt_json(array('ok' => false, 'message' => 'GET 요청만 받습니다.'), 405);
}

$act = isset($_GET['act']) ? (string)$_GET['act'] : '';
$mid = isset($_GET['mid']) ? trim((string)$_GET['mid']) : '';
if (!preg_match('/^[A-Za-z0-9_-]{1,40}$/', $mid))
{
	vrs_lt_json(array('ok' => false, 'message' => '게시판 ID가 올바르지 않습니다.'), 400);
}

$module_info = ModuleModel::getModuleInfoByMid($mid);
if (!$module_info || empty($module_info->module_srl) || (($module_info->module ?? '') !== 'board'))
{
	vrs_lt_json(array('ok' => false, 'message' => '게시판을 찾을 수 없습니다.'), 404);
}
if (($module_info->skin ?? '') !== 'mh_viewer')
{
	vrs_lt_json(array('ok' => false, 'message' => '이 스킨을 쓰는 게시판이 아닙니다.'), 400);
}

$module_srl = (int)$module_info->module_srl;
$logged_info = Context::get('logged_info');
$member_srl = (!empty($logged_info->member_srl)) ? (int)$logged_info->member_srl : 0;
$is_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
$grant = ModuleModel::getGrant($module_info, $logged_info);
$is_manager = $is_admin || !empty($grant->manager);
if (empty($grant->view) && !$is_manager)
{
	vrs_lt_json(array('ok' => false, 'message' => '이 게시판을 볼 권한이 없습니다.'), 403);
}
$allowed_status = $is_manager ? array('PUBLIC', 'SECRET', 'PRIVATE') : array('PUBLIC', 'SECRET');

$category_list = DocumentModel::getCategoryList($module_srl);
if (!is_array($category_list)) $category_list = array();

/* ------------------------------------------------------------------ 검색 */
if ($act === 'search')
{
	$q = isset($_GET['q']) ? (string)$_GET['q'] : '';
	$q = preg_replace('/[\x00-\x1f\x7f]+/u', ' ', $q);
	$q = trim((string)preg_replace('/\s+/u', ' ', $q));
	$ql = function_exists('mb_strlen') ? mb_strlen($q, 'UTF-8') : strlen($q);
	if ($ql < 1 || $ql > 60)
	{
		vrs_lt_json(array('ok' => false, 'message' => '찾을 낱말을 1~60자로 적어 주세요.'), 400);
	}

	$sort_idx = !empty($module_info->order_target) ? (string)$module_info->order_target : 'list_order';
	if (!in_array($sort_idx, array('list_order', 'last_update'), true)) $sort_idx = 'list_order';
	$order_type = (!empty($module_info->order_type) && strtolower((string)$module_info->order_type) === 'desc') ? 'desc' : 'asc';

	$per_page = 30;
	$max_docs = 90;
	$capped = false;
	$docs = array();
	$page = 1;
	while (count($docs) < $max_docs && $page <= 4)
	{
		$args = new stdClass();
		$args->module_srl = $module_srl;
		$args->search_target = 'title_content';
		$args->search_keyword = $q;
		$args->statusList = $allowed_status;
		$args->list_count = $per_page;
		$args->page_count = 1;
		$args->page = $page;
		$args->sort_index = $sort_idx;
		$args->order_type = $order_type;
		$args->isExtraVars = false;
		$out = DocumentModel::getDocumentList($args, false, false);
		if (!$out->toBool() || !is_array($out->data) || !count($out->data)) break;
		foreach ($out->data as $d)
		{
			$docs[] = $d;
			if (count($docs) >= $max_docs) { $capped = true; break; }
		}
		if (count($out->data) < $per_page) break;
		if (!empty($out->total_page) && $page >= (int)$out->total_page) break;
		$page++;
	}

	$items = array();
	$total_hits = 0;
	$shown = 0;
	foreach ($docs as $d)
	{
		$srl = (int)$d->document_srl;
		/* 본문(content)까지 있는 온전한 글 개체 — 목록 캐시에 없는 열을 읽으므로 새로 만든다 */
		$full = new DocumentItem($srl, false, false);
		if (!$full->isExists()) continue;
		if ((int)$full->get('module_srl') !== $module_srl) continue;
		if (!vrs_lt_can_see($full, $is_manager, $member_srl)) continue;

		$found = vrs_lt_find_hits((string)$full->get('content'), $q, 5);
		$title_match = (function_exists('mb_stripos') ? mb_stripos(vrs_lt_plain_title($full), $q) : stripos(vrs_lt_plain_title($full), $q)) !== false;
		$matches = (int)$found['matches'];
		$total_hits += $matches;
		if ($shown >= 40)
		{
			$capped = true;
			continue;
		}
		if (!$title_match && $matches < 1) continue;	/* 화면 검색으로 걸러진 것(예: 엔티티 차이)은 뺀다 */
		$meta = vrs_lt_meta($full, $category_list);
		$items[] = array(
			'srl' => $srl,
			'label' => $meta['label'],
			'title' => $meta['title'],
			'cat' => $meta['cat'],
			'chap' => $meta['chap'],
			'status' => $meta['status'],
			'url' => $meta['url'],
			'matches' => $matches,
			'more' => max(0, $matches - count($found['hits'])),
			'hits' => $found['hits'],
		);
		$shown++;
	}

	vrs_lt_json(array(
		'ok' => true,
		'q' => $q,
		'total_docs' => count($items),
		'total_hits' => $total_hits,
		'capped' => $capped,
		'items' => $items,
	));
}

/* ------------------------------------------------------------------ 북마크가 가리키는 글 정보 */
if ($act === 'docs')
{
	$raw = isset($_GET['srls']) ? (string)$_GET['srls'] : '';
	$srls = array();
	foreach (explode(',', $raw) as $x)
	{
		$x = (int)trim($x);
		if ($x > 0 && !in_array($x, $srls, true)) $srls[] = $x;
		if (count($srls) >= 100) break;
	}
	$docs_out = array();
	foreach ($srls as $srl)
	{
		$full = new DocumentItem($srl, false, false);
		if (!$full->isExists()) continue;
		if ((int)$full->get('module_srl') !== $module_srl) continue;
		if (!vrs_lt_can_see($full, $is_manager, $member_srl)) continue;
		$meta = vrs_lt_meta($full, $category_list);
		$docs_out[(string)$srl] = $meta;
	}
	vrs_lt_json(array('ok' => true, 'docs' => (object)$docs_out));
}

vrs_lt_json(array('ok' => false, 'message' => '알 수 없는 요청입니다.'), 400);
