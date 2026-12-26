<?php
/**
 * MH Viewer — 관리자 전용 메모판 (글마다 서버 저장)
 *
 * 위치: modules/board/skins/mh_viewer/memo.php
 *   GET  ?srl=문서번호                  : 그 글의 메모  { ok, srl, updated, items:[{id,loc,t,edit,at}] }
 *   POST (JSON 본문) { srl, items:[...] } : 검증·저장 후 저장된 items 반환
 *   POST { action:"check", srl, items:[{id,t,edit}] }
 *        : 게시글 본문 HTML 의 텍스트 노드에서 원문 t 가 몇 곳 일치하는지 센다 (본문은 바꾸지 않는다)
 *          텍스트 노드 하나에서 0곳이고 원문에 줄바꿈이 있으면 <br>·문단 경계를 가로지르는 여러 줄 매칭도 센다(v0.2.37)
 *          원문에 줄바꿈이 없으면 <br>·문단 경계에서 줄바꿈만 빠진 원문으로 보고 이어 붙여 찾는다(v0.2.39)
 *          → { ok, srl, results:[{id,t,edit,count,status(single|multi|not_found|invalid)}] }
 *   POST { action:"apply", srl, items:[{id,t,edit,only_line?,only_index?}], allow_all:true|false }
 *        : count 1 → 그 1곳 치환 · count>1 → allow_all 이 true 일 때만 모두 치환
 *          v1.1.1: edit 이 빈 문자열이면 원문을 지운다(빈 문자열로 치환).
 *          v1.1.1: only_line(또는 only_index) 이 오면 여러 곳 중 그 한 곳만 바꾼다 —
 *                  only_line 은 그 줄과 같은 줄의 일치(없으면 가장 가까운 줄)를 고른다.
 *          실제로 바뀐 게 있으면 원본을 files/vrs_memo/backups/<srl>-<Ymd-His>.html 에 백업하고,
 *          되돌리기(undo)용 직전 스냅샷(files/vrs_memo/<해시>.prev.html)을 남긴 뒤
 *          documents 테이블의 content (와 last_update)만 바꾼다(다른 열은 건드리지 않는다)
 *          → { ok, srl, changed, results:[{id,t,edit,count,replaced,status,line?}], backup, sha1_before, sha1_after }
 *   POST { action:"undo", srl }                      : v1.1.1 직전 수정 스냅샷(적용 직전 본문)으로 되돌린다
 *   POST { action:"restore", srl, name }             : v1.1.1 백업 파일 하나의 본문으로 되돌린다(지금 본문은 백업에 남김)
 *   check 결과에는 항목마다 lines:[몇째 줄, …] 가 붙는다(v1.1.1). GET 응답에는 can_undo·undo_at 이 붙는다.
 *
 * 항목: id · loc(위치: 회차명 + 몇째 줄, 최대 300자) · t(원문, 최대 10,000자)
 *       · edit(수정글, 최대 10,000자) · at(시각, unix) · del(0|1, v1.1.1 — 수정글을 비워 원문을 지우는 항목)
 * v0.2.31 형식(loc·edit 없는 항목)도 그대로 읽어 빈 문자열로 채운다.
 *
 * 최고관리자 또는 그 글이 있는 게시판의 관리자만 읽고 쓸 수 있다(아니면 401/403).
 * DB 스키마를 건드리지 않도록 files/vrs_memo/<해시>.json 에 둔다(v0.3.0: 예전 <문서번호>.json 은 처음 열 때 옮긴다).
 * 같은 폴더의 .htaccess 로 웹에서 곧바로 읽히지 않게 막는다.
 *
 * v0.3.0 추가
 *   POST { action:"backups", srl }                     : 이 글의 백업 목록 { items:[{name,at,size}], total_size }
 *   POST { action:"backup_delete", srl, name }         : 백업 하나 삭제
 *   POST { action:"backup_clear", srl }                : 이 글의 백업 전부 삭제
 *   POST { action:"backup_prune", srl, keep }          : 최근 keep 개만 남기고 삭제
 *   POST { action:"backup_purge", srl, days }          : (최고관리자) 모든 글의 days 일 지난 백업 삭제
 *   apply 는 check 때 받은 sha1 을 함께 보내야 하며, 그 사이 본문이 바뀌었으면 409 로 멈춘다.
 *   apply 에 성공하면 이 글의 백업은 최근 30개만 남긴다.
 *
 * v1.1.2 추가 — 게시판 공통 노트(글 하나가 아니라 게시판 하나에 붙는 자유 노트)
 *   POST { action:"notes_get", srl }                       : 그 글이 있는 게시판의 노트
 *        → { ok, srl, module_srl, updated, next_no, notes:[{id,no,title,body,at,updated}] }
 *   POST { action:"notes_save", srl, notes:[...], next_no? } : 검증·정리 후 저장하고 저장된 notes·next_no 반환
 *   클라이언트가 보낸 module_srl 은 쓰지 않고 srl 로 조회한 문서의 실제 module_srl 을 쓴다.
 *   v1.2.9: 목록 화면처럼 글 번호가 없으면(srl 0) notes_get·notes_save 만 module_srl 로 받는다 —
 *          게시판이 있는지와 최고관리자·그 게시판 관리자 권한을 확인한 뒤 그 게시판 노트를 읽고 쓴다.
 *   파일: files/vrs_memo/notes_<해시>.json (DB 스키마 변경 없음, 기존 .htaccess 로 웹 차단)
 *   no(번호): 양의 정수면 유지하고, 없거나 잘못됐거나 겹치면 next_no 이상의 빈 번호를 차례로 준다.
 *   next_no 는 줄어들지 않는다 — 노트를 지워도 그 번호를 다시 쓰지 않는다.
 */

require dirname(__DIR__, 4) . '/common/autoload.php';
Context::init();
require __DIR__ . '/vrs_lib.php';

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');

function vrs_memo_json($data, $code = 200)
{
	http_response_code($code);
	echo json_encode($data, JSON_UNESCAPED_UNICODE);
	exit;
}

function vrs_memo_dir()
{
	return RX_BASEDIR . 'files/vrs_memo';
}

/* 항목 하나가 가질 수 있는 최대 길이(문자) */
define('VRS_MEMO_MAX_ITEMS', 100);
define('VRS_MEMO_MAX_CHARS', 10000);
define('VRS_MEMO_MAX_LOC', 300);

function vrs_memo_cut($s, $max)
{
	if (!is_string($s))
	{
		return '';
	}
	if (function_exists('mb_substr'))
	{
		return mb_substr($s, 0, $max, 'UTF-8');
	}
	return substr($s, 0, $max);
}

function vrs_memo_clean_items($items_in)
{
	$out = array();
	$now = time();
	$seen = array();
	foreach ($items_in as $it)
	{
		if (!is_array($it))
		{
			continue;
		}
		$t = (isset($it['t']) && is_string($it['t'])) ? vrs_memo_cut($it['t'], VRS_MEMO_MAX_CHARS) : '';
		$edit = (isset($it['edit']) && is_string($it['edit'])) ? vrs_memo_cut($it['edit'], VRS_MEMO_MAX_CHARS) : '';
		$loc = (isset($it['loc']) && is_string($it['loc'])) ? trim(vrs_memo_cut($it['loc'], VRS_MEMO_MAX_LOC)) : '';
		$id = (isset($it['id']) && is_string($it['id'])) ? preg_replace('/[^a-zA-Z0-9_-]/', '', $it['id']) : '';
		$id = substr($id, 0, 40);
		if ($id === '' || isset($seen[$id]))
		{
			$id = 'm' . base_convert((string)$now, 10, 36) . bin2hex(random_bytes(3));
		}
		$seen[$id] = true;
		$at = (isset($it['at']) && is_numeric($it['at']) && (int)$it['at'] > 0) ? (int)$it['at'] : $now;
		$out[] = array('id' => $id, 'loc' => $loc, 't' => $t, 'edit' => $edit, 'at' => $at, 'del' => (!empty($it['del'])) ? 1 : 0);
	}
	return $out;
}

/* ------------------------------------------------------------------ 게시글 본문 반영 도우미 (v0.2.34)
 * HTML 을 태그(홀수 조각)·텍스트 노드(짝수 조각)로 나눠, 태그 이름·속성은 건드리지 않고
 * 텍스트 노드에서만 원문을 찾는다. 텍스트 노드 안의 HTML 엔티티(&quot; &amp; &nbsp; …)와
 * 줄바꿈은 화면에 보이는 글자로 펴서 비교하고, 실제 치환은 원문 HTML 의 해당 구간만 바꾼다.
 * <script>·<style> 안 텍스트와 <!--주석--> 은 제외한다. */

function vrs_memo_html_split($content)
{
	$parts = preg_split('/(<!--.*?-->|<[^>]*>)/s', $content, -1, PREG_SPLIT_DELIM_CAPTURE);
	return is_array($parts) ? $parts : array($content);
}

function vrs_memo_html_tag_skip($tag, &$skip)
{
	if (preg_match('/^<\s*(\/?)\s*(script|style)\b/i', $tag, $m))
	{
		if ($m[1] === '/')
		{
			if ($skip > 0) $skip--;
		}
		else
		{
			$skip++;
		}
	}
}

/* 텍스트 노드 하나를 화면에 보이는 글자로 편다. 엔티티·nbsp·줄바꿈은 화면처럼 바꾸고,
   편 문자열의 글자 경계마다 원문에서의 바이트 위치(map)를 남긴다. */
function vrs_memo_html_decode($raw, &$map)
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
		if ($ch === "\xC2\xA0" || $ch === "\n" || $ch === "\r" || $ch === "\t") $ch = ' ';
		$dec .= $ch;
		$i += $len;
	}
	$map[strlen($dec)] = $n;
	return $dec;
}

/* 텍스트 노드 하나에서 원문이 몇 번 나오는지 */
function vrs_memo_text_count($raw, $needle)
{
	if ($raw === '' || $needle === '') return 0;
	$map = array();
	return substr_count(vrs_memo_html_decode($raw, $map), $needle);
}

/* 텍스트 노드 하나에서 원문을 수정글 HTML 로 바꾼다 (앞에서부터 겹치지 않게 모두) */
function vrs_memo_text_replace($raw, $needle, $repl, &$count)
{
	$count = 0;
	if ($raw === '' || $needle === '') return $raw;
	$map = array();
	$dec = vrs_memo_html_decode($raw, $map);
	$nlen = strlen($needle);
	$dlen = strlen($dec);
	$pos = 0;
	$cut = 0;
	$out = '';
	while ($pos < $dlen && ($p = strpos($dec, $needle, $pos)) !== false)
	{
		$end = $p + $nlen;
		if (!isset($map[$p], $map[$end]))
		{
			$pos = $end;
			continue;
		}
		$rs = $map[$p];
		$re = $map[$end];
		if ($rs < $cut)
		{
			$pos = $end;
			continue;
		}
		$out .= substr($raw, $cut, $rs - $cut) . $repl;
		$cut = $re;
		$count++;
		$pos = $end;
	}
	if ($count === 0) return $raw;
	return $out . substr($raw, $cut);
}

/* ------------------------------------------------------------------ 여러 줄 원문 매칭 (v0.2.37)
 * 게시글 본문은 <br />·문단 경계로 줄이 나뉘어 있어, 여러 줄 원문은 텍스트 노드 하나 안에서
 * 찾지 못한다(1단계). 1단계가 0곳이고 원문에 줄바꿈이 있을 때만, 줄과 줄 사이의 허용된
 * 줄바꿈 구분자(<br />, </p><p>, </div><div>, 빈 문단 <p>&nbsp;</p>)를 세어 가며 여러 텍스트 노드에
 * 걸쳐 찾는다. 줄바꿈 외의 태그(span 등)를 가로지르거나 블록 태그 균형이 맞지 않으면 찾지 않는다(0곳).
 * 치환은 원문 첫 줄 시작부터 마지막 줄 끝까지의 구간만 바꾸므로(수정글은 줄바꿈만 <br> 로 펴진
 * 텍스트) 바깥 태그는 그대로 남고 태그 균형도 유지된다. */

/* 본문 안 <p>·<div> 열림/닫힘 수 (치환 전후 균형 확인용) */
function vrs_memo_block_counts($content)
{
	$parts = vrs_memo_html_split($content);
	$open = 0;
	$close = 0;
	foreach ($parts as $i => $part)
	{
		if ($i % 2 === 0) continue;
		if (preg_match('/^<\s*(p|div)\b[^>]*>$/i', $part)) $open++;
		elseif (preg_match('/^<\s*\/\s*(p|div)\s*>$/i', $part)) $close++;
	}
	return array($open, $close);
}

/* 여러 텍스트 노드에 걸친 여러 줄 원문을 찾아 $matches 에 전역 바이트 [start, end) 쌍으로 넣는다 */
function vrs_memo_multiline_matches($content, $needle, &$matches)
{
	$matches = array();
	if (strpos($needle, "\n") === false && strpos($needle, "\r") === false) return 0;

	$t = str_replace(array("\r\n", "\r"), "\n", $needle);
	$tlines = explode("\n", $t);
	$lines = array();
	$prev = -1;
	foreach ($tlines as $i => $ln)
	{
		if (trim($ln) === '') continue;
		/* gap = 앞의 비어 있지 않은 줄 끝과 이 줄 시작 사이의 줄바꿈(\n) 수 */
		$lines[] = array('text' => $ln, 'gap' => ($prev < 0 ? 0 : $i - $prev));
		$prev = $i;
	}
	if (count($lines) < 2) return 0;

	$parts = vrs_memo_html_split($content);
	$nparts = count($parts);
	$offsets = array();
	$off = 0;
	foreach ($parts as $i => $p)
	{
		$offsets[$i] = $off;
		$off += strlen($p);
	}

	$nodes = array();
	$partToNode = array();
	$skip = 0;
	foreach ($parts as $i => $part)
	{
		if ($i % 2 === 1)
		{
			vrs_memo_html_tag_skip($part, $skip);
			continue;
		}
		if ($skip > 0 || $part === '') continue;
		$map = array();
		$dec = vrs_memo_html_decode($part, $map);
		$partToNode[$i] = count($nodes);
		$nodes[] = array('part' => $i, 'dec' => $dec, 'map' => $map);
	}
	$nodeCount = count($nodes);
	if (!$nodeCount) return 0;

	$nlines = count($lines);
	$lastEndPart = -1;
	$lastEndRaw = 0;
	/* 블록 태그(<p>/<div>)를 건드리는 일치를 허용하려면 본문 전체의 블록 태그 균형이 맞아야 한다 */
	$bc = vrs_memo_block_counts($content);
	$docBalanced = ($bc[0] === $bc[1]);

	for ($ni = 0; $ni < $nodeCount; $ni++)
	{
		$first = $lines[0]['text'];
		$flen = strlen($first);
		$dec = $nodes[$ni]['dec'];
		$from = 0;
		while (($p0 = strpos($dec, $first, $from)) !== false)
		{
			$from = $p0 + 1;
			/* 첫 줄 뒤에는 줄바꿈이 와야 한다(같은 텍스트 노드에 글자가 더 있으면 한 줄이 아니다) */
			if (trim(substr($dec, $p0 + $flen)) !== '') continue;
			if (!isset($nodes[$ni]['map'][$p0], $nodes[$ni]['map'][$p0 + $flen])) continue;
			$sraw = $nodes[$ni]['map'][$p0];
			$sp = $nodes[$ni]['part'];
			/* 앞에서 찾은 일치와 겹치지 않게 */
			if ($lastEndPart >= 0 && ($sp < $lastEndPart || ($sp === $lastEndPart && $sraw < $lastEndRaw))) continue;

			$curNode = $ni;
			$ok = true;
			$resEndPart = -1;
			$resEndRaw = 0;

			for ($k = 1; $k < $nlines; $k++)
			{
				$gap = $lines[$k]['gap'];
				$want = $lines[$k]['text'];
				$wlen = strlen($want);
				$isLast = ($k === $nlines - 1);
				$found = false;
				$breaks = 0;
				$pendingClose = false;
				$valid = true;
				$startPart = $nodes[$curNode]['part'];

				for ($pi = $startPart + 1; $pi < $nparts; $pi++)
				{
					if ($pi % 2 === 1)
					{
						$tag = $parts[$pi];
						if (preg_match('/^<\s*br\b[^>]*>$/i', $tag)) { $breaks++; continue; }
						if (preg_match('/^<\s*\/\s*(p|div)\s*>$/i', $tag))
						{
							if ($pendingClose || !$docBalanced) { $valid = false; break; }
							$pendingClose = true;
							continue;
						}
						if (preg_match('/^<\s*(p|div)\b[^>]*>$/i', $tag))
						{
							if (!$pendingClose || !$docBalanced) { $valid = false; break; }
							$pendingClose = false;
							$breaks++;
							continue;
						}
						$valid = false;
						break;
					}
					$raw = $parts[$pi];
					if ($raw === '') continue;
					$map2 = array();
					$dec2 = vrs_memo_html_decode($raw, $map2);
					if (trim($dec2) === '') continue; /* <br> 사이의 공백 텍스트 노드 */
					if (!$valid || $pendingClose || $breaks !== $gap) break;
					if (!isset($partToNode[$pi])) break;
					$wp = 0;
					while (($q = strpos($dec2, $want, $wp)) !== false)
					{
						$wp = $q + 1;
						/* 줄 시작 앞은 공백만 (줄바꿈 뒤의 들여쓰기 원문 개행) */
						if (trim(substr($dec2, 0, $q)) !== '') break;
						/* 마지막 줄이 아니면 줄 끝 뒤도 공백만 */
						if (!$isLast && trim(substr($dec2, $q + $wlen)) !== '') continue;
						if (!isset($map2[$q], $map2[$q + $wlen])) continue;
						$found = true;
						if ($isLast)
						{
							$resEndPart = $pi;
							$resEndRaw = $map2[$q + $wlen];
						}
						else
						{
							$curNode = $partToNode[$pi];
						}
						break;
					}
					break;
				}
				if (!$found) { $ok = false; break; }
			}

			if ($ok && $resEndPart >= 0)
			{
				$matches[] = array(
					'start' => $offsets[$nodes[$ni]['part']] + $sraw,
					'end' => $offsets[$resEndPart] + $resEndRaw,
				);
				$lastEndPart = $resEndPart;
				$lastEndRaw = $resEndRaw;
			}
		}
	}
	return count($matches);
}

/* 일치 구간(전역 바이트 [start, end) 쌍들) 을 모두 치환한다. 블록 태그 균형이 깨지면 치환하지 않는다. */
function vrs_memo_matches_replace($content, $matches, $repl, &$changed)
{
	$changed = 0;
	$n = count($matches);
	if ($n < 1) return $content;
	$before = vrs_memo_block_counts($content);
	$out = $content;
	$applied = 0;
	for ($i = $n - 1; $i >= 0; $i--)
	{
		$s = $matches[$i]['start'];
		$e = $matches[$i]['end'];
		if ($s < 0 || $e <= $s || $e > strlen($out)) continue;
		$out = substr($out, 0, $s) . $repl . substr($out, $e);
		$applied++;
	}
	if ($applied < 1) return $content;
	$after = vrs_memo_block_counts($out);
	/* 치환으로 없앤 <p>/<div> 열림·닫힘 수가 서로 같아야 하고,
	   원래 균형이 맞는 본문(열림 수 === 닫힘 수)이면 결과도 균형이 맞아야 한다 */
	$dOpen = $before[0] - $after[0];
	$dClose = $before[1] - $after[1];
	if ($dOpen !== $dClose) return $content;
	if ($before[0] === $before[1] && $after[0] !== $after[1]) return $content;
	if (($dOpen !== 0 || $dClose !== 0) && $before[0] !== $before[1]) return $content;
	if ($after[0] < 0 || $after[1] < 0) return $content;
	$changed = $applied;
	return $out;
}

/* 여러 줄 원문을 모두 치환한다. 블록 태그 균형이 깨지면 치환하지 않고 원문을 그대로 돌려준다. */
function vrs_memo_multiline_replace($content, $needle, $repl, &$changed)
{
	$changed = 0;
	$matches = array();
	$n = vrs_memo_multiline_matches($content, $needle, $matches);
	if ($n < 1) return $content;
	return vrs_memo_matches_replace($content, $matches, $repl, $changed);
}

/* ------------------------------------------------------------------ 줄바꿈 없이 붙은 원문 매칭 (v0.2.39)
 * v0.2.38 까지 본문에서 여러 줄을 끌어 고르면 Range.toString() 이 <br>·문단 경계를 잃어
 * 원문이 "…있었다.벽에는…" 처럼 한 줄로 붙어 저장되는 일이 있었다. 이런 원문(줄바꿈 없음)은
 * 텍스트 노드 하나에서 찾지 못하므로(1·2단계 0곳), 줄바꿈 구분자(<br>, </p><p>, </div><div>,
 * 빈 문단)로만 이어진 텍스트 노드들의 글자를 그대로 이어 붙인 것과 원문이 같을 때만 일치로 센다.
 * 줄바꿈 외의 태그(span 등)를 가로지르거나 블록 태그 균형이 안 맞으면 0곳. */
function vrs_memo_joined_matches($content, $needle, &$matches)
{
	$matches = array();
	if ($needle === '' || strpos($needle, "\n") !== false || strpos($needle, "\r") !== false) return 0;
	$nlen = strlen($needle);
	if ($nlen < 2) return 0;

	$parts = vrs_memo_html_split($content);
	$nparts = count($parts);
	$offsets = array();
	$off = 0;
	foreach ($parts as $i => $p)
	{
		$offsets[$i] = $off;
		$off += strlen($p);
	}

	$nodes = array();
	$partToNode = array();
	$skip = 0;
	foreach ($parts as $i => $part)
	{
		if ($i % 2 === 1)
		{
			vrs_memo_html_tag_skip($part, $skip);
			continue;
		}
		if ($skip > 0 || $part === '') continue;
		$map = array();
		$dec = vrs_memo_html_decode($part, $map);
		$partToNode[$i] = count($nodes);
		$nodes[] = array('part' => $i, 'dec' => $dec, 'map' => $map);
	}
	$nodeCount = count($nodes);
	if ($nodeCount < 2) return 0;

	/* 블록 태그(<p>/<div>)를 건드리는 일치를 허용하려면 본문 전체의 블록 태그 균형이 맞아야 한다 */
	$bc = vrs_memo_block_counts($content);
	$docBalanced = ($bc[0] === $bc[1]);
	$lastEndPart = -1;
	$lastEndRaw = 0;

	for ($ni = 0; $ni < $nodeCount; $ni++)
	{
		$dec = $nodes[$ni]['dec'];
		$map0 = $nodes[$ni]['map'];
		$dlen = strlen($dec);
		$sp = $nodes[$ni]['part'];
		for ($p0 = 0; $p0 < $dlen; $p0++)
		{
			if (!isset($map0[$p0]) || $dec[$p0] !== $needle[0]) continue;
			$seg = substr($dec, $p0);
			$segTrim = rtrim($seg, ' ');
			if ($segTrim === '') continue;
			/* 이 노드의 꼬리가 원문의 앞부분과 같아야 하고, 원문이 이 노드 안에서 끝나면 1단계 일치이므로 건너뛴다 */
			if (strlen($segTrim) >= $nlen || strncmp($needle, $segTrim, strlen($segTrim)) !== 0) continue;
			$sraw = $map0[$p0];
			/* 앞에서 찾은 일치와 겹치지 않게 */
			if ($lastEndPart >= 0 && ($sp < $lastEndPart || ($sp === $lastEndPart && $sraw < $lastEndRaw))) continue;

			$consumed = strlen($segTrim);
			$cur = $ni;
			$ok = false;
			$endPart = -1;
			$endRaw = 0;

			while ($consumed < $nlen)
			{
				/* 다음 텍스트 노드까지 줄바꿈 구분자만 지나야 한다 */
				$pendingClose = false;
				$breaks = 0;
				$valid = true;
				$next = -1;
				$nextStart = 0;
				for ($pi = $nodes[$cur]['part'] + 1; $pi < $nparts; $pi++)
				{
					if ($pi % 2 === 1)
					{
						$tag = $parts[$pi];
						if (preg_match('/^<\s*br\b[^>]*>$/i', $tag)) { $breaks++; continue; }
						if (preg_match('/^<\s*\/\s*(p|div)\s*>$/i', $tag))
						{
							if ($pendingClose || !$docBalanced) { $valid = false; break; }
							$pendingClose = true;
							continue;
						}
						if (preg_match('/^<\s*(p|div)\b[^>]*>$/i', $tag))
						{
							if (!$pendingClose || !$docBalanced) { $valid = false; break; }
							$pendingClose = false;
							$breaks++;
							continue;
						}
						$valid = false;
						break;
					}
					$raw = $parts[$pi];
					if ($raw === '') continue;
					$map2 = array();
					$dec2 = vrs_memo_html_decode($raw, $map2);
					if (trim($dec2) === '') continue; /* <br> 사이의 공백 텍스트 노드·빈 문단(&nbsp;) */
					if (!$valid || $pendingClose) break;
					if (!isset($partToNode[$pi])) break;
					if ($breaks < 1) break; /* 줄바꿈 없이 붙어 있는 텍스트 노드는 이어 붙이지 않는다 */
					$q = 0;
					$l2 = strlen($dec2);
					while ($q < $l2 && $dec2[$q] === ' ') $q++; /* 줄 앞의 원문 개행(CRLF)은 건너뛴다 */
					if ($q >= $l2) break;
					$next = $partToNode[$pi];
					$nextStart = $q;
					break;
				}
				if ($next < 0) { $ok = false; break; }

				$decN = $nodes[$next]['dec'];
				$mapN = $nodes[$next]['map'];
				$left = substr($needle, $consumed);
				$llen = strlen($left);
				$segN = substr($decN, $nextStart);
				if ($llen <= strlen(rtrim($segN, ' ')))
				{
					/* 원문이 이 노드 안에서 끝난다 */
					if (strncmp($segN, $left, $llen) === 0 && isset($mapN[$nextStart], $mapN[$nextStart + $llen]))
					{
						$endPart = $nodes[$next]['part'];
						$endRaw = $mapN[$nextStart + $llen];
						$ok = true;
					}
					break;
				}
				/* 이 노드의 꼬리 전체를 먹고 다음 노드로 */
				$segNTrim = rtrim($segN, ' ');
				if ($segNTrim === '' || strncmp($left, $segNTrim, strlen($segNTrim)) !== 0) break;
				$consumed += strlen($segNTrim);
				$cur = $next;
			}

			if ($ok && $endPart >= 0)
			{
				$matches[] = array(
					'start' => $offsets[$sp] + $sraw,
					'end' => $offsets[$endPart] + $endRaw,
				);
				$lastEndPart = $endPart;
				$lastEndRaw = $endRaw;
				break;
			}
		}
	}
	return count($matches);
}

/* 줄바꿈 없이 붙은 원문을 모두 치환한다. 블록 태그 균형이 깨지면 치환하지 않는다. */
function vrs_memo_joined_replace($content, $needle, $repl, &$changed)
{
	$changed = 0;
	$matches = array();
	$n = vrs_memo_joined_matches($content, $needle, $matches);
	if ($n < 1) return $content;
	return vrs_memo_matches_replace($content, $matches, $repl, $changed);
}

/* 본문 HTML 전체에서 원문이 나오는 곳 수 (태그·주석·script/style 제외) */
function vrs_memo_content_count($content, $needle)
{
	$matches = array();
	return vrs_memo_find_matches($content, $needle, $matches);
}

/* 본문 HTML 전체에서 원문을 수정글 HTML 로 바꾼다(모든 곳). 실제로 바꾼 수를 돌려준다. */
function vrs_memo_content_replace($content, $needle, $repl, &$changed)
{
	$changed = 0;
	$matches = array();
	if (vrs_memo_find_matches($content, $needle, $matches) < 1) return $content;
	return vrs_memo_matches_replace($content, $matches, $repl, $changed);
}

/* ------------------------------------------------------------------ 일치 위치·줄 번호·한 곳만 치환 (v1.1.1)
 * check·apply 가 "몇 곳인지" 뿐 아니라 "각각 몇째 줄인지"를 알려 주고, 여러 곳 중 한 곳만
 * 골라 반영(지금 부분만 수정)할 수 있도록 모든 일치를 전역 바이트 [start,end) 로 나열한다.
 * 줄 번호는 뷰어(js/memo.js 의 buildLineMap)와 같은 규칙으로 본문 HTML 을 펴서 센다:
 *   <br> → 줄바꿈 · 블록(p·div·li …) 경계 → 줄바꿈 · 빈 줄은 세지 않음 · script/style·view_copy 제외. */

/* 1단계: 텍스트 노드 하나 안에서 원문이 나오는 모든 곳 */
function vrs_memo_stage1_matches($content, $needle, &$matches)
{
	$matches = array();
	$nlen = strlen($needle);
	if ($nlen < 1) return 0;
	$parts = vrs_memo_html_split($content);
	$skip = 0;
	$off = 0;
	foreach ($parts as $i => $part)
	{
		$plen = strlen($part);
		if ($i % 2 === 1)
		{
			vrs_memo_html_tag_skip($part, $skip);
			$off += $plen;
			continue;
		}
		if ($skip === 0 && $part !== '')
		{
			$map = array();
			$dec = vrs_memo_html_decode($part, $map);
			$dlen = strlen($dec);
			$pos = 0;
			$cut = 0;
			while ($pos < $dlen && ($p = strpos($dec, $needle, $pos)) !== false)
			{
				$end = $p + $nlen;
				if (!isset($map[$p], $map[$end]))
				{
					$pos = $end;
					continue;
				}
				$rs = $map[$p];
				$re = $map[$end];
				if ($rs < $cut)
				{
					$pos = $end;
					continue;
				}
				$matches[] = array('start' => $off + $rs, 'end' => $off + $re);
				$cut = $re;
				$pos = $end;
			}
		}
		$off += $plen;
	}
	return count($matches);
}

/* 모든 일치 나열: 텍스트 노드 하나(1단계) → 0곳이면 여러 줄(2단계) 또는 줄바꿈 없는 이어 붙이기(3단계) */
function vrs_memo_find_matches($content, $needle, &$matches)
{
	$n = vrs_memo_stage1_matches($content, $needle, $matches);
	if ($n < 1)
	{
		if (strpos($needle, "\n") !== false || strpos($needle, "\r") !== false)
		{
			$n = vrs_memo_multiline_matches($content, $needle, $matches);
		}
		else
		{
			$n = vrs_memo_joined_matches($content, $needle, $matches);
		}
	}
	return $n;
}

/* 줄 번호용 텍스트 펴기 — vrs_memo_html_decode 와 달리 원문 줄바꿈(\n)은 그대로 둔다(화면의 nodeValue 처럼) */
function vrs_memo_flat_decode($raw, &$map)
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

/* 본문 HTML 을 뷰어(buildLineMap)처럼 펴서 본문 바이트 위치 → 줄 번호를 찾을 수 있게 한다 */
function vrs_memo_line_model($content)
{
	static $cache = array();
	$key = sha1($content) . ':' . strlen($content);
	if (isset($cache[$key])) return $cache[$key];

	$parts = vrs_memo_html_split($content);
	$flat = '';
	$segs = array();
	$skip = array();
	$off = 0;
	$BLOCK = array('P' => 1, 'DIV' => 1, 'LI' => 1, 'UL' => 1, 'OL' => 1, 'DL' => 1, 'DT' => 1, 'DD' => 1, 'H1' => 1, 'H2' => 1, 'H3' => 1, 'H4' => 1, 'H5' => 1, 'H6' => 1, 'BLOCKQUOTE' => 1, 'PRE' => 1, 'SECTION' => 1, 'ARTICLE' => 1, 'HEADER' => 1, 'FOOTER' => 1, 'ASIDE' => 1, 'TABLE' => 1, 'TBODY' => 1, 'THEAD' => 1, 'TFOOT' => 1, 'TR' => 1, 'TD' => 1, 'TH' => 1, 'FIGURE' => 1, 'FIGCAPTION' => 1, 'HR' => 1, 'ADDRESS' => 1);
	$VOID = array('BR' => 1, 'HR' => 1, 'IMG' => 1, 'INPUT' => 1, 'META' => 1, 'LINK' => 1, 'AREA' => 1, 'BASE' => 1, 'COL' => 1, 'EMBED' => 1, 'SOURCE' => 1, 'TRACK' => 1, 'WBR' => 1);
	$KEEP = array('SCRIPT' => 1, 'STYLE' => 1, 'NOSCRIPT' => 1, 'TEMPLATE' => 1);
	$nparts = count($parts);
	for ($i = 0; $i < $nparts; $i++)
	{
		$part = $parts[$i];
		$plen = strlen($part);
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
			$off += $plen;
			continue;
		}
		if ($part !== '' && count($skip) === 0)
		{
			$map = array();
			$dec = vrs_memo_flat_decode($part, $map);
			$inv = array();
			foreach ($map as $dp => $rp)
			{
				$inv[$rp] = $dp;
			}
			$segs[] = array('start' => $off, 'len' => $plen, 'flat' => strlen($flat), 'inv' => $inv);
			$flat .= $dec;
		}
		$off += $plen;
	}

	/* 빈 줄을 뺀 줄 번호 — js/memo.js buildLineMap 과 같은 규칙 */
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
	$model = array('flat' => $flat, 'segs' => $segs, 'ranges' => $ranges, 'lines' => $lineNo);
	$cache[$key] = $model;
	return $model;
}

/* 본문 바이트 위치가 몇째 줄인지 (빈 줄은 세지 않는다. 찾지 못하면 0) */
function vrs_memo_offset_line($model, $offset)
{
	foreach ($model['segs'] as $sg)
	{
		if ($offset >= $sg['start'] && $offset < $sg['start'] + $sg['len'])
		{
			$r = $offset - $sg['start'];
			if (!isset($sg['inv'][$r])) return 0;
			$f = $sg['flat'] + $sg['inv'][$r];
			foreach ($model['ranges'] as $rg)
			{
				if ($rg[0] > $f) break;
				if ($f >= $rg[0] && $f <= $rg[1]) return $rg[2];
			}
			return 0;
		}
	}
	return 0;
}

/* 일치들 각각이 시작하는 줄 번호 */
function vrs_memo_match_lines($content, $matches)
{
	$out = array();
	if (!count($matches)) return $out;
	$model = vrs_memo_line_model($content);
	foreach ($matches as $m)
	{
		$out[] = vrs_memo_offset_line($model, $m['start']);
	}
	return $out;
}

/* 직전 수정 스냅샷(undo) 파일 — 게시글마다 files/vrs_memo/<해시>.prev.html (추측 불가 이름) */
function vrs_memo_prev_file($srl)
{
	return vrs_memo_dir() . '/' . vrs_hash_name('memo_prev', $srl) . '.html';
}

function vrs_memo_write_prev($srl, $content)
{
	$dir = vrs_memo_dir();
	if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir))
	{
		return false;
	}
	vrs_memo_ensure_deny($dir);
	$path = vrs_memo_prev_file($srl);
	$tmp = $path . '.' . getmypid() . '.tmp';
	if (@file_put_contents($tmp, $content) === false)
	{
		return false;
	}
	@chmod($tmp, 0644);
	if (!@rename($tmp, $path))
	{
		@unlink($tmp);
		return false;
	}
	return true;
}

/* check: 항목마다 일치 수(status single|multi|not_found|invalid)와 줄 번호(lines)를 results 에 담는다.
   v1.1.1: 수정글이 빈 문자열이어도 유효하다 — 선택 문자를 지우는(빈 문자열로 바꾸는) 항목으로 본다. */
function vrs_memo_check_items($content, $items_in, &$results)
{
	$results = array();
	foreach (vrs_memo_clean_apply_items($items_in) as $it)
	{
		$t = $it['t'];
		$edit = $it['edit'];
		if (trim($t) === '' || $t === $edit)
		{
			$results[] = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => 0, 'status' => 'invalid', 'lines' => array());
			continue;
		}
		$matches = array();
		$count = vrs_memo_find_matches($content, $t, $matches);
		$status = ($count === 0) ? 'not_found' : (($count === 1) ? 'single' : 'multi');
		$lines = ($count > 0) ? vrs_memo_match_lines($content, $matches) : array();
		$results[] = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => $count, 'status' => $status, 'lines' => $lines);
	}
	return count($results);
}

/* apply: 항목들을 차례로 본문($content, 참조)에 반영하고 results·changed(바꾼 곳 수 합)를 채운다.
   - count 1 → 그 한 곳을 바꾼다(status single)
   - count > 1 + only_line(같은 줄, 없으면 가장 가까운 줄) 또는 only_index → 그 한 곳만(status only, line)
   - count > 1 + allow_all → 모두 바꾼다(status all)
   - count > 1 + 둘 다 아님 → 바꾸지 않는다(status multi)
   v1.1.1: edit 이 빈 문자열이면 원문을 빈 문자열로 바꾼다(삭제). */
function vrs_memo_apply_items(&$content, $items_in, $allow_all, &$results, &$changed)
{
	$results = array();
	$changed = 0;
	foreach (vrs_memo_clean_apply_items($items_in) as $it)
	{
		$t = $it['t'];
		$edit = $it['edit'];
		/* v1.1.1: 수정글이 빈 문자열이어도 된다 — 원문을 빈칸으로 지운다 */
		if (trim($t) === '' || $t === $edit)
		{
			$results[] = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => 0, 'replaced' => 0, 'status' => 'invalid');
			continue;
		}
		$matches = array();
		$count = vrs_memo_find_matches($content, $t, $matches);
		if ($count === 0)
		{
			$results[] = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => 0, 'replaced' => 0, 'status' => 'not_found');
			continue;
		}
		$repl = vrs_memo_edit_to_html($edit);
		$only_line = isset($it['only_line']) ? (int)$it['only_line'] : 0;
		$only_index = isset($it['only_index']) ? (int)$it['only_index'] : -1;
		$did = 0;
		$new = null;
		$status = '';
		$line_used = 0;
		/* v1.1.1: 여러 곳 일치할 때 only_line(기록한 줄과 같은 줄, 없으면 가장 가까운 줄) 또는 only_index 한 곳만 */
		if ($count > 1 && ($only_line > 0 || ($only_index >= 0 && $only_index < $count)))
		{
			$lines = vrs_memo_match_lines($content, $matches);
			$pick = -1;
			if ($only_line > 0)
			{
				$best = -1;
				$bd = PHP_INT_MAX;
				for ($mi = 0; $mi < $count; $mi++)
				{
					$ln = (int)$lines[$mi];
					if ($ln === $only_line)
					{
						$pick = $mi;
						break;
					}
					if ($ln > 0)
					{
						$d = abs($ln - $only_line);
						if ($d < $bd)
						{
							$bd = $d;
							$best = $mi;
						}
					}
				}
				if ($pick < 0) $pick = $best;
			}
			if ($pick < 0 && $only_index >= 0 && $only_index < $count) $pick = $only_index;
			if ($pick >= 0)
			{
				$new = vrs_memo_matches_replace($content, array($matches[$pick]), $repl, $did);
				$status = 'only';
				$line_used = (int)$lines[$pick];
			}
		}
		if ($status === '')
		{
			if ($count > 1 && !$allow_all)
			{
				$results[] = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => $count, 'replaced' => 0, 'status' => 'multi');
				continue;
			}
			$new = vrs_memo_matches_replace($content, $matches, $repl, $did);
			$status = ($count === 1) ? 'single' : 'all';
		}
		if ($did > 0 && $new !== null)
		{
			$content = $new;
			$changed += $did;
		}
		$res = array('id' => $it['id'], 't' => $t, 'edit' => $edit, 'count' => $count, 'replaced' => $did, 'status' => $status);
		if ($status === 'only') $res['line'] = $line_used;
		$results[] = $res;
	}
	return $changed;
}

/* 수정글(사용자가 textarea 에 쓴 보통 글)을 텍스트 노드에 넣을 HTML 조각으로 바꾼다 */
function vrs_memo_edit_to_html($edit)
{
	$html = htmlspecialchars($edit, ENT_NOQUOTES | ENT_SUBSTITUTE, 'UTF-8');
	return preg_replace("/\r\n|\r|\n/", '<br>', $html);
}

/* check·apply 로 받은 items 정리 ({id, t, edit, only_line?, only_index?}) */
function vrs_memo_clean_apply_items($items_in)
{
	$out = array();
	foreach ($items_in as $it)
	{
		if (!is_array($it)) continue;
		$id = (isset($it['id']) && is_string($it['id'])) ? substr(preg_replace('/[^a-zA-Z0-9_-]/', '', $it['id']), 0, 40) : '';
		$t = (isset($it['t']) && is_string($it['t'])) ? vrs_memo_cut($it['t'], VRS_MEMO_MAX_CHARS) : '';
		$edit = (isset($it['edit']) && is_string($it['edit'])) ? vrs_memo_cut($it['edit'], VRS_MEMO_MAX_CHARS) : '';
		$one = array('id' => $id, 't' => $t, 'edit' => $edit);
		if (isset($it['only_line']) && is_numeric($it['only_line']) && (int)$it['only_line'] > 0)
		{
			$one['only_line'] = (int)$it['only_line'];
		}
		if (isset($it['only_index']) && is_numeric($it['only_index']) && (int)$it['only_index'] >= 0)
		{
			$one['only_index'] = (int)$it['only_index'];
		}
		$out[] = $one;
	}
	return $out;
}

/* files/vrs_memo/backups — 원본 본문 백업 폴더 (웹에서 못 읽게 .htaccess) */
function vrs_memo_backup_dir()
{
	return vrs_memo_dir() . '/backups';
}

function vrs_memo_ensure_deny($dir)
{
	$ht = $dir . '/.htaccess';
	if (!is_file($ht))
	{
		@file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
		@chmod($ht, 0644);
	}
}

function vrs_memo_write_backup($srl, $content)
{
	$bdir = vrs_memo_backup_dir();
	if (!is_dir($bdir) && !@mkdir($bdir, 0755, true) && !is_dir($bdir))
	{
		return '';
	}
	vrs_memo_ensure_deny($bdir);
	$base = $srl . '-' . date('Ymd-His');
	$name = $base . '.html';
	$path = $bdir . '/' . $name;
	for ($n = 2; is_file($path) && $n < 100; $n++)
	{
		$name = $base . '-' . $n . '.html';
		$path = $bdir . '/' . $name;
	}
	$tmp = $path . '.' . getmypid() . '.tmp';
	if (@file_put_contents($tmp, $content) === false)
	{
		return '';
	}
	@chmod($tmp, 0644);
	if (!@rename($tmp, $path))
	{
		@unlink($tmp);
		return '';
	}
	return $name;
}

/** 이 글(srl)의 백업 파일 목록 (최신순) */
function vrs_memo_backup_list($srl)
{
	$bdir = vrs_memo_backup_dir();
	$out = array();
	if (!is_dir($bdir))
	{
		return $out;
	}
	foreach ((@scandir($bdir) ?: array()) as $n)
	{
		if (!preg_match('/^' . (int)$srl . '-(\d{8})-(\d{6})(?:-\d+)?\.html$/', $n, $m))
		{
			continue;
		}
		$out[] = array(
			'name' => $n,
			'at' => substr($m[1], 0, 4) . '-' . substr($m[1], 4, 2) . '-' . substr($m[1], 6, 2) . ' ' . substr($m[2], 0, 2) . ':' . substr($m[2], 2, 2) . ':' . substr($m[2], 4, 2),
			'size' => (int)@filesize($bdir . '/' . $n),
		);
	}
	usort($out, function ($a, $b) {
		return strcmp($b['at'] . $b['name'], $a['at'] . $a['name']);
	});
	return $out;
}

/** 백업 파일 이름이 이 글의 것이 맞는지 (경로 조작 방지) */
function vrs_memo_backup_name_ok($srl, $name)
{
	return is_string($name) && preg_match('/^' . (int)$srl . '-\d{8}-\d{6}(?:-\d+)?\.html$/', $name);
}

/** 최근 keep 개만 남기고 지운다. 지운 개수를 돌려준다 */
function vrs_memo_backup_prune($srl, $keep)
{
	$deleted = 0;
	foreach (array_slice(vrs_memo_backup_list($srl), max(0, (int)$keep)) as $b)
	{
		if (@unlink(vrs_memo_backup_dir() . '/' . $b['name']))
		{
			$deleted++;
		}
	}
	return $deleted;
}

/** 모든 글의 백업 중 days 일 넘은 것을 지운다 (days=0 이면 전부) */
function vrs_memo_backup_purge($days)
{
	$bdir = vrs_memo_backup_dir();
	$limit = time() - max(0, (int)$days) * 86400;
	$deleted = 0;
	$bytes = 0;
	if (!is_dir($bdir))
	{
		return array(0, 0);
	}
	foreach ((@scandir($bdir) ?: array()) as $n)
	{
		if (!preg_match('/^\d+-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?\.html$/', $n, $m))
		{
			continue;
		}
		$ts = mktime((int)$m[4], (int)$m[5], (int)$m[6], (int)$m[2], (int)$m[3], (int)$m[1]);
		if ($ts <= $limit)
		{
			$size = (int)@filesize($bdir . '/' . $n);
			if (@unlink($bdir . '/' . $n))
			{
				$deleted++;
				$bytes += $size;
			}
		}
	}
	return array($deleted, $bytes);
}


/* ------------------------------------------------------------------ 게시판 공통 노트 (v1.1.2)
 * 게시글 하나가 아니라 게시판(module_srl) 하나에 붙는 자유 노트.
 * 파일은 files/vrs_memo/notes_<해시>.json 하나(기존 .htaccess 로 웹 차단).
 * 항목: { id, no(1부터), title(최대 200자), body(최대 20,000자), at, updated }
 * 번호(no)는 겹치거나 비면 next_no 이상의 빈 번호를 차례로 준다. next_no 는 줄어들지 않는다. */

define('VRS_NOTES_MAX_ITEMS', 100);
define('VRS_NOTES_MAX_TITLE', 200);
define('VRS_NOTES_MAX_BODY', 20000);
define('VRS_NOTES_MAX_NO', 999999);

function vrs_notes_file($module_srl)
{
	return vrs_memo_dir() . '/notes_' . vrs_hash_name('notes', (int)$module_srl) . '.json';
}

/* 양의 정수 하나만 받는다. 아니면 0 */
function vrs_notes_pos_int($v)
{
	if (is_int($v))
	{
		return $v;
	}
	if (is_float($v) && floor($v) === $v)
	{
		return (int)$v;
	}
	if (is_string($v) && preg_match('/^\s*\d+\s*$/', $v))
	{
		return (int)trim($v);
	}
	return 0;
}

/* 노트 배열 정리 — id·title·body·at·updated·no 를 맞추고, 번호가 없거나 잘못됐거나 겹치면 빈 번호를 준다.
   $next_no_in 은 이미 써서 다시 쓰면 안 되는 첫 번호(저장된 next_no)다. $next_no_out 에 다음에 쓸 번호를 돌려준다. */
function vrs_notes_clean($notes_in, $next_no_in = 0, &$next_no_out = null)
{
	$now = time();
	$seen_id = array();
	$used_no = array();
	$rows = array();
	$max_no = 0;
	if (is_array($notes_in))
	{
		foreach ($notes_in as $it)
		{
			if (!is_array($it))
			{
				continue;
			}
			$id = (isset($it['id']) && is_string($it['id'])) ? substr(preg_replace('/[^a-zA-Z0-9_-]/', '', $it['id']), 0, 40) : '';
			while ($id === '' || isset($seen_id[$id]))
			{
				$id = 'n' . base_convert((string)$now, 10, 36) . bin2hex(random_bytes(3));
			}
			$seen_id[$id] = true;
			$title = (isset($it['title']) && is_string($it['title'])) ? vrs_memo_cut($it['title'], VRS_NOTES_MAX_TITLE) : '';
			$body = (isset($it['body']) && is_string($it['body'])) ? vrs_memo_cut($it['body'], VRS_NOTES_MAX_BODY) : '';
			$at = (isset($it['at']) && is_numeric($it['at']) && (int)$it['at'] > 0) ? (int)$it['at'] : $now;
			$updated = (isset($it['updated']) && is_numeric($it['updated']) && (int)$it['updated'] > 0) ? (int)$it['updated'] : $at;
			$no = isset($it['no']) ? vrs_notes_pos_int($it['no']) : 0;
			if ($no > 0 && $no <= VRS_NOTES_MAX_NO && !isset($used_no[$no]))
			{
				$used_no[$no] = true;
				if ($no > $max_no) $max_no = $no;
			}
			else
			{
				$no = 0;   /* 다음 차례에 빈 번호를 준다 */
			}
			$rows[] = array('id' => $id, 'no' => $no, 'title' => $title, 'body' => $body, 'at' => $at, 'updated' => $updated);
		}
	}
	$next = max(1, (int)$next_no_in, $max_no + 1);
	$out = array();
	foreach ($rows as $r)
	{
		if ($r['no'] <= 0)
		{
			$r['no'] = $next;
			$next++;
		}
		$out[] = $r;
	}
	$next_no_out = $next;
	return $out;
}

/* 노트 파일 읽기 → array(notes, updated, next_no) */
function vrs_notes_read($module_srl)
{
	$file = vrs_notes_file($module_srl);
	$updated = 0;
	$notes = array();
	$next_no = 1;
	if (is_file($file))
	{
		$raw = @file_get_contents($file);
		if ($raw !== false && $raw !== '')
		{
			$saved = json_decode($raw, true);
			if (is_array($saved))
			{
				$updated = (int)($saved['updated'] ?? 0);
				$stored_next = (int)($saved['next_no'] ?? 0);
				if (isset($saved['notes']) && is_array($saved['notes']))
				{
					$clean_next = 0;
					$notes = vrs_notes_clean($saved['notes'], 1, $clean_next);
					$next_no = $clean_next;
				}
				else
				{
					$next_no = 1;
				}
			}
		}
	}
	return array('notes' => $notes, 'updated' => $updated, 'next_no' => $next_no);
}

/* 노트 파일 저장(원자적: 임시 파일 → rename) */
function vrs_notes_write($module_srl, $notes, $next_no, $updated = 0)
{
	$dir = vrs_memo_dir();
	if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir))
	{
		return false;
	}
	vrs_memo_ensure_deny($dir);
	$file = vrs_notes_file($module_srl);
	$data = array(
		'module_srl' => (int)$module_srl,
		'updated' => ($updated > 0 ? (int)$updated : time()),
		'next_no' => (int)$next_no,
		'notes' => $notes,
	);
	$tmp = $file . '.' . getmypid() . '.tmp';
	$written = @file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE));
	if ($written === false)
	{
		return false;
	}
	@chmod($tmp, 0644);
	if (!@rename($tmp, $file))
	{
		@unlink($tmp);
		return false;
	}
	return true;
}

$logged_info = Context::get('logged_info');
if (!$logged_info || empty($logged_info->member_srl))
{
	vrs_memo_json(array('ok' => false, 'message' => '로그인이 필요합니다.'), 401);
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method !== 'GET' && $method !== 'POST')
{
	vrs_memo_json(array('ok' => false, 'message' => 'GET 또는 POST 요청만 받습니다.'), 405);
}

$input = null;
$action = 'save';
if ($method === 'POST')
{
	if (!Rhymix\Framework\Security::checkCSRF())
	{
		vrs_memo_json(array('ok' => false, 'message' => '요청을 확인할 수 없습니다.'), 403);
	}
	$body = file_get_contents('php://input');
	$input = json_decode($body, true);
	if (!is_array($input))
	{
		$input = $_POST;
	}
	if (isset($input['action']) && is_string($input['action']) && $input['action'] !== '')
	{
		$action = $input['action'];
	}
	if (!in_array($action, array('save', 'check', 'apply', 'undo', 'restore', 'backups', 'backup_delete', 'backup_clear', 'backup_prune', 'backup_purge', 'notes_get', 'notes_save'), true))
	{
		vrs_memo_json(array('ok' => false, 'message' => '알 수 없는 요청입니다.'), 400);
	}
	$srl = (int)($input['srl'] ?? 0);
}
else
{
	$srl = (int)($_GET['srl'] ?? 0);
}

$notes_list_only = ($srl <= 0 && $method === 'POST' && ($action === 'notes_get' || $action === 'notes_save'));
$notes_module_srl = 0;
if ($notes_list_only)
{
	/* v1.2.9: 목록 화면(글 번호 없음) — 게시판 번호(module_srl)만으로 그 게시판의 공통 노트를 읽고 쓴다.
	   보낸 번호를 그대로 믿지 않고 게시판이 있는지, 최고관리자·그 게시판 관리자인지 먼저 확인한다. */
	$notes_module_srl = (int)($input['module_srl'] ?? 0);
	if ($notes_module_srl <= 0)
	{
		vrs_memo_json(array('ok' => false, 'message' => '문서번호 또는 게시판 번호가 없습니다.'), 400);
	}
	$module_info = ModuleModel::getModuleInfoByModuleSrl($notes_module_srl);
	if (!$module_info || empty($module_info->module_srl))
	{
		vrs_memo_json(array('ok' => false, 'message' => '게시판 정보를 찾을 수 없습니다.'), 404);
	}
	$is_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
	if (!$is_admin)
	{
		$grant = ModuleModel::getGrant($module_info, $logged_info);
		if (empty($grant->manager))
		{
			vrs_memo_json(array('ok' => false, 'message' => '이 게시판의 관리자만 메모판을 쓸 수 있습니다.'), 403);
		}
	}
}
else
{
	if ($srl <= 0)
	{
		vrs_memo_json(array('ok' => false, 'message' => '문서번호가 없습니다.'), 400);
	}

	/* 글 존재 확인 */
	$oDocument = DocumentModel::getDocument($srl, false, false, false);
	if (!$oDocument->isExists())
	{
		vrs_memo_json(array('ok' => false, 'message' => '글을 찾을 수 없습니다.'), 404);
	}

	/* 권한: 최고관리자이거나, 그 글이 있는 게시판의 관리자만 */
	$is_admin = (!empty($logged_info->is_admin) && $logged_info->is_admin === 'Y');
	if (!$is_admin)
	{
		$module_info = ModuleModel::getModuleInfoByModuleSrl((int)$oDocument->get('module_srl'));
		if (!$module_info || empty($module_info->module_srl))
		{
			vrs_memo_json(array('ok' => false, 'message' => '게시판 정보를 찾을 수 없습니다.'), 404);
		}
		$grant = ModuleModel::getGrant($module_info, $logged_info);
		if (empty($grant->manager))
		{
			vrs_memo_json(array('ok' => false, 'message' => '이 게시판의 관리자만 메모판을 쓸 수 있습니다.'), 403);
		}
	}

	$dir = vrs_memo_dir();
	$file = $dir . '/' . vrs_hash_name('memo', $srl) . '.json';
	if (!is_file($file) && is_file($dir . '/' . $srl . '.json'))
	{
		/* v0.3.0 이전 이름(<문서번호>.json)을 추측할 수 없는 이름으로 옮긴다 */
		@rename($dir . '/' . $srl . '.json', $file);
	}
}

/* ---------------------------------------------------- 게시판 공통 노트 (v1.1.2) */
if ($method === 'POST' && ($action === 'notes_get' || $action === 'notes_save'))
{
	/* 글 화면이면 클라이언트가 보낸 module_srl 은 믿지 않는다 — srl 로 조회한 문서의 실제 게시판 번호를 쓴다.
	   목록 화면($notes_list_only)이면 위에서 권한까지 확인한 게시판 번호를 그대로 쓴다(v1.2.9). */
	if (!$notes_list_only)
	{
		$notes_module_srl = (int)$oDocument->get('module_srl');
	}
	if ($notes_module_srl <= 0)
	{
		vrs_memo_json(array('ok' => false, 'message' => '게시판 정보를 찾을 수 없습니다.'), 404);
	}
	$notes_file = vrs_notes_file($notes_module_srl);
	if ($action === 'notes_save')
	{
		/* 잠금 파일을 같은 폴더에 만들 수 있게 먼저 폴더를 준비한다 */
		$notes_dir = vrs_memo_dir();
		if (!is_dir($notes_dir) && !@mkdir($notes_dir, 0755, true) && !is_dir($notes_dir))
		{
			vrs_memo_json(array('ok' => false, 'message' => '저장 폴더를 만들지 못했습니다.'), 500);
		}
		vrs_memo_ensure_deny($notes_dir);
	}

	if ($action === 'notes_get')
	{
		$state = vrs_with_lock($notes_file, function () use ($notes_module_srl) {
			return vrs_notes_read($notes_module_srl);
		});
		vrs_memo_json(array(
			'ok' => true,
			'srl' => $srl,
			'module_srl' => $notes_module_srl,
			'updated' => $state['updated'],
			'next_no' => $state['next_no'],
			'notes' => $state['notes'],
		));
	}

	$notes_in = (isset($input['notes']) && is_array($input['notes'])) ? $input['notes'] : null;
	if ($notes_in === null)
	{
		vrs_memo_json(array('ok' => false, 'message' => '노트 항목이 올바르지 않습니다.'), 400);
	}
	if (count($notes_in) > VRS_NOTES_MAX_ITEMS)
	{
		vrs_memo_json(array('ok' => false, 'message' => '노트는 최대 ' . VRS_NOTES_MAX_ITEMS . '개까지 저장할 수 있습니다.'), 400);
	}
	$saved = vrs_with_lock($notes_file, function () use ($notes_module_srl, $notes_in) {
		$cur = vrs_notes_read($notes_module_srl);
		$clean_next = 0;
		$notes = vrs_notes_clean($notes_in, 1, $clean_next);
		$now = time();
		if (!vrs_notes_write($notes_module_srl, $notes, $clean_next, $now))
		{
			return null;
		}
		return array('notes' => $notes, 'next_no' => $clean_next, 'updated' => $now);
	});
	if ($saved === null)
	{
		vrs_memo_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
	}
	vrs_memo_json(array(
		'ok' => true,
		'srl' => $srl,
		'module_srl' => $notes_module_srl,
		'updated' => $saved['updated'],
		'next_no' => $saved['next_no'],
		'notes' => $saved['notes'],
	));
}

/* ---------------------------------------------------- 백업 파일 관리 */
if ($method === 'POST' && strpos($action, 'backup') === 0)
{
	$deleted = 0;
	$bytes = 0;
	if ($action === 'backup_delete')
	{
		$name = $input['name'] ?? '';
		if (!vrs_memo_backup_name_ok($srl, $name))
		{
			vrs_memo_json(array('ok' => false, 'message' => '백업 이름이 올바르지 않습니다.'), 400);
		}
		$path = vrs_memo_backup_dir() . '/' . $name;
		$bytes = (int)@filesize($path);
		$deleted = (is_file($path) && @unlink($path)) ? 1 : 0;
	}
	elseif ($action === 'backup_clear')
	{
		$deleted = vrs_memo_backup_prune($srl, 0);
	}
	elseif ($action === 'backup_prune')
	{
		$keep = isset($input['keep']) ? (int)$input['keep'] : 5;
		$deleted = vrs_memo_backup_prune($srl, max(0, min(100, $keep)));
	}
	elseif ($action === 'backup_purge')
	{
		if (!$is_admin)
		{
			vrs_memo_json(array('ok' => false, 'message' => '모든 글의 백업 정리는 최고관리자만 할 수 있습니다.'), 403);
		}
		$days = isset($input['days']) ? (int)$input['days'] : 30;
		list($deleted, $bytes) = vrs_memo_backup_purge(max(0, min(3650, $days)));
	}
	$list = vrs_memo_backup_list($srl);
	$total = 0;
	foreach ($list as $b)
	{
		$total += $b['size'];
	}
	vrs_memo_json(array('ok' => true, 'srl' => $srl, 'deleted' => $deleted, 'freed' => $bytes, 'items' => $list, 'total_size' => $total));
}

/* ---------------------------------------------------- 직전 수정 되돌리기(undo)·백업 복원(restore) (v1.1.1) */
if ($method === 'POST' && ($action === 'undo' || $action === 'restore'))
{
	$prev_file = vrs_memo_prev_file($srl);
	$restore_content = '';
	$source = '';
	if ($action === 'undo')
	{
		if (!is_file($prev_file))
		{
			vrs_memo_json(array('ok' => false, 'message' => '되돌릴 수정이 없습니다.'), 400);
		}
		$restore_content = @file_get_contents($prev_file);
		if ($restore_content === false)
		{
			vrs_memo_json(array('ok' => false, 'message' => '되돌릴 본문을 읽지 못했습니다.'), 500);
		}
		$source = 'prev';
	}
	else
	{
		$name = (isset($input['name']) && is_string($input['name'])) ? $input['name'] : '';
		if (!vrs_memo_backup_name_ok($srl, $name))
		{
			vrs_memo_json(array('ok' => false, 'message' => '백업 이름이 올바르지 않습니다.'), 400);
		}
		$bpath = vrs_memo_backup_dir() . '/' . $name;
		if (!is_file($bpath))
		{
			vrs_memo_json(array('ok' => false, 'message' => '백업 파일을 찾을 수 없습니다.'), 404);
		}
		$restore_content = @file_get_contents($bpath);
		if ($restore_content === false)
		{
			vrs_memo_json(array('ok' => false, 'message' => '백업 본문을 읽지 못했습니다.'), 500);
		}
		$source = $name;
	}
	$orig = (string)$oDocument->get('content');
	$client_sha = (isset($input['sha1']) && is_string($input['sha1'])) ? $input['sha1'] : '';
	if ($client_sha !== '' && !hash_equals(sha1($orig), $client_sha))
	{
		vrs_memo_json(array('ok' => false, 'message' => '그 사이 게시글 본문이 바뀌었습니다. 새로고침한 뒤 다시 시도해 주세요.'), 409);
	}
	if ($restore_content === $orig)
	{
		if ($action === 'undo') @unlink($prev_file);
		vrs_memo_json(array('ok' => true, 'srl' => $srl, 'changed' => 0, 'message' => '이미 그 상태입니다. 되돌릴 수정이 없어졌습니다.', 'backup' => '', 'can_undo' => false));
	}
	/* 지금 본문을 먼저 백업에 남긴다 — 되돌리기 자체를 다시 되돌릴 수 있게 */
	$backup = vrs_memo_write_backup($srl, $orig);
	if ($backup === '')
	{
		vrs_memo_json(array('ok' => false, 'message' => '지금 본문을 백업하지 못해 되돌리지 않았습니다.'), 500);
	}
	$oDB = DB::getInstance();
	try
	{
		$oDB->begin();
		$oDB->query('UPDATE documents SET content = ?, last_update = ? WHERE document_srl = ?', $restore_content, date('YmdHis'), $srl);
		$oDB->commit();
	}
	catch (\Throwable $e)
	{
		try { $oDB->rollback(); } catch (\Throwable $e2) {}
		vrs_memo_json(array('ok' => false, 'message' => '게시글을 저장하지 못했습니다. ' . $e->getMessage()), 500);
	}
	try { getController('document')->clearDocumentCache($srl); } catch (\Throwable $e) {}
	$verified = false;
	try
	{
		$oCheck = DocumentModel::getDocument($srl, false, false, false);
		$verified = ((string)$oCheck->get('content') === $restore_content);
	}
	catch (\Throwable $e) {}
	if (!$verified)
	{
		vrs_memo_json(array('ok' => false, 'message' => '되돌린 결과를 확인하지 못했습니다. 백업: ' . $backup), 500);
	}
	/* 되돌린 뒤에는 직전 스냅샷을 다시 쓰지 않는다(더 되돌리면 백업 목록의 [복원]을 쓴다) */
	@unlink($prev_file);
	vrs_memo_json(array(
		'ok' => true,
		'srl' => $srl,
		'changed' => 1,
		'source' => $source,
		'backup' => $backup,
		'sha1_before' => sha1($orig),
		'sha1_after' => sha1($restore_content),
		'pruned' => vrs_memo_backup_prune($srl, 30),
		'can_undo' => false,
	));
}

/* ---------------------------------------------------- 게시글에 반영: 건수 확인 (check) */
if ($method === 'POST' && $action === 'check')
{
	$items_in = (isset($input['items']) && is_array($input['items'])) ? $input['items'] : null;
	if ($items_in === null)
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모 항목이 올바르지 않습니다.'), 400);
	}
	if (count($items_in) > VRS_MEMO_MAX_ITEMS)
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모는 최대 ' . VRS_MEMO_MAX_ITEMS . '개까지입니다.'), 400);
	}
	$content = (string)$oDocument->get('content');
	$results = array();
	/* v1.1.1: 빈 수정글(삭제) 허용·줄 번호 계산은 vrs_memo_check_items 로 옮겼다 */
	vrs_memo_check_items($content, $items_in, $results);
	vrs_memo_json(array('ok' => true, 'srl' => $srl, 'results' => $results, 'sha1' => sha1($content)));
}

/* ---------------------------------------------------- 게시글에 반영: 본문 저장 (apply) */
if ($method === 'POST' && $action === 'apply')
{
	$items_in = (isset($input['items']) && is_array($input['items'])) ? $input['items'] : null;
	if ($items_in === null)
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모 항목이 올바르지 않습니다.'), 400);
	}
	if (count($items_in) > VRS_MEMO_MAX_ITEMS)
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모는 최대 ' . VRS_MEMO_MAX_ITEMS . '개까지입니다.'), 400);
	}
	$allow_all = !empty($input['allow_all']);
	$orig = (string)$oDocument->get('content');
	/* check 때 본 본문과 지금 본문이 다르면(그 사이 누가 고쳤으면) 덮어쓰지 않고 멈춘다 */
	$client_sha = (isset($input['sha1']) && is_string($input['sha1'])) ? $input['sha1'] : '';
	if ($client_sha !== '' && !hash_equals(sha1($orig), $client_sha))
	{
		vrs_memo_json(array('ok' => false, 'message' => '확인한 뒤에 게시글 본문이 바뀌었습니다. 다시 [게시글에 반영]을 눌러 확인해 주세요.'), 409);
	}
	$content = $orig;
	$results = array();
	$changed = 0;
	/* v1.1.1: 빈 수정글(삭제)·한 곳만(only_line/only_index) 규칙은 vrs_memo_apply_items 에 있다 */
	vrs_memo_apply_items($content, $items_in, $allow_all, $results, $changed);

	if ($changed === 0 || $content === $orig)
	{
		vrs_memo_json(array('ok' => true, 'srl' => $srl, 'changed' => 0, 'results' => $results, 'backup' => ''));
	}

	/* 실제로 바뀔 때만 원본을 백업한다 */
	$backup = vrs_memo_write_backup($srl, $orig);
	if ($backup === '')
	{
		vrs_memo_json(array('ok' => false, 'message' => '원본 백업을 만들지 못해 게시글을 바꾸지 않았습니다.'), 500);
	}
	/* v1.1.1: [직전 수정 되돌리기] 가 쓸 직전 스냅샷 — 이번에 고치기 직전 본문 그대로 */
	if (!vrs_memo_write_prev($srl, $orig))
	{
		vrs_memo_json(array('ok' => false, 'message' => '되돌리기 스냅샷을 만들지 못해 게시글을 바꾸지 않았습니다.'), 500);
	}

	/* documents 테이블의 content(와 last_update)만 바꾼다.
	   제목·분류·상태(비공개)·확장변수·태그·등록일·조회수·댓글 수 등 다른 열은 건드리지 않는다. */
	$oDB = DB::getInstance();
	try
	{
		$oDB->begin();
		$oDB->query('UPDATE documents SET content = ?, last_update = ? WHERE document_srl = ?', $content, date('YmdHis'), $srl);
		$oDB->commit();
	}
	catch (\Throwable $e)
	{
		try { $oDB->rollback(); } catch (\Throwable $e2) {}
		vrs_memo_json(array('ok' => false, 'message' => '게시글을 저장하지 못했습니다. ' . $e->getMessage()), 500);
	}

	/* 문서 캐시를 지워 바로 새로고침해도 바뀐 내용이 보이게 */
	try { getController('document')->clearDocumentCache($srl); } catch (\Throwable $e) {}

	/* 저장 결과를 DB에서 다시 읽어 확인한다 */
	$verified = false;
	try
	{
		$oCheck = DocumentModel::getDocument($srl, false, false, false);
		$verified = ((string)$oCheck->get('content') === $content);
	}
	catch (\Throwable $e) {}
	if (!$verified)
	{
		vrs_memo_json(array('ok' => false, 'message' => '게시글 저장 결과를 확인하지 못했습니다. 백업: ' . $backup), 500);
	}

	vrs_memo_json(array(
		'ok' => true,
		'srl' => $srl,
		'changed' => $changed,
		'results' => $results,
		'backup' => $backup,
		'sha1_before' => sha1($orig),
		'sha1_after' => sha1($content),
		'pruned' => vrs_memo_backup_prune($srl, 30),
	));
}

/* ------------------------------------------------------------------ 저장 */
if ($method === 'POST')
{
	$items_in = isset($input['items']) ? $input['items'] : null;
	if (!is_array($items_in))
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모 항목이 올바르지 않습니다.'), 400);
	}
	if (count($items_in) > VRS_MEMO_MAX_ITEMS)
	{
		vrs_memo_json(array('ok' => false, 'message' => '메모는 최대 ' . VRS_MEMO_MAX_ITEMS . '개까지 저장할 수 있습니다.'), 400);
	}

	$items = vrs_memo_clean_items($items_in);
	$now = time();
	$data = array('srl' => $srl, 'updated' => $now, 'items' => $items);

	if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir))
	{
		vrs_memo_json(array('ok' => false, 'message' => '저장 폴더를 만들지 못했습니다.'), 500);
	}
	/* 외부에서 곧바로 읽지 못하게 한다 (한 번만 만든다) */
	$ht = $dir . '/.htaccess';
	if (!is_file($ht))
	{
		@file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
		@chmod($ht, 0644);
	}

	$tmp = $file . '.' . getmypid() . '.tmp';
	$written = @file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE));
	if ($written === false)
	{
		vrs_memo_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
	}
	@chmod($tmp, 0644);
	if (!@rename($tmp, $file))
	{
		@unlink($tmp);
		vrs_memo_json(array('ok' => false, 'message' => '저장하지 못했습니다.'), 500);
	}

	vrs_memo_json(array(
		'ok' => true,
		'srl' => $srl,
		'updated' => $now,
		'items' => $items,
	));
}

/* ------------------------------------------------------------------ 읽기 */
$updated = 0;
$items = array();
if (is_file($file))
{
	$raw = @file_get_contents($file);
	if ($raw !== false && $raw !== '')
	{
		$saved = json_decode($raw, true);
		if (is_array($saved))
		{
			$updated = (int)($saved['updated'] ?? 0);
			if (isset($saved['items']) && is_array($saved['items']))
			{
				$items = vrs_memo_clean_items($saved['items']);
			}
		}
	}
}

$prev_file = vrs_memo_prev_file($srl);
vrs_memo_json(array(
	'ok' => true,
	'srl' => $srl,
	'updated' => $updated,
	'items' => $items,
	'can_undo' => is_file($prev_file),
	'undo_at' => is_file($prev_file) ? (int)@filemtime($prev_file) : 0,
));
