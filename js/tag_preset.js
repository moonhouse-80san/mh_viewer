/* 글쓰기 태그 입력칸 클릭 시 등록된 태그 목록 열기 (skin.xml: tag_preset) */
(function () {
  function init() {
    var input = document.getElementById('tags');
    if (!input) return;
    if (window.tagPresetList) return; /* 태그 프리셋 애드온이 있으면 그쪽이 처리 */

    var presets = [];
    String(input.getAttribute('data-presets') || '').split(/[,\n\r]+/).forEach(function (v) {
      v = v.trim();
      if (v && presets.indexOf(v) < 0) presets.push(v);
    });
    if (!presets.length) return;

    var item = input.closest('.write_author .item') || input.parentNode;
    var box = document.createElement('div');
    box.className = 'tag_preset_box';
    box.style.display = 'none';
    var list = document.createElement('div');
    list.className = 'tag_preset_list';
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'tag_preset_close';
    close.textContent = '닫기';
    box.appendChild(list);
    box.appendChild(close);
    item.parentNode.insertBefore(box, item.nextSibling);

    function getTags() {
      var tags = [];
      String(input.value || '').split(',').forEach(function (v) {
        v = v.trim();
        if (v) tags.push(v);
      });
      return tags;
    }

    function refresh() {
      var cur = getTags();
      Array.prototype.forEach.call(list.children, function (btn) {
        btn.classList.toggle('on', cur.indexOf(btn.getAttribute('data-tag')) > -1);
      });
    }

    presets.forEach(function (tag) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag_preset_item';
      btn.setAttribute('data-tag', tag);
      btn.textContent = tag;
      list.appendChild(btn);
    });

    box.addEventListener('mousedown', function (e) { e.preventDefault(); });

    list.addEventListener('click', function (e) {
      var btn = e.target.closest('.tag_preset_item');
      if (!btn) return;
      var tag = btn.getAttribute('data-tag');
      var cur = getTags();
      var idx = cur.indexOf(tag);
      if (idx > -1) cur.splice(idx, 1);
      else cur.push(tag);
      input.value = cur.join(', ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      refresh();
    });

    close.addEventListener('click', function () { box.style.display = 'none'; });

    function open() {
      refresh();
      box.style.display = 'block';
    }
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    input.addEventListener('input', refresh);
    input.addEventListener('keyup', refresh);

    function outside(e) {
      if (!item.contains(e.target) && !box.contains(e.target)) box.style.display = 'none';
    }
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside, { passive: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
