/* KCL 처음 사용 안내 (튜토리얼) — KOREA CONTENTS LAB 공용 모듈
   사용: KCLTour.run('앱키', [{sel:'#id', title:'제목', text:'설명'}...], {force:false, done:fn})
   - 처음 한 번만 자동으로 뜨고, 다시 보려면 force:true 로 부릅니다.
   - sel 이 없거나 화면에 안 보이면 가운데 안내 카드로 보여 줍니다.
   - 외부 서버에 아무것도 보내지 않습니다(기기 안 localStorage 만 사용). */
(function(){
  if(window.KCLTour)return;
  var CSS='.kt-dim{position:fixed;inset:0;z-index:2147483600;background:rgba(8,12,24,.55)}'+
  '.kt-hole{position:fixed;z-index:2147483601;border-radius:12px;box-shadow:0 0 0 4px #ffb020,0 0 0 9999px rgba(8,12,24,.55);pointer-events:none;transition:all .2s}'+
  '.kt-box{position:fixed;z-index:2147483602;max-width:min(340px,calc(100vw - 24px));background:#fff;color:#1e2b2f;border-radius:14px;padding:16px 16px 12px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:15px/1.55 "Pretendard","Noto Sans KR",system-ui,sans-serif}'+
  '.kt-step{font-size:12px;font-weight:700;color:#137a77;margin-bottom:4px}'+
  '.kt-t{font-size:17px;font-weight:800;margin:0 0 6px}'+
  '.kt-x{margin:0 0 12px;white-space:pre-line}'+
  '.kt-row{display:flex;gap:8px;justify-content:flex-end;align-items:center}'+
  '.kt-row .kt-skip{margin-right:auto;background:none;border:0;color:#6b7672;font:inherit;font-size:13px;text-decoration:underline;cursor:pointer;padding:6px 2px}'+
  '.kt-b{border:0;border-radius:10px;padding:9px 14px;font:inherit;font-weight:700;cursor:pointer;background:#e9eef0;color:#1e2b2f}'+
  '.kt-b.p{background:#137a77;color:#fff}'+
  '.kt-dots{display:flex;gap:4px;margin:0 0 10px}.kt-dots i{width:7px;height:7px;border-radius:50%;background:#d3dbde}.kt-dots i.on{background:#137a77}';
  function css(){if(document.getElementById('kt-css'))return;var s=document.createElement('style');s.id='kt-css';s.textContent=CSS;document.head.appendChild(s);}
  function seen(k){try{return localStorage.getItem('kclTour:'+k)==='1';}catch(e){return false;}}
  function mark(k){try{localStorage.setItem('kclTour:'+k,'1');}catch(e){}}
  function vis(el){if(!el)return false;var r=el.getBoundingClientRect();return r.width>0&&r.height>0;}
  var cur=null;
  function close(){if(!cur)return;['dim','hole','box'].forEach(function(n){cur[n]&&cur[n].remove();});document.removeEventListener('keydown',cur.key);window.removeEventListener('resize',cur.place);var d=cur.done;cur=null;if(d)try{d();}catch(e){}}
  function run(key,steps,opt){
    opt=opt||{};
    if(!steps||!steps.length)return false;
    if(!opt.force&&seen(key))return false;
    if(cur)close();
    css();mark(key);
    var dim=document.createElement('div');dim.className='kt-dim';
    var hole=document.createElement('div');hole.className='kt-hole';
    var box=document.createElement('div');box.className='kt-box';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','사용 안내');
    document.body.appendChild(dim);document.body.appendChild(hole);document.body.appendChild(box);
    var i=0;
    cur={dim:dim,hole:hole,box:box,done:opt.done};
    function place(){
      var s=steps[i],el=s.sel?document.querySelector(s.sel):null;
      if(el&&vis(el)){
        el.scrollIntoView({block:'center',behavior:'instant'});
        var r=el.getBoundingClientRect(),p=6;
        hole.style.display='block';dim.style.background='transparent';
        hole.style.left=(r.left-p)+'px';hole.style.top=(r.top-p)+'px';hole.style.width=(r.width+p*2)+'px';hole.style.height=(r.height+p*2)+'px';
        var bw=box.offsetWidth,bh=box.offsetHeight,vw=innerWidth,vh=innerHeight;
        var top=r.bottom+14; if(top+bh>vh-8)top=r.top-bh-14; if(top<8)top=Math.max(8,vh-bh-12);
        var left=Math.min(Math.max(12,r.left+r.width/2-bw/2),vw-bw-12);
        box.style.top=top+'px';box.style.left=left+'px';
      }else{
        hole.style.display='none';dim.style.background='';
        box.style.top=Math.max(12,(innerHeight-box.offsetHeight)/2)+'px';box.style.left=Math.max(12,(innerWidth-box.offsetWidth)/2)+'px';
      }
    }
    function draw(){
      var s=steps[i],last=i===steps.length-1;
      box.innerHTML='<div class="kt-step">'+(opt.label||'처음 사용 안내')+' · '+(i+1)+'/'+steps.length+'</div>'+
        '<div class="kt-dots">'+steps.map(function(_,j){return '<i class="'+(j<=i?'on':'')+'"></i>';}).join('')+'</div>'+
        '<p class="kt-t"></p><p class="kt-x"></p>'+
        '<div class="kt-row"><button class="kt-skip" type="button">안내 닫기</button>'+(i?'<button class="kt-b" type="button" data-k="prev">이전</button>':'')+
        '<button class="kt-b p" type="button" data-k="next">'+(last?(opt.endLabel||'시작하기'):'다음')+'</button></div>';
      box.querySelector('.kt-t').textContent=s.title;box.querySelector('.kt-x').textContent=s.text;
      box.querySelector('.kt-skip').onclick=close;
      box.querySelector('[data-k="next"]').onclick=function(){if(last)close();else{i++;draw();}};
      var pv=box.querySelector('[data-k="prev"]');if(pv)pv.onclick=function(){i--;draw();};
      place();box.querySelector('[data-k="next"]').focus();
    }
    cur.place=place;
    cur.key=function(e){if(e.key==='Escape')close();};
    document.addEventListener('keydown',cur.key);window.addEventListener('resize',place);
    dim.onclick=close;
    draw();
    return true;
  }
  /* 화면 구석에 '사용법' 버튼을 달고, 처음 온 사람에게는 안내를 한 번 자동으로 보여 줍니다. */
  function help(key,steps,opt){
    opt=opt||{};
    function go(force){run(key,typeof steps==='function'?steps():steps,{force:force,label:opt.label,endLabel:opt.endLabel});}
    function add(){
      css();
      if(!document.getElementById('kt-fab-css')){var st=document.createElement('style');st.id='kt-fab-css';st.textContent='.kt-fab{position:fixed;z-index:2147483590;bottom:calc('+(opt.offset||14)+'px + env(safe-area-inset-bottom));'+(opt.side==='right'?'right':'left')+':14px;border:0;border-radius:999px;padding:9px 14px;background:#137a77;color:#fff;font:700 14px/1 "Pretendard","Noto Sans KR",system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3);cursor:pointer}.kt-fab:focus-visible{outline:3px solid #ffb020}@media print{.kt-fab{display:none}}';document.head.appendChild(st);}
      if(!opt.noButton&&!document.getElementById('kt-fab-'+key)){var b=document.createElement('button');b.type='button';b.className='kt-fab';b.id='kt-fab-'+key;b.textContent='? 사용법';b.setAttribute('aria-label','사용법 보기');b.onclick=function(){go(true);};document.body.appendChild(b);
        if(opt.showOn)setInterval(function(){b.style.display=vis(document.querySelector(opt.showOn))?'':'none';},700);}
      if(!seen(key))setTimeout(function(){go(false);},opt.delay||700);
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',add);else add();
    return go;
  }
  window.KCLTour={run:run,help:help,close:close,seen:seen,reset:function(k){try{localStorage.removeItem('kclTour:'+k);}catch(e){}}};
})();
