(()=>{
'use strict';
const PAD_NAMES=['THA','THAM','THAK','THEEM','THAA','THOM','SHARP','DEEP'];
const TONES=[[175,65,.20,'triangle'],[115,48,.34,'sine'],[250,90,.075,'square'],[310,130,.42,'sine'],[135,55,.25,'triangle'],[78,34,.48,'sine'],[390,120,.06,'square'],[58,25,.55,'sine']];
const $=id=>document.getElementById(id);
let audioCtx=null, audioReady=null, volume=.8, mode='mix', reverbAmount=0, delayAmount=0, banks=[], candidates={}, samples={}, performances={}, events=[], recording=false, recordStart=0, timers=[], metroTimer=null, metroOn=false, selectedBank='bank-1', selectedPad=0, reverbBuffer=null;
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
  const ir=audioCtx.createBuffer(2,audioCtx.sampleRate*1.15,audioCtx.sampleRate);for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3.2)}reverbBuffer=ir;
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
 const dry=audioCtx.createGain();dry.gain.value=1;gain.connect(dry);dry.connect(audioCtx.destination);
 if(reverbAmount>0&&reverbBuffer){const conv=audioCtx.createConvolver(),wet=audioCtx.createGain();conv.buffer=reverbBuffer;wet.gain.value=reverbAmount*.55;gain.connect(conv);conv.connect(wet);wet.connect(audioCtx.destination)}
 if(delayAmount>0){const delay=audioCtx.createDelay(1),fb=audioCtx.createGain(),wet=audioCtx.createGain();delay.delayTime.value=.19;fb.gain.value=.22;wet.gain.value=delayAmount*.42;gain.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(wet);wet.connect(audioCtx.destination)}
 src.start();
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
 const sel=$('bankSelect'),host=$('padGrid');if(!sel||!host)return;
 const previous=selectedBank;sel.replaceChildren();
 banks.forEach((bank,i)=>{const o=document.createElement('option');o.value=bank.id;o.textContent='BANK '+String(i+1).padStart(2,'0')+' · '+bank.name;sel.append(o)});
 if(banks.some(b=>b.id===previous))selectedBank=previous;else selectedBank=banks[0]?.id||'bank-1';
 sel.value=selectedBank;host.replaceChildren();
 PAD_NAMES.forEach((name,pad)=>{
  const k=key(selectedBank,pad),btn=document.createElement('button');btn.className='mini-pad';btn.dataset.bank=selectedBank;btn.dataset.pad=pad;
  btn.innerHTML='<b>'+name+'</b><small>'+(samples[k]?'SAMPLE READY':'SYNTH BACKUP')+'</small>';
  btn.onclick=()=>{selectedPad=pad;playPad(selectedBank,pad,false)};
  host.append(btn);
 });
 const perf=performances[selectedBank];$('sourceName').textContent=perf?perf.name:'No performance loaded in this bank';
 $('analyseBtn').disabled=!perf;
 $('bankStatus').textContent=PAD_NAMES.filter((_,p)=>samples[key(selectedBank,p)]).length+'/8 pads have extracted samples in this bank.';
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
function hitFeatures(buffer,startSec,endSec){
 const rate=buffer.sampleRate,step=Math.max(1,Math.floor(rate/11025)),start=Math.max(0,Math.floor(startSec*rate)),end=Math.min(buffer.length,Math.floor(endSec*rate));
 const vals=[];let peak=0,sum=0,diff=0,low=0,attack=0,late=0,lateN=0,prev=0,lp=0;
 const alpha=1-Math.exp(-2*Math.PI*260/rate);
 for(let i=start;i<end;i+=step){
  let x=0;for(let c=0;c<buffer.numberOfChannels;c++)x+=buffer.getChannelData(c)[i]/buffer.numberOfChannels;
  const t=(i-start)/rate;peak=Math.max(peak,Math.abs(x));sum+=x*x;
  const dx=x-prev;diff+=dx*dx;prev=x;lp+=alpha*(x-lp);low+=lp*lp;
  if(t<.035)attack+=x*x;
  if(t>.14&&t<.34){late+=x*x;lateN++}
 }
 const n=Math.max(1,Math.ceil((end-start)/step)),rms=Math.sqrt(sum/n),a=Math.sqrt(attack/Math.max(1,Math.ceil(.035*rate/step))),l=Math.sqrt(late/Math.max(1,lateN));
 return {attack:Math.min(1,a/(peak+.00001)),brightness:Math.min(1,Math.sqrt(diff/n)/(rms+.00001)),sustain:Math.min(1.5,l/(a+.00001)),body:Math.min(1,Math.sqrt(low/n)/(rms+.00001)),level:rms};
}
function rankFeatures(items){
 const keys=['attack','brightness','sustain','body'];
 const sorted={};keys.forEach(k=>sorted[k]=items.map(x=>x.features[k]).sort((a,b)=>a-b));
 items.forEach(x=>{x.vector=keys.map(k=>{const a=sorted[k],v=x.features[k];let lo=0;while(lo<a.length&&a[lo]<v)lo++;return a.length<2?.5:lo/(a.length-1)})});
}
async function extractForBank(bankId){
 const item=performances[bankId];if(!item)return;
 status('Listening through the full performance and comparing individual strikes…');
 try{
  const buffer=await decodeBlob(item.blob),hits=detectHits(buffer),items=[];
  for(let i=0;i<hits.length;i++){
   const t=hits[i],start=Math.max(0,t-.012),next=hits[i+1]??(t+.65);
   const end=Math.min(buffer.duration,t+.62,Math.max(t+.075,next-.018));
   if(end-start<.055)continue;
   const features=hitFeatures(buffer,start,end);
   if(features.level<.003)continue;
   items.push({time:t,start,end,features});
  }
  if(!items.length){status('No clear individual strikes found. Try a cleaner performance recording.');return}
  rankFeatures(items);
  const profiles=[
   [.58,.48,.43,.52], // THA: open balanced
   [.42,.25,.72,.78], // THAM: warm, rounded
   [.94,.82,.12,.25], // THAK: short sharp
   [.52,.91,.78,.28], // THEEM: bright ringing
   [.82,.57,.66,.54], // THAA: broad open
   [.32,.14,.88,.91], // THOM: low and resonant
   [.91,.98,.20,.12], // SHARP: crisp accent
   [.22,.08,.96,.98]  // DEEP: deepest resonance
  ];
  const pairs=[];
  items.forEach((x,idx)=>profiles.forEach((p,pad)=>{
   const weights=[1.15,1.25,1.05,1.2],dist=x.vector.reduce((s,v,j)=>s+weights[j]*Math.pow(v-p[j],2),0);
   pairs.push({idx,pad,score:dist});
  }));
  pairs.sort((a,b)=>a.score-b.score);
  const chosen=new Map(),used=new Set();
  for(const pair of pairs){if(chosen.has(pair.pad)||used.has(pair.idx))continue;chosen.set(pair.pad,pair.idx);used.add(pair.idx);if(chosen.size===8)break}
  let count=0;
  for(let pad=0;pad<8;pad++){
   const idx=chosen.get(pad);if(idx===undefined)continue;
   const x=items[idx],blob=wavFromSegment(buffer,x.start,x.end);
   await saveSample(bankId,pad,blob,'Auto-selected '+PAD_NAMES[pad]+' · '+x.time.toFixed(2)+'s');count++;
  }
  renderBanks();
  status('Auto-built '+count+'/8 pads from '+items.length+' detected strikes. One best distinct match selected for each pad.');
  if(count<8)status('Auto-built '+count+'/8 pads. Not enough distinct clean strikes were found for all eight; remaining pads use synth backup.');
 }catch(e){status('Could not analyse this audio. Try a WAV or MP3 recording.')}
}
async function clearBank(bankId){
 if(!confirm('Delete this bank’s uploaded performance and its eight samples?'))return;
 for(let p=0;p<8;p++){await storeDelete('samples',key(bankId,p)).catch(()=>{});delete samples[key(bankId,p)]}
 await storeDelete('performances',bankId).catch(()=>{});delete performances[bankId];delete candidates[bankId];renderBanks();status('Bank cleared.');
}
async function addBank(){
 const id='bank-'+Date.now(),bank={id,name:'New Sample Bank '+(banks.length+1)};
 banks.push(bank);await storePut('banks',bank);selectedBank=id;renderBanks();status('New sample bank created.');
}
function updateRecordUI(){
 $('eventCount').textContent=events.length+' pad events recorded';
 $('playPattern').disabled=!events.length||recording;
}
$('addBank').onclick=addBank;
$('bankSelect').onchange=e=>{selectedBank=e.target.value;renderBanks()};
$('uploadInput').onchange=e=>{if(e.target.files[0])uploadPerformance(selectedBank,e.target.files[0]);e.target.value=''};
$('analyseBtn').onclick=()=>extractForBank(selectedBank);
$('reverb').oninput=e=>{reverbAmount=+e.target.value/100;$('reverbValue').textContent=e.target.value+'%'};
$('delay').oninput=e=>{delayAmount=+e.target.value/100;$('delayValue').textContent=e.target.value+'%'};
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
  renderBanks();status('Offline sample library ready. Select a bank, upload a performance and build its eight pads.');
 }catch(e){status('Local storage could not be opened. Check browser storage permissions.')}
}
initAudio().then(ok=>{if(ok)restore()});
updateRecordUI();
})();