(()=>{
'use strict';
const PAD_NAMES=['THA','THAM','THAK','THEEM','THAA','THOM','SHARP','DEEP'];
const TONES=[[175,65,.20,'triangle'],[115,48,.34,'sine'],[250,90,.075,'square'],[310,130,.42,'sine'],[135,55,.25,'triangle'],[78,34,.48,'sine'],[390,120,.06,'square'],[58,25,.55,'sine']];
const $=id=>document.getElementById(id);
let audioCtx=null, audioReady=null, volume=.8, mode='mix', banks=[], candidates={}, samples={}, performances={}, events=[], recording=false, recordStart=0, timers=[], metroTimer=null, metroOn=false, selectedBank='bank-1', selectedPad=0;
const key=(bankId,pad)=>bankId+':'+pad;
function status(msg){$('bankStatus').textContent=msg}
function db(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('ParaiPadSamples',2);
  req.onupgradeneeded=()=>{
   const d=req.result;
   if(!d.objectStoreNames.contains('samples'))d.createObjectStore('samples');
   if(!d.objectStoreNames.contains('banks'))d.createObjectStore('banks',{keyPath:'id'});
   if(!d.objectStoreNames.contains('performances'))d.createObjectStore('performances',{keyPath:'id'});
  };
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
}
async function storePut(name,value,keyValue){
 const d=await db();return new Promise((resolve,reject)=>{
  const tx=d.transaction(name,'readwrite'),s=tx.objectStore(name);
  if(keyValue===undefined)s.put(value);else s.put(value,keyValue);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
 });
}
async function storeGet(name,keyValue){
 const d=await db();return new Promise((resolve,reject)=>{
  const q=d.transaction(name,'readonly').objectStore(name).get(keyValue);
  q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
}
async function storeAll(name){
 const d=await db();return new Promise((resolve,reject)=>{
  const q=d.transaction(name,'readonly').objectStore(name).getAll();
  q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
}
async function storeKeys(name){
 const d=await db();return new Promise((resolve,reject)=>{
  const q=d.transaction(name,'readonly').objectStore(name).getAllKeys();
  q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
}
async function storeDelete(name,k){
 const d=await db();return new Promise((resolve,reject)=>{
  const tx=d.transaction(name,'readwrite');tx.objectStore(name).delete(k);
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
 });
}
function makeWav(freq,end,duration,shape){
 const rate=22050,count=Math.floor(rate*duration),buffer=new ArrayBuffer(44+count*2),v=new DataView(buffer);
 const put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))};
 put(0,'RIFF');v.setUint32(4,36+count*2,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,count*2,true);
 let phase=0;
 for(let i=0;i<count;i++){const t=i/rate,frac=i/Math.max(1,count-1),f=freq*Math.pow(end/freq,frac);phase+=2*Math.PI*f/rate;let wave=Math.sin(phase);if(shape==='square')wave=wave>=0?1:-1;if(shape==='triangle')wave=2/Math.PI*Math.asin(Math.sin(phase));const env=Math.min(1,t/.008)*Math.exp(-t/(duration*.24));const noise=(Math.sin(i*12.9898)*43758.5453%1)*Math.exp(-t/.035)*.1;v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,(wave*.78+noise)*env*.82))*32767),true)}
 return new Blob([buffer],{type:'audio/wav'});
}
const synthBlobs=TONES.map(t=>makeWav(t[0],t[1],t[2],t[3]));
let synthBuffers=[];
async function initAudio(){
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC){status('This device does not support Web Audio.');return false}
 try{
  audioCtx=new AC({latencyHint:'interactive'});
  synthBuffers=await Promise.all(synthBlobs.map(b=>b.arrayBuffer().then(a=>audioCtx.decodeAudioData(a))));
  if(audioCtx.state==='suspended')await audioCtx.resume();
  return true;
 }catch(e){status('Audio engine could not start. Reopen the app and try again.');return false}
}
function unlock(){if(audioCtx&&audioCtx.state==='suspended')audioCtx.resume().catch(()=>{})}
document.addEventListener('pointerdown',unlock,{capture:true,passive:true});
function playBuffer(buffer,gainValue){
 if(!audioCtx||!buffer)return;
 const src=audioCtx.createBufferSource(),gain=audioCtx.createGain();
 src.buffer=buffer;gain.gain.setValueAtTime(gainValue,audioCtx.currentTime);
 src.connect(gain);gain.connect(audioCtx.destination);src.start();
 src.onended=()=>{src.disconnect();gain.disconnect()};
}
async function decodeBlob(blob){const arr=await blob.arrayBuffer();return audioCtx.decodeAudioData(arr)}
function wavFromSegment(buffer,startSec,endSec){
 const rate=buffer.sampleRate,start=Math.max(0,Math.floor(startSec*rate)),end=Math.min(buffer.length,Math.max(start+1,Math.floor(endSec*rate))),n=end-start;
 const out=new ArrayBuffer(44+n*2),v=new DataView(out),put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))};
 put(0,'RIFF');v.setUint32(4,36+n*2,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,n*2,true);
 const channels=[];for(let c=0;c<buffer.numberOfChannels;c++)channels.push(buffer.getChannelData(c));
 let peak=0;for(let i=0;i<n;i++){let x=0;for(let c=0;c<channels.length;c++)x+=channels[c][start+i]/channels.length;peak=Math.max(peak,Math.abs(x))}
 const scale=peak>.98?.98/peak:1;
 for(let i=0;i<n;i++){let x=0;for(let c=0;c<channels.length;c++)x+=channels[c][start+i]/channels.length;x=Math.max(-1,Math.min(1,x*scale));v.setInt16(44+i*2,Math.round(x*32767),true)}
 return new Blob([out],{type:'audio/wav'});
}
function detectHits(buffer){
 const hop=Math.max(1,Math.floor(buffer.sampleRate*.01)),len=Math.ceil(buffer.length/hop),rms=new Float32Array(len),chs=[];
 for(let c=0;c<buffer.numberOfChannels;c++)chs.push(buffer.getChannelData(c));
 let peak=0;
 for(let f=0;f<len;f++){const a=f*hop,b=Math.min(buffer.length,a+hop);let sum=0,count=0;for(let i=a;i<b;i++){let x=0;for(let c=0;c<chs.length;c++)x+=chs[c][i]/chs.length;sum+=x*x;count++}rms[f]=Math.sqrt(sum/Math.max(1,count));peak=Math.max(peak,rms[f])}
 const threshold=Math.max(.008,peak*.095),hits=[];let last=-1;
 for(let i=2;i<len-2;i++){
  const rising=rms[i]>threshold&&rms[i]>rms[i-1]*1.28&&rms[i]>=rms[i+1];
  const time=i*hop/buffer.sampleRate;
  if(rising&&(last<0||time-last>.115)){hits.push(time);last=time}
 }
 return hits;
}
async function saveSample(bankId,pad,blob,name){
 const k=key(bankId,pad);await storePut('samples',{bankId,pad,blob,name},k);
 const buffer=await decodeBlob(blob);samples[k]={blob,name,buffer};renderBanks();
}
async function playPad(bankId,pad,replay){
 const k=key(bankId,pad),item=samples[k];
 if(!replay&&recording)events.push({bankId,pad,time:performance.now()-recordStart});
 if(!audioCtx||audioCtx.state==='suspended')await audioCtx?.resume();
 const buffer=mode==='synth'?synthBuffers[pad]:(item?item.buffer:(mode==='samples'?null:synthBuffers[pad]));
 if(buffer&&mode!=='synth'||buffer&&mode==='synth')playBuffer(buffer,volume);
 else if(mode==='samples')status('No sample in '+bankName(bankId)+' / '+PAD_NAMES[pad]+'. Extract or assign one first.');
 const btn=document.querySelector('[data-bank="'+bankId+'"][data-pad="'+pad+'"]');
 if(btn){btn.classList.add('active');setTimeout(()=>btn.classList.remove('active'),100)}
 updateRecordUI();
}
function bankName(id){const b=banks.find(x=>x.id===id);return b?b.name:id}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderBanks(){
 const host=$('bankList');host.replaceChildren();
 banks.forEach((bank,index)=>{
  const card=document.createElement('article');card.className='bank-card';
  const head=document.createElement('div');head.className='bank-head';
  const title=document.createElement('div');title.innerHTML='<small class="eyebrow">SAMPLE BANK '+String(index+1).padStart(2,'0')+'</small><h3>'+escapeHtml(bank.name)+'</h3>';
  const rename=document.createElement('button');rename.className='quiet';rename.textContent='RENAME';rename.onclick=async()=>{const n=prompt('Name this sample bank',bank.name);if(n&&n.trim()){bank.name=n.trim().slice(0,40);await storePut('banks',bank);renderBanks()}};
  head.append(title,rename);card.append(head);
  const source=document.createElement('div');source.className='source-line';
  const sourceName=performances[bank.id]?.name||'No performance uploaded';
  source.innerHTML='<span>'+escapeHtml(sourceName)+'</span>';
  const upload=document.createElement('label');upload.className='upload small-upload';upload.textContent='UPLOAD PERFORMANCE';
  const file=document.createElement('input');file.type='file';file.accept='audio/*';file.hidden=true;
  upload.append(file);file.onchange=()=>{if(file.files[0])uploadPerformance(bank.id,file.files[0])};
  source.append(upload);card.append(source);
  const grid=document.createElement('div');grid.className='bank-pads';
  PAD_NAMES.forEach((name,pad)=>{
   const k=key(bank.id,pad),btn=document.createElement('button');btn.className='mini-pad';btn.dataset.bank=bank.id;btn.dataset.pad=pad;
   btn.innerHTML='<b>'+name+'</b><small>'+(samples[k]?'SAMPLE LOADED':'SYNTH / EMPTY')+'</small>';
   btn.onclick=()=>{selectedBank=bank.id;selectedPad=pad;playPad(bank.id,pad,false)};
   grid.append(btn);
  });
  card.append(grid);
  const tools=document.createElement('div');tools.className='bank-tools';
  const detect=document.createElement('button');detect.textContent='ANALYSE & EXTRACT';detect.disabled=!performances[bank.id];detect.onclick=()=>extractForBank(bank.id);
  const clear=document.createElement('button');clear.textContent='CLEAR BANK';clear.className='quiet';clear.onclick=()=>clearBank(bank.id);
  tools.append(detect,clear);card.append(tools);
  const candidateHost=document.createElement('div');candidateHost.className='candidates';candidateHost.id='candidates-'+bank.id;
  card.append(candidateHost);host.append(card);
  renderCandidates(bank.id);
 });
}
function renderCandidates(bankId){
 const host=$('candidates-'+bankId);if(!host)return;host.replaceChildren();
 const list=candidates[bankId]||[];
 if(!list.length)return;
 const h=document.createElement('div');h.className='candidate-title';h.textContent='DETECTED HITS — listen and assign';host.append(h);
 list.forEach((item,i)=>{
  const row=document.createElement('div');row.className='candidate';
  const label=document.createElement('span');label.textContent='Hit '+(i+1)+' · '+item.time.toFixed(2)+'s';
  const preview=document.createElement('button');preview.textContent='▶';preview.onclick=()=>playBuffer(item.buffer,volume);
  const select=document.createElement('select');PAD_NAMES.forEach((n,p)=>{const o=document.createElement('option');o.value=String(p);o.textContent=n;select.append(o)});
  const assign=document.createElement('button');assign.textContent='ASSIGN';assign.onclick=async()=>{const pad=+select.value;await saveSample(bankId,pad,item.blob,'Extracted hit '+(i+1));status('Hit '+(i+1)+' assigned to '+bankName(bankId)+' / '+PAD_NAMES[pad]);};
  row.append(label,preview,select,assign);host.append(row);
 });
}
async function uploadPerformance(bankId,file){
 if(!file.type.startsWith('audio/')){status('Choose an audio file.');return}
 try{
  const blob=file.slice(0,file.size,file.type||'audio/*');
  await storePut('performances',{id:bankId,blob,name:file.name,size:file.size});
  performances[bankId]={blob,name:file.name,size:file.size};candidates[bankId]=[];
  renderBanks();status('Performance saved in '+bankName(bankId)+'. Tap ANALYSE & EXTRACT.');
 }catch(e){status('Could not store this recording. Check available phone storage.')}
}
async function extractForBank(bankId){
 const item=performances[bankId];if(!item)return;
 status('Analysing '+item.name+' locally on this device…');
 try{
  const buffer=await decodeBlob(item.blob),hits=detectHits(buffer);
  const found=[];
  hits.slice(0,160).forEach((t,i)=>{
   const start=Math.max(0,t-.025),next=hits[i+1]||t+.72,end=Math.min(buffer.duration,Math.max(start+.08,Math.min(t+.72,next-.025)));
   if(end-start<.06)return;
   const blob=wavFromSegment(buffer,start,end);
   const clip=audioCtx.createBuffer(1,Math.max(1,Math.floor((end-start)*buffer.sampleRate)),buffer.sampleRate);
   const mono=clip.getChannelData(0);
   const a=Math.floor(start*buffer.sampleRate),b=Math.min(buffer.length,a+mono.length);
   for(let j=0;j<b-a;j++){let v=0;for(let c=0;c<buffer.numberOfChannels;c++)v+=buffer.getChannelData(c)[a+j]/buffer.numberOfChannels;mono[j]=v}
   found.push({time:t,blob,buffer:clip});
  });
  candidates[bankId]=found;renderBanks();
  status(found.length+' possible strikes found. Listen and assign them manually; detection is approximate.');
  if(!found.length)status('No clear strikes detected. Try a cleaner recording with less background music.');
 }catch(e){status('Could not analyse this audio. Try a WAV or MP3 recording.')}
}
async function clearBank(bankId){
 if(!confirm('Delete this bank’s uploaded performance and its eight samples?'))return;
 for(let p=0;p<8;p++){await storeDelete('samples',key(bankId,p)).catch(()=>{});delete samples[key(bankId,p)]}
 await storeDelete('performances',bankId).catch(()=>{});delete performances[bankId];delete candidates[bankId];renderBanks();status('Bank cleared.');
}
async function addBank(){
 const id='bank-'+Date.now(),bank={id,name:'New Sample Bank '+(banks.length+1)};
 banks.push(bank);await storePut('banks',bank);renderBanks();status('New sample bank created.');
}
function updateRecordUI(){
 $('eventCount').textContent=events.length+' pad events recorded';
 $('playPattern').disabled=!events.length||recording;
}
$('addBank').onclick=addBank;
$('volume').oninput=e=>{volume=+e.target.value/100;$('volValue').textContent=e.target.value+'%'};
$('bpm').oninput=e=>$('bpmValue').textContent=e.target.value;
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));status(mode==='samples'?'Samples-only mode.':mode==='synth'?'Synth approximation mode.':'Loaded samples with synth fallback.')});
$('recordPattern').onclick=()=>{if(!recording){events=[];recordStart=performance.now();recording=true;$('recordPattern').textContent='■ STOP';$('recordState').textContent='RECORDING'}else{recording=false;$('recordPattern').textContent='● RECORD';$('recordState').textContent='NOT RECORDING'}updateRecordUI()};
$('playPattern').onclick=()=>{timers.forEach(clearTimeout);events.forEach(ev=>timers.push(setTimeout(()=>playPad(ev.bankId,ev.pad,true),ev.time)));timers.push(setTimeout(updateRecordUI,(events[events.length-1]?.time||0)+300))};
$('clearPattern').onclick=()=>{recording=false;events=[];timers.forEach(clearTimeout);$('recordPattern').textContent='● RECORD';$('recordState').textContent='NOT RECORDING';updateRecordUI()};
function metroTick(){const b=audioCtx?.createOscillator(),g=audioCtx?.createGain();if(!b||!g)return;b.frequency.value=1000;g.gain.setValueAtTime(.12,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+.04);b.connect(g);g.connect(audioCtx.destination);b.start();b.stop(audioCtx.currentTime+.045)}
function setMetro(){clearInterval(metroTimer);if(metroOn){metroTick();metroTimer=setInterval(metroTick,60000/+ $('bpm').value)}}
$('metro').onclick=()=>{metroOn=!metroOn;$('metro').textContent='METRONOME '+(metroOn?'ON':'OFF');setMetro()};
$('bpm').onchange=()=>{if(metroOn)setMetro()};
$('onlineAnalysis').onchange=()=>{status('Online advanced analysis is not connected in this build. Local extraction works offline; no audio is uploaded.')};
async function restore(){
 try{
  const d=await db();
  let saved=await storeAll('banks');
  if(!saved.length){saved=[1,2,3,4].map((n)=>({id:'bank-'+n,name:'Sample Bank '+String(n).padStart(2,'0')}));for(const b of saved)await storePut('banks',b)}
  banks=saved;
  const p=await storeAll('performances');p.forEach(x=>performances[x.id]=x);
  const keys=await storeKeys('samples');
  for(const k of keys){
   if(typeof k==='number'){
    const old=await storeGet('samples',k);
    if(old&&old.blob)await storePut('samples',{bankId:'bank-1',pad:k,blob:old.blob,name:old.name},key('bank-1',k));
    else if(old&&old.src){const raw=atob(old.src.split(',')[1]),arr=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)arr[i]=raw.charCodeAt(i);const blob=new Blob([arr],{type:'audio/wav'});await storePut('samples',{bankId:'bank-1',pad:k,blob,name:old.name},key('bank-1',k))}
    await storeDelete('samples',k);
   }else{
    const item=await storeGet('samples',k);if(item&&item.blob){try{samples[k]={blob:item.blob,name:item.name,buffer:await decodeBlob(item.blob)}}catch(e){}}
   }
  }
  renderBanks();status('Offline sample library ready. Four starter banks are available.');
 }catch(e){status('Local storage could not be opened. Check browser storage permissions.')}
}
initAudio().then(ok=>{if(ok)restore()});
updateRecordUI();
})();