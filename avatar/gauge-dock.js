'use strict';
(()=>{
const SYS='bat-gauge-v1',$=id=>document.getElementById(id);
const DEF={s1:10,s2:25,max:50,server:'https://nicolive-comment-overlay.onrender.com',pos:'bottom',show:true,volume:60,charMotion:true,enabled:true};
let cfg=DEF;try{cfg={...DEF,...JSON.parse(localStorage.getItem(SYS+'-dockcfg')||'{}')}}catch{}
const req=(t,d)=>window.batVoiceOBS?window.batVoiceOBS.request(t,d):Promise.reject(new Error('OBS未接続'));
const send=data=>req('BroadcastCustomEvent',{eventData:{system:SYS,...data}}).catch(e=>note(e.message));
function note(t){$('gStatus').textContent=t}
function fill(){$('gS1').value=cfg.s1;$('gS2').value=cfg.s2;$('gMax').value=cfg.max;$('gServer').value=cfg.server;$('gPos').value=cfg.pos;$('gShow').checked=cfg.show;$('gOn').checked=cfg.enabled!==false;$('gChar').checked=cfg.charMotion!==false;$('gVol').value=cfg.volume;$('gVolV').textContent=cfg.volume+'%'}
function read(){const s1=Math.max(1,parseInt($('gS1').value)||1),s2=Math.max(s1+1,parseInt($('gS2').value)||s1+1),max=Math.max(s2+1,parseInt($('gMax').value)||s2+1);
 cfg={s1,s2,max,server:$('gServer').value.trim(),pos:$('gPos').value,show:$('gShow').checked,enabled:$('gOn').checked,charMotion:$('gChar').checked,volume:Number($('gVol').value)};try{localStorage.setItem(SYS+'-dockcfg',JSON.stringify(cfg))}catch{}fill();return cfg}
function apply(){send({kind:'config',cfg:read()});note('設定を反映しました')}
function init(){if(!$('gS1'))return;fill();
 $('gSave').onclick=apply;['gPos','gShow','gChar'].forEach(i=>$(i).onchange=apply);$('gOn').onchange=async()=>{apply();const on=$('gOn').checked;try{const sc=(await req('GetCurrentProgramScene',{})).currentProgramSceneName;const items=(await req('GetSceneItemList',{sceneName:sc})).sceneItems;const h=new URLSearchParams(location.hash.slice(1)),base=new URL('gauge.html',location.href).href.split('?')[0],tail='?v='+Date.now()+'#port='+(h.get('port')||4455)+'&p='+encodeURIComponent(h.get('p')||'');for(const [n,q] of [['BAT コメントゲージ',''],['BAT コメントゲージ（文字）','&layer=text']]){const it=items.find(x=>x.sourceName===n);await req('SetInputSettings',{inputName:n,inputSettings:{url:on?base+tail.replace('#',q+'#'):'about:blank'},overlay:true}).catch(()=>{});if(it)await req('SetSceneItemEnabled',{sceneName:sc,sceneItemId:it.sceneItemId,sceneItemEnabled:on});await req('SetInputMute',{inputName:n,inputMuted:!on}).catch(()=>{})}if(on)setTimeout(()=>send({kind:'config',cfg:read()}),5000);note(on?'ゲージを再開しました':'ゲージを完全に止めました')}catch(e){note(e.message)}};$('gVol').oninput=()=>{$('gVolV').textContent=$('gVol').value+'%'};$('gVol').onchange=apply;
 for(const b of document.querySelectorAll('[data-gtest]'))b.onclick=()=>send({kind:'test',stage:Number(b.dataset.gtest),pattern:$('gPat').value||undefined});
 $('gAdd').onclick=()=>send({kind:'add',n:1});$('gAdd5').onclick=()=>send({kind:'add',n:5});$('gReset').onclick=()=>send({kind:'reset'});
 window.addEventListener('bat-gauge-status',e=>{const d=e.detail;if(d.kind!=='status')return;$('gNow').textContent=d.count+' / '+d.cfg.max})}
init();
})();
