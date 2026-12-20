<?php
/**
 * MH Viewer — 스킨 PHP 파일들이 함께 쓰는 도우미
 *
 * 위치: modules/board/skins/mh_viewer/vrs_lib.php
 * 이 파일만 직접 열어도 아무 일도 일어나지 않는다(함수 정의만 있다).
 */
if (!defined('VRS_LIB'))
{
	define('VRS_LIB', 1);

	/**
	 * 파일 이름을 추측하지 못하게 만드는 비밀 값.
	 * 라이믹스 인증 키를 쓰고, 없으면 files/config/vrs_key.php 에 한 번 만들어 둔다
	 * (files/config 의 php 파일은 코어 .htaccess 가 웹에서 막는다).
	 */
	function vrs_secret()
	{
		static $secret = null;
		if ($secret !== null)
		{
			return $secret;
		}
		$key = function_exists('config') ? (string)config('crypto.authentication_key') : '';
		if ($key !== '')
		{
			return $secret = $key;
		}
		$file = RX_BASEDIR . 'files/config/vrs_key.php';
		if (is_file($file))
		{
			$saved = include $file;
			if (is_string($saved) && $saved !== '')
			{
				return $secret = $saved;
			}
		}
		$key = bin2hex(random_bytes(32));
		@file_put_contents($file, "<?php\nreturn '" . $key . "';\n");
		return $secret = $key;
	}

	/** 종류(prefix)와 번호(id)로 추측할 수 없는 파일 이름(확장자 제외)을 만든다 */
	function vrs_hash_name($prefix, $id)
	{
		return substr(hash_hmac('sha256', $prefix . ':' . $id, vrs_secret()), 0, 32);
	}

	/** 폴더가 웹에서 곧바로 읽히지 않게 막는다 (아파치 .htaccess + 빈 index.html) */
	function vrs_ensure_deny($dir)
	{
		if (!is_dir($dir))
		{
			return;
		}
		$ht = $dir . '/.htaccess';
		if (!is_file($ht))
		{
			@file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nOrder allow,deny\nDeny from all\n</IfModule>\n");
			@chmod($ht, 0644);
		}
		if (!is_file($dir . '/index.html'))
		{
			@file_put_contents($dir . '/index.html', '');
		}
	}

	/** 글 캐시를 코어 방식 그대로 지운다 (확장변수 캐시까지) */
	function vrs_clear_cache($srl)
	{
		try
		{
			getController('document')->clearDocumentCache((int)$srl);
		}
		catch (\Throwable $e)
		{
			/* 캐시 정리는 실패해도 저장 자체는 유효하다 */
		}
	}

	/** 잠금 파일로 읽기→고치기→쓰기를 한 번에 한 요청만 하게 한다 */
	function vrs_with_lock($file, $callback)
	{
		$lock = @fopen($file . '.lock', 'c');
		if ($lock)
		{
			@flock($lock, LOCK_EX);
		}
		try
		{
			return $callback();
		}
		finally
		{
			if ($lock)
			{
				@flock($lock, LOCK_UN);
				@fclose($lock);
			}
		}
	}
}
