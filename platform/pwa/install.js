// Standalone edition only. Never install from an embedded game.
(()=>{
  'use strict';
  if(window.top!==window.self)return;
  const section=document.createElement('section');
  section.id='offline-app';
  section.innerHTML=`<div class="row"><span>添加到主屏幕</span><small role="status" id="offline-status">正在准备离线资源…</small></div>
    <div class="actions"><button id="install-game" hidden>安装游戏</button><button id="retry-cache" hidden>重新缓存</button></div>
    <p class="help" id="offline-help"></p>`;
  document.getElementById('scroll').append(section);
  const status=document.getElementById('offline-status');
  const info=document.getElementById('offline-help');
  const button=document.getElementById('install-game');
  const retry=document.getElementById('retry-cache');
  const installed=matchMedia('(display-mode: standalone)');
  let prompt,added=false,registration;
  function instructions(){
    const launched=installed.matches||navigator.standalone||added;
    section.querySelector('.row span').textContent=launched?'离线游玩':'添加到主屏幕';
    button.hidden=!prompt||launched;
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
    info.textContent=launched?'清除网站数据会移除本机进度，请定期备份。':
      (ios?'在 Safari 点「分享 → 添加到主屏幕」。':prompt?'安装后可从桌面直接打开。':'在浏览器菜单选择「安装应用」或「添加到主屏幕」。')+
      '首次从桌面打开请保持联网。不同入口可能不共享存档，请先导出备份。';
  }
  instructions();
  if(!isSecureContext||!('serviceWorker' in navigator)){
    status.textContent='暂不支持离线缓存';
    info.textContent='请使用 HTTPS 或本机 localhost 地址，在支持离线缓存的浏览器中打开。';
    return;
  }
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();prompt=e;instructions();});
  addEventListener('appinstalled',()=>{added=true;prompt=null;instructions();});
  button.onclick=async()=>{
    const ticket=prompt;
    if(!ticket)return;
    prompt=null;instructions();
    try{await ticket.prompt();await ticket.userChoice;}catch(_){instructions();}
  };
  function failed(){
    status.textContent='缓存未完成';
    retry.hidden=false;
    info.textContent='联网后重试，并检查可用空间。仍可在线游玩。';
  }
  async function check(){
    const active=registration?.active;
    if(!active)return;
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>{channel.port1.close();failed();},30000);
    channel.port1.onmessage=({data})=>{
      clearTimeout(timeout);channel.port1.close();
      if(!data){failed();return;}
      status.textContent=registration?.waiting?'下次关闭全部窗口后更新':'已可离线游玩';
      retry.hidden=true;
      instructions();
    };
    active.postMessage('check-offline',[channel.port2]);
  }
  const observed=new WeakSet();
  function observe(){
    const current=registration;
    const worker=current?.installing;
    // register() and updatefound may expose the very same installing worker.
    if(!worker||observed.has(worker))return;
    observed.add(worker);
    worker.addEventListener('statechange',()=>{
      if(!current||registration!==current)return;
      if(worker.state==='activated')check();
      if(worker.state==='installed'&&registration.active)status.textContent='关闭全部游戏窗口后更新';
      if(worker.state==='redundant'){
        if(registration.active)status.textContent='更新失败，保留离线版';
        else{registration=null;failed();}
      }
    });
  }
  async function start(){
    retry.hidden=true;
    status.textContent='正在准备离线资源…';
    try{
      if(!registration){
        registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
        registration.addEventListener('updatefound',observe);
        observe();
      }else await registration.update();
      if(registration?.active)await check();
      else if(!registration?.installing&&!registration?.waiting){registration=null;failed();}
    }catch(_){failed();}
  }
  retry.onclick=start;
  addEventListener('online',()=>{if(!retry.hidden)start();});
  const boot=document.getElementById('boot');
  if(boot.hidden)start();
  else{
    const observer=new MutationObserver(()=>{if(boot.hidden){observer.disconnect();start();}});
    observer.observe(boot,{attributes:true,attributeFilter:['hidden']});
  }
})();
