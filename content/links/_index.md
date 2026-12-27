---
title: 友情链接
type: links
description: 独立博客的朋友们，欢迎来串门
comment: false
---

<div class="friend-box friend-box--notice">
  <h3 class="friend-box__title">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/></svg>
    交换须知
  </h3>
  <p class="friend-lead">欢迎同人、技术、设计、ACG、自媒体等各类<b>健康有特色的独立博客</b>相互串链。先把本站加进你的友链，再来申请。</p>
  <ul class="friend-req">
    <li>全站 HTTPS</li>
    <li>内容健康，无采集</li>
    <li>半年内有更新</li>
    <li>独立域名可访问</li>
    <li>先加本站友链，再提交申请</li>
  </ul>
</div>

<div class="fl-card">
  <div class="fl-hd"><i></i><h3>本站信息</h3><span>Copy &amp; paste</span></div>
  <div class="fl-info" id="fl-info">
    <div class="fl-row"><span class="k">站点名称</span><span class="v">tinkerlog</span><button class="fl-cp" type="button">复制</button></div>
    <div class="fl-row"><span class="k">站点域名</span><span class="v">https://tink.kz.ci</span><button class="fl-cp" type="button">复制</button></div>
    <div class="fl-row"><span class="k">头像</span><span class="v">https://avatars.githubusercontent.com/u/260002524</span><button class="fl-cp" type="button">复制</button></div>
    <div class="fl-row"><span class="k">站点简介</span><span class="v">一个人的自留地</span><button class="fl-cp" type="button">复制</button></div>
  </div>
  <p class="fl-tip">先把本站信息加到你的友链页，再来提交申请。机器人会自动初审，结果回复在你提交的 Issue 里。</p>
  <div class="fl-actions">
    <button class="fl-all" id="fl-all" type="button">
      <svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>
      一键复制 <kbd>YAML</kbd>
    </button>
    <a class="fl-all" href="https://github.com/YrqSpace/YrqSpace.github.io/issues/new?template=friend-request.yml" target="_blank" rel="noopener">
      <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></svg>
      申请友链 <kbd>GitHub</kbd>
    </a>
  </div>
</div>

<script data-pjax>
(function(){
  var box=document.getElementById('fl-info'); if(!box) return;
  function clip(t){
    if(navigator.clipboard&&window.isSecureContext) return navigator.clipboard.writeText(t);
    var a=document.createElement('textarea'); a.value=t; a.style.position='fixed'; a.style.opacity='0';
    document.body.appendChild(a); a.select();
    try{document.execCommand('copy')}catch(e){}
    document.body.removeChild(a); return Promise.resolve();
  }
  function flash(b,t){
    if(!b.dataset.old) b.dataset.old=b.innerHTML;
    b.innerHTML=t; b.classList.add('ok');
    setTimeout(function(){b.innerHTML=b.dataset.old; b.classList.remove('ok')},1600);
  }
  var rows=box.querySelectorAll('.fl-row');
  Array.prototype.forEach.call(rows,function(r){
    var b=r.querySelector('.fl-cp'); if(!b) return;
    b.addEventListener('click',function(){
      clip(r.querySelector('.v').textContent.trim()).then(function(){flash(b,'已复制')});
    });
  });
  var all=document.getElementById('fl-all');
  if(!all) return;
  all.addEventListener('click',function(){
    var m={}; Array.prototype.forEach.call(rows,function(r){
      m[r.querySelector('.k').textContent.trim()]=r.querySelector('.v').textContent.trim();
    });
    var NL=String.fromCharCode(10);
    var md=['- name: '+m['站点名称'],'  url: '+m['站点域名'],'  avatar: '+m['头像'],'  desc: '+m['站点简介']].join(NL);
    clip(md).then(function(){flash(all,'✔ 已复制，粘贴到您的友链配置里')});
  });
})();
</script>

<script data-pjax>
(function () {
  var root = document.getElementById('friend-links-list');
  if (!root) return;
  var target = root.querySelector('[data-friend-links-list]');
  if (!target) return;
  var started = false;

  function start() {
    if (started || !target.querySelector('.flink-group')) return;
    started = true;
    if (root.querySelector('.flink-search')) return;

    var wrap = document.createElement('div');
    wrap.className = 'flink-search';
    wrap.innerHTML = '<i class="solitude fas fa-magnifying-glass" aria-hidden="true"></i>' +
      '<input type="search" placeholder="按名字搜索友链…" aria-label="按名字搜索友链" autocomplete="off">' +
      '<span class="flink-search-empty" hidden>没找到叫这个名字的友链</span>';
    root.insertBefore(wrap, target);

    var input = wrap.querySelector('input');
    var empty = wrap.querySelector('.flink-search-empty');

    function apply() {
      var q = input.value.trim().toLowerCase();
      var anyVisible = false;
      root.querySelectorAll('.flink-group').forEach(function (group) {
        var cards = group.querySelectorAll('.friend-links-track > *');
        var visible = 0;
        cards.forEach(function (card) {
          var nameEl = card.querySelector('.cf-friends-name');
          var name = (nameEl ? nameEl.textContent : '').toLowerCase();
          var ok = !q || name.indexOf(q) !== -1;
          card.style.display = ok ? '' : 'none';
          if (ok) visible++;
        });
        group.style.display = visible ? '' : 'none';
        if (visible) anyVisible = true;
      });
      empty.hidden = !(q && !anyVisible);
    }

    input.addEventListener('input', apply);
  }

  if (target.querySelector('.flink-group')) {
    start();
  } else {
    var observer = new MutationObserver(function () {
      if (target.querySelector('.flink-group')) {
        observer.disconnect();
        start();
      }
    });
    observer.observe(target, { childList: true, subtree: true });
    setTimeout(function () { observer.disconnect(); }, 15000);
  }
})();
</script>
