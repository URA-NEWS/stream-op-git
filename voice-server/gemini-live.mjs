// Pure Gemini protocol adapter. No credentials, network calls or paid fallback.
export const MODEL='gemini-3.8-live';
export function setup({instructions,voice='Leda',freeTierConfirmed=false}={}){
 if(freeTierConfirmed!==true)throw Error('Free tier must be confirmed before connecting');
 return {setup:{model:'models/'+MODEL,generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}},systemInstruction:{parts:[{text:String(instructions||'日本語で短く答える。')}]},inputAudioTranscription:{},outputAudioTranscription:{}}};
}
export function audioInput(pcm){
 if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>32000)throw Error('Invalid mono PCM16 audio chunk');
 return {realtimeInput:{audio:{data:pcm.toString('base64'),mimeType:'audio/pcm;rate=16000'}}};
}
export function textInput(text){
 if(typeof text!=='string'||!text.trim())throw Error('Missing question');
 return {clientContent:{turns:[{role:'user',parts:[{text:text.trim().slice(0,1500)}]}],turnComplete:true}};
}
export function decode(message){
 const events=[];
 if(message.error){events.push({kind:'error',code:Number(message.error.code)||0});return events;}
 if(message.setupComplete)events.push({kind:'ready'});
 const content=message.serverContent;
 if(content){
  if(content.interrupted)events.push({kind:'reset'});
  if(content.inputTranscription?.text)events.push({kind:'input',text:content.inputTranscription.text});
  for(const part of content.modelTurn?.parts||[]){const d=part.inlineData;if(!d||typeof d.data!=='string'||d.data.length>524288)continue;if(!/^audio\/pcm(?:;rate=24000)?$/.test(d.mimeType||''))throw Error('Unexpected output audio format');const pcm=Buffer.from(d.data,'base64');if(pcm.length%2)throw Error('Invalid output PCM');if(pcm.length)events.push({kind:'audio',pcm});}
  if(content.outputTranscription?.text)events.push({kind:'output',text:content.outputTranscription.text});
  if(content.turnComplete)events.push({kind:'complete'});
 }
 if(message.goAway)events.push({kind:'stop'});
 return events;
}

