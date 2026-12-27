(()=>{
const names=['THA','THAM','THAK','THEEM','THAA','THOM','SHARP','DEEP'];
const tones=[[175,65,.20,'triangle'],[115,48,.34,'sine'],[250,90,.075,'square'],[310,130,.42,'sine'],[135,55,.25,'triangle'],[78,34,.48,'sine'],[390,120,.06,'square'],[58,25,.55,'sine']];
let volume=.8,mode='mix',selected=0,recording=false,events=[],start=0,timers=[],metroTimer=null,metroOn=false;
const $=id=>document.getElementById(id);
const samples=Array(8).fill(null);
const synthBuffers=Array(8).fill(null);
let audioCtx=null,tickBuffer=null,audioReady=Promise.resolve(false);
function makeWav(freq,end,duration,shape){
 const rate=22050,count=Math.floor(rate*duration),buffer=new ArrayBuffer(44+count*2),v=new DataView(buffer);
 const put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))};
 put(0,'RIFF');v.setUint32(4,36+count*2,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,count*2,true);
 let phase=0;
 for(let i=0;i<count;i++){
  const t=i/rate,frac=i/Math.max(1,count-1),f=freq*Math.pow(end/freq,frac);
  phase+=2*Math.PI*f/rate;
  let wave=Math.sin(phase);
  if(shape==='square')wave=wave>=0?1:-1;
  if(shape==='triangle')wave=2/Math.PI*Math.asin(Math.sin(phase));
  const env=Math.min(1,t/.008)*Math.exp(-t/(duration*.24));
  const noise=(Math.sin(i*12.9898)*43758.5453%1)*Math.exp(-t/.035)*.10;
  const value=Math.max(-1,Math.min(1,(wave*.78+noise)*env*.82));
  v.setInt16(44+i*2,Math.round(value*32767),true);
 }
 const bytes=new Uint8Array(buffer);let binary='';
 for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
 return 'data:audio/wav;base64,'+btoa(binary);
}
const synthSources=tones.map(t=>makeWav(...t));
const tickSource=makeWav(1050,900,.045,'sine');
function status(message){const s=$('audioStatus');if(s)s.textContent=message}
function decodeDataUrl(src){
 const comma=src.indexOf(',');
 const raw=atob(src.slice(comma+1));
 const bytes=new Uint8Array(raw.length);
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 return audioCtx.decodeAudioData(bytes.buffer);
}
function initAudio(){
 const AudioContextClass=window.AudioContext||window.webkitAudioContext;
 if(!AudioContextClass){status('This Android WebView does not support low-latency audio.');return Promise.resolve(false)}
 try{
  audioCtx=new AudioContextClass({latencyHint:'interactive'});
  audioReady=Promise.all(synthSources.map((src,i)=>decodeDataUrl(src).then(buffer=>{synthBuffers[i]=buffer})).concat([
   decodeDataUrl(tickSource).then(buffer=>{tickBuffer=buffer})
  ])).then(()=>{status('Low-latency audio ready. Tap a pad.');return true}).catch(error=>{
   status('Could not prepare audio. Close and reopen the app, then try again.');
   return false;
  });
  return audioReady;
 }catch(error){status('Audio engine could not start on this device.');return Promise.resolve(false)}
}
function unlockAudio(){
 if(audioCtx&&audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});
}
document.addEventListener('pointerdown',unlockAudio,{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)unlockAudio()});
function fireBuffer(buffer,gainValue){
 if(!audioCtx||!buffer)return;
 const source=audioCtx.createBufferSource();
 const gain=audioCtx.createGain();
 source.buffer=buffer;
 gain.gain.setValueAtTime(gainValue,audioCtx.currentTime);
 source.connect(gain);
 gain.connect(audioCtx.destination);
 source.start(0);
 source.onended=()=>{source.disconnect();gain.disconnect()};
}
function update(){
 $('count').textContent=events.length+' strokes · Event recording only, not audio export.';
 $('play').disabled=!events.length||recording;
}
async function play(i,replay=false){
 if(!replay&&recording)events.push({pad:i,time:performance.now()-start});
 const ready=await audioReady;
 if(!ready||!audioCtx){status('Audio is still preparing. Please tap again in a moment.');update();return}
 if(audioCtx.state==='suspended')await audioCtx.resume();
 const buffer=mode!=='synth'&&samples[i]?samples[i].buffer:(mode==='samples'?null:synthBuffers[i]);
 if(!buffer){status('No recording loaded for '+names[i]+'. Load a real Parai recording or choose SYNTH ONLY.');update();return}
 fireBuffer(buffer,volume);
 const b=document.querySelector('[data-pad="'+i+'"]');
 b.classList.add('active');setTimeout(()=>b.classList.remove('active'),110);
 update();
}
document.querySelectorAll('.pad').forEach(b=>{
 const i=+b.dataset.pad;
 b.addEventListener('click',()=>{play(i);selected=i;renderSamples()});
 b.addEventListener('contextmenu',e=>e.preventDefault());
});
$('bpm').oninput=e=>$('bpmValue').textContent=e.target.value;
$('volume').oninput=e=>{volume=+e.target.value/100;$('volValue').textContent=e.target.value+'%'};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
 mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));
 status(mode==='samples'?'Samples only: load recordings for each pad.':mode==='synth'?'Synth approximation only.':'Synth approximation + your loaded recordings.');
});
$('effect').onchange=e=>{if(e.target.value!=='dry')status('Room effects are not available in this low-latency playback update.')};
function db(){return new Promise((res,rej)=>{const q=indexedDB.open('ParaiPadSamples',1);q.onupgradeneeded=()=>q.result.createObjectStore('samples');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function saveSample(i,item){
 try{const d=await db(),tx=d.transaction('samples','readwrite'),store=tx.objectStore('samples');if(item)store.put({src:item.src,name:item.name},i);else store.delete(i);await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}catch(e){}
}
function renderSamples(){
 $('samples').replaceChildren();
 samples.forEach((s,i)=>{
  const row=document.createElement('div');row.className='sample';
  const span=document.createElement('span');span.textContent=names[i]+' · '+(s?s.name:'No sample');
  const btn=document.createElement('button');btn.textContent=s?'REMOVE':'SELECT';
  btn.onclick=()=>{selected=i;if(s){samples[i]=null;saveSample(i,null);renderSamples()}else $('upload').click()};
  row.append(span,btn);$('samples').append(row);
 });
}
$('upload').onchange=e=>{
 const file=e.target.files[0];if(!file)return;
 const reader=new FileReader();
 reader.onload=async()=>{
  try{
   await audioReady;
   const buffer=await decodeDataUrl(reader.result);
   samples[selected]={src:reader.result,name:file.name,buffer};
   await saveSample(selected,samples[selected]);renderSamples();status('Recording loaded and pre-decoded for '+names[selected]+'.');
  }catch(error){status('Could not decode this recording. Try a WAV or MP3 file.')}
 };
 reader.onerror=()=>status('Could not read that audio file. Try WAV or MP3.');
 reader.readAsDataURL(file);e.target.value='';
};
async function restore(){
 try{
  const d=await db(),store=d.transaction('samples','readonly').objectStore('samples');
  const keys=await new Promise((res,rej)=>{const q=store.getAllKeys();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});
  for(const i of keys){
   const item=await new Promise(res=>{const q=d.transaction('samples','readonly').objectStore('samples').get(i);q.onsuccess=()=>res(q.result)});
   if(item&&item.src){try{const buffer=await decodeDataUrl(item.src);samples[+i]={src:item.src,name:item.name,buffer}}catch(e){}}
  }
  renderSamples();
 }catch(e){}
}
$('record').onclick=()=>{
 if(!recording){events=[];start=performance.now();recording=true;$('record').textContent='■ STOP';$('status').textContent='RECORDING'}
 else{recording=false;$('record').textContent='● RECORD';$('status').textContent='NOT RECORDING'}
 update();
};
$('play').onclick=()=>{
 timers.forEach(clearTimeout);
 events.forEach(ev=>timers.push(setTimeout(()=>play(ev.pad,true),ev.time)));
 if(events.length)timers.push(setTimeout(update,events[events.length-1].time+300));
};
$('clear').onclick=()=>{
 recording=false;events=[];timers.forEach(clearTimeout);$('record').textContent='● RECORD';$('status').textContent='NOT RECORDING';update();
};
function tick(){if(tickBuffer)fireBuffer(tickBuffer,volume)}
function setMetro(){clearInterval(metroTimer);if(metroOn){tick();metroTimer=setInterval(tick,60000/+ $('bpm').value)}}
$('metro').onclick=()=>{metroOn=!metroOn;$('metro').textContent='METRONOME '+(metroOn?'ON':'OFF');setMetro()};
$('bpm').onchange=()=>{if(metroOn)setMetro()};
renderSamples();initAudio().then(restore);update();
})();