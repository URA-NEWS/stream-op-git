'use strict';
const {spawn}=require('node:child_process');
// Keep the existing +32% pitch/formants and speech duration, using continuous PCM processing.
class StreamingPitch {
 constructor(output,error){this.output=output;this.error=error;this.jobs=new Set();this.active=null;}
 create(){
  const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-f','s16le','-ar','24000','-ac','1','-probesize','32','-analyzeduration','0','-blocksize','4096','-i','pipe:0','-af','rubberband=tempo=1:pitch=1.32:formant=shifted:transients=smooth:detector=soft:smoothing=on:pitchq=quality','-flush_packets','1','-f','s16le','-ar','24000','-ac','1','-blocksize','4800','pipe:1'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const job={child,pending:Buffer.alloc(0),valid:true,ended:false,resolve:null};job.done=new Promise(r=>job.resolve=r);this.jobs.add(job);this.active=job;
  child.stderr.on('data',()=>{});child.stdin.on('error',()=>{});
  child.stdout.on('data',part=>{if(!job.valid)return;const bytes=Buffer.concat([job.pending,part]),length=bytes.length-bytes.length%2;job.pending=Buffer.from(bytes.subarray(length));if(!length)return;const pcm=new Int16Array(length/2);for(let i=0;i<pcm.length;i++)pcm[i]=Math.max(-29162,Math.min(29162,bytes.readInt16LE(i*2)));this.output(pcm);});
  const finish=()=>{this.jobs.delete(job);job.resolve();};
  child.on('error',()=>{if(job.valid){job.valid=false;this.error('Character audio processor unavailable');}finish();});
  child.on('close',code=>{if(job.valid&&code!==0)this.error('Character audio processing failed');finish();});
  return job;
 }
 push(pcm){const job=this.active&&!this.active.ended?this.active:this.create();if(!job.valid)return;if(job.child.stdin.writableLength>48000*30){this.error('Character audio processing delayed');return;}job.child.stdin.write(Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength));}
 async finish(){const job=this.active;if(!job)return;this.active=null;job.ended=true;job.child.stdin.end();await job.done;}
 reset(){this.active=null;for(const job of this.jobs){job.valid=false;job.child.kill();job.resolve();}this.jobs.clear();}
}
module.exports={StreamingPitch};

