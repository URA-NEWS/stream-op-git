'use strict';
const freeGeminiKey=process.env.BAT_GEMINI_API_KEY;delete process.env.BAT_GEMINI_API_KEY;
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),{spawn}=require('node:child_process');
(async()=>{
 const revision=globalThis.BAT_VOICE_REVISION;if(!/^[a-f0-9]{40}$/.test(revision||''))throw Error('Verified revision required');
 const root='https://raw.githubusercontent.com/URA-NEWS/stream-op-git/'+revision+'/';
 const asset='https://raw.githubusercontent.com/URA-NEWS/stream-op-git/708bd84c6ec9cf66e5cff0f123bf28ec573213a2/avatar/';
 const get=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Asset unavailable');return r.text();};
 const [protocolText,policyText,vendor,character,memoryText,pitchSource]=await Promise.all([get(root+'voice-server/gemini-live.mjs'),get(root+'voice-server/voice-policy.json'),get(asset+'vendor/soundtouch.js'),get(asset+'voice-character.js'),get(root+'avatar/voice-memory.js'),get(root+'voice-server/streaming-pitch.cjs')]);
 const protocol=await import('data:text/javascript;base64,'+Buffer.from(protocolText).toString('base64')),policy=JSON.parse(policyText);
 vm.runInThisContext(vendor);vm.runInThisContext(character);vm.runInThisContext(memoryText);const pitchModule={exports:{}};new Function('require','module','exports',pitchSource)(require,pitchModule,pitchModule.exports);const playbackGate=new protocol.PlaybackGate(),dsp=new pitchModule.exports.StreamingPitch(pcm=>emit(pcm),message=>stop(message));
 const config=JSON.parse(fs.readFileSync(process.env.APPDATA+'/obs-studio/plugin_config/obs-websocket/config.json','utf8'));
 const obs=new WebSocket('ws://127.0.0.1:'+config.server_port),pending=new Map(),id='bat-native-'+crypto.randomUUID();
 let sequence=0,session='',api=null,mic=null,heartbeat=null,stopTimer=null,state='off',starting=false,running=false,epoch=0,settings={},memory=BatVoiceMemory.empty(),chunks=Buffer.alloc(0),ignoreAudio=false,readyTimer=null,listeningTimer=null,deadline=0,resumeHandle='',resumeAttempts=0,resumeTimer=null;
 const req=(requestType,requestData={})=>new Promise((resolve,reject)=>{const requestId=String(++sequence),timer=setTimeout(()=>{pending.delete(requestId);reject(Error('OBS timeout'));},7000);pending.set(requestId,{resolve,reject,timer});obs.send(JSON.stringify({op:6,d:{requestType,requestId,requestData}}));});
 const send=data=>{const eventData={system:'bat-voice-v1',sender:id,session,...data};if(['engine-status','input-level','audio-reset'].includes(data.kind))req('CallVendorRequest',{vendorName:'obs-browser',requestType:'emit_event',requestData:{event_name:'bat-voice-display',event_data:eventData}}).catch(()=>{});return req('BroadcastCustomEvent',{eventData}).catch(()=>{});};
 function status(next,message){state=next;send({kind:'engine-status',state,prepared:true,message,provider:'gemini-free'});console.log(JSON.stringify({state,message}));}
 function reset(){clearTimeout(listeningTimer);playbackGate.reset();dsp.reset();send({kind:'audio-reset'});}
 function emit(pcm){if(!pcm?.length)return;playbackGate.queue(pcm.length,Date.now());for(let offset=0;offset<pcm.length;offset+=2400){const part=pcm.subarray(offset,offset+2400);send({kind:'audio',pcm:Buffer.from(part.buffer,part.byteOffset,part.byteLength).toString('base64')});}}
 function stop(message='AI OFF'){epoch++;clearTimeout(resumeTimer);starting=false;running=false;clearTimeout(stopTimer);clearTimeout(readyTimer);mic?.kill();mic=null;if(api){api.onclose=null;api.onerror=null;api.close();api=null;}chunks=Buffer.alloc(0);reset();status('off',message);}
 function ask(text){if(api?.readyState!==1||!running)return;ignoreAudio=false;api.send(JSON.stringify(protocol.textInput(text)));status('thinking','無料AIが考えています');}
 function reconnect(){epoch++;running=false;starting=false;clearTimeout(readyTimer);clearTimeout(stopTimer);mic?.kill();mic=null;api=null;resumeAttempts++;status('connecting','無料AIを再接続しています');resumeTimer=setTimeout(()=>start(true),resumeAttempts*1000);}
 async function start(resuming=false){
  if(running||starting)return;if(!resuming){deadline=Date.now()+15*60000;resumeHandle='';resumeAttempts=0;}if(Date.now()>=deadline)return stop('15分で自動OFF。再開はドックでON');starting=true;const mine=++epoch;if(!resuming)session=crypto.randomUUID();status('connecting','無料Geminiに接続中');
  try{
   if(process.env.BAT_GEMINI_FREE_CONFIRMED!=='true'||!freeGeminiKey)throw Error('無料枠の接続設定が必要です');
   settings=(await req('GetPersistentData',{realm:'OBS_WEBSOCKET_DATA_REALM_PROFILE',slotName:'bat-voice-config-v1'})).slotValue||{};
   const notes=(await req('GetPersistentData',{realm:'OBS_WEBSOCKET_DATA_REALM_PROFILE',slotName:'bat-voice-conversation-memory-v1'})).slotValue;memory=BatVoiceMemory.sanitize(notes?.data||{});
   const d=policy.depths[settings.depth]||policy.depths.medium;
   const socket=new WebSocket('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='+encodeURIComponent(freeGeminiKey));api=socket;
   const ready=new Promise((resolve,reject)=>{
    readyTimer=setTimeout(()=>reject(Error('無料AI接続タイムアウト')),20000);
    socket.onopen=()=>socket.send(JSON.stringify(protocol.setup({resumeHandle,freeTierConfirmed:true,instructions:policy.instructions+'\n'+d.instructions+'\n'+BatVoiceMemory.context(memory)+'\n日本語のみ。高く小さな可愛い、眠たくけだるい架空キャラクターの声で自然に話す。',voice:'Leda'})));
    socket.onmessage=async event=>{
     if(mine!==epoch)return;
     try{const raw=typeof event.data==='string'?event.data:await event.data.text();for(const item of protocol.decode(JSON.parse(raw))){
      if(item.kind==='ready'){clearTimeout(readyTimer);resolve();}if(item.kind==='resume')resumeHandle=item.handle;
      if(item.kind==='error'){reject(Error('無料AI接続エラー '+item.code));stop(item.code===429?'無料枠の上限に達しました。有料へは切り替えません':'無料AI接続エラー '+item.code);}
      if(item.kind==='reset'&&!playbackGate.muted(Date.now())){ignoreAudio=false;reset();status('question','声を聞いています');}
      if(item.kind==='input'&&!playbackGate.muted(Date.now())){ignoreAudio=false;status('thinking','無料AIが考えています');}
      if(item.kind==='audio'&&!ignoreAudio){const b=item.pcm,pcm=new Int16Array(b.length/2);for(let i=0;i<pcm.length;i++)pcm[i]=b.readInt16LE(i*2);dsp.push(pcm);if(state!=='speaking')status('speaking','無料AIが話しています');}
      if(item.kind==='complete'){if(!ignoreAudio)await dsp.finish();if(mine!==epoch||!running)return;clearTimeout(listeningTimer);listeningTimer=setTimeout(()=>{if(mine===epoch&&running)status('listening','話しかけてください');},playbackGate.remaining(Date.now()));console.log(JSON.stringify({responseComplete:true,playbackRemainingMs:Math.round(playbackGate.remaining(Date.now()))}));}
      if(item.kind==='expiring')console.log(JSON.stringify({sessionExpiryNotice:true,willResume:!!resumeHandle}));
     }}catch{reject(Error('無料AI音声処理エラー'));stop('無料AI音声処理エラー');}
    };
    socket.onerror=()=>{if(mine===epoch)console.warn('Free voice transport error');};
    socket.onclose=event=>{if(mine!==epoch)return;if([1000,1001,1006,1011,1012,1013].includes(event.code)&&resumeAttempts<2&&Date.now()<deadline){reconnect();reject(Error('Reconnecting'));}else{reject(Error('無料AI接続終了 '+event.code));stop('無料AI接続終了 '+event.code);}};
   });
   await ready;if(mine!==epoch)return;
   running=true;starting=false;ignoreAudio=false;
   const device=process.env.BAT_COMICA_DEVICE||'マイク (2- Comica_EJoy D10 Pro TX)';
   mic=spawn('ffmpeg',['-hide_banner','-loglevel','error','-f','dshow','-i','audio='+device,'-ac','1','-ar','16000','-f','s16le','pipe:1'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
   mic.stderr.on('data',()=>{});mic.on('error',()=>{if(mine===epoch)stop('Comicaマイクを開けません');});mic.on('exit',()=>{if(mine===epoch&&running)stop('Comicaマイクが切断されました');});
   let meterAt=0;mic.stdout.on('data',chunk=>{if(!running||mine!==epoch||socket.readyState!==1)return;if(socket.bufferedAmount>262144)return stop('音声送信の遅延で停止');chunks=Buffer.concat([chunks,chunk]);while(chunks.length>=3200){const pcm=chunks.subarray(0,3200);chunks=chunks.subarray(3200);socket.send(JSON.stringify(protocol.audioInput(playbackGate.filter(pcm,Date.now()))));if(Date.now()-meterAt>100){meterAt=Date.now();let power=0;for(let i=0;i<pcm.length;i+=2)power+=(pcm.readInt16LE(i)/32768)**2;send({kind:'input-level',level:Math.min(1,Math.sqrt(power/1600)*5)});}}});
   stopTimer=setTimeout(()=>stop('15分で自動OFF。再開はドックでON'),Math.max(1,deadline-Date.now()));status('listening','無料AIとComica接続済み。話しかけてください');
   if(!resuming&&process.argv.includes('--check'))setTimeout(()=>ask('接続テスト。「無料AIの声、届いてる？」とだけ日本語で言って。'),1000);
  }catch(e){if(mine===epoch)stop(e.message);}
 }
 obs.onmessage=async event=>{const m=JSON.parse(event.data);
  if(m.op===0){const hash=x=>crypto.createHash('sha256').update(x).digest('base64'),d={rpcVersion:1,eventSubscriptions:1};if(m.d.authentication)d.authentication=hash(hash(config.server_password+m.d.authentication.salt)+m.d.authentication.challenge);obs.send(JSON.stringify({op:1,d}));}
  if(m.op===7){const p=pending.get(m.d.requestId);if(p){pending.delete(m.d.requestId);clearTimeout(p.timer);m.d.requestStatus.result?p.resolve(m.d.responseData||{}):p.reject(Error('OBS request failed'));}}
  if(m.op===5&&m.d.eventType==='CustomEvent'){const d=m.d.eventData.eventData||m.d.eventData;if(d.system!=='bat-voice-v1'||d.kind!=='command'||d.target!==id)return;if(d.action==='start')start();if(d.action==='stop')stop();if(d.action==='text')ask(d.text);if(d.action==='interrupt'){ignoreAudio=true;reset();status('listening','返答を止めました');}if(d.action==='depth'){settings.depth=d.depth;if(api?.readyState===1)api.send(JSON.stringify({clientContent:{turns:[{role:'user',parts:[{text:'応答方針の変更。これへの返事は不要：'+(policy.depths[d.depth]||policy.depths.medium).instructions}]}],turnComplete:false}}));}}
  if(m.op===2){await req('SetPersistentData',{realm:'OBS_WEBSOCKET_DATA_REALM_PROFILE',slotName:'bat-voice-native-pid',slotValue:process.pid});status('off','無料Geminiの準備完了');heartbeat=setInterval(()=>send({kind:'engine-status',state,prepared:true,provider:'gemini-free',message:state==='off'?'無料AI準備済み。ドックでONにできます。':'無料Gemini接続中'}),1000);if(process.argv.includes('--start'))start();}
 };
 function exit(){clearInterval(heartbeat);stop('接続終了');setTimeout(()=>process.exit(),100);}
 obs.onclose=exit;obs.onerror=exit;process.on('SIGTERM',exit);process.on('SIGINT',exit);
})().catch(()=>{console.error('Free voice bridge setup failed');process.exitCode=1;});

