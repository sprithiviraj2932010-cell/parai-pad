(()=>{
'use strict';
const PAD_NAMES=['THA','THAM','THAK','THEEM','THAA','THOM','SHARP','DEEP'];
const TONES=[[175,65,.20,'triangle'],[115,48,.34,'sine'],[250,90,.075,'square'],[310,130,.42,'sine'],[135,55,.25,'triangle'],[78,34,.48,'sine'],[390,120,.06,'square'],[58,25,.55,'sine']];
const $=id=>document.getElementById(id);
let audioCtx=null, audioReady=null, volume=.8, mode='mix', reverbAmount=0, delayAmount=0, banks=[], candidates={}, samples={}, performances={}, events=[], recording=false, recordStart=0, timers=[], metroTimer=null, metroOn=false, selectedBank='bank-1', selectedPad=0, reverbBuffer=null, kickBuffers=[], selectedKick=0, activeSource=null, activeNodes=[], lastPadTriggerAt=0;
const key=(bankId,pad)=>bankId+':'+pad;
function status(msg){const el=$('bankStatus');if(el)el.textContent=msg}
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
const KICK_SPECS=[
 {name:'DEEP SUB',start:102,end:34,duration:.78,decay:3.9,sub:.62,click:.035,drive:1.65},
 {name:'PUNCH',start:158,end:49,duration:.43,decay:7.5,sub:.25,click:.24,drive:1.9},
 {name:'CLASSIC',start:132,end:42,duration:.58,decay:5.3,sub:.40,click:.13,drive:1.7},
 {name:'HARD HIT',start:184,end:57,duration:.34,decay:9.2,sub:.18,click:.32,drive:2.05},
 {name:'BOOM',start:88,end:29,duration:.92,decay:3.0,sub:.78,click:.025,drive:1.75}
];
let synthBuffers=[];
function createKickBuffer(spec){
 const rate=audioCtx.sampleRate,length=Math.floor(rate*spec.duration),buffer=audioCtx.createBuffer(1,length,rate),data=buffer.getChannelData(0);
 let phase=0,peak=0,seed=spec.start*97+spec.end*13;
 for(let i=0;i<length;i++){
  const t=i/rate,frequency=spec.end+(spec.start-spec.end)*Math.exp(-t*spec.decay);
  phase+=2*Math.PI*frequency/rate;
  seed=(seed*16807)%2147483647;
  const noise=(seed/2147483647*2-1)*Math.exp(-t*145)*spec.click;
  const body=Math.sin(phase),sub=Math.sin(phase*.5)*spec.sub;
  const overtone=Math.sin(phase*2)*.17*Math.exp(-t*8);
  const envelope=Math.exp(-t/(spec.duration*.43));
  const attack=1-Math.exp(-t*240);
  const raw=Math.tanh((body*.68+sub*.48+overtone+noise)*spec.drive)*envelope*attack;
  data[i]=raw;peak=Math.max(peak,Math.abs(raw));
 }
 const normalise=peak > 0 ? 0.94 / peak : 1;
 for(let i=0;i<length;i++)data[i]*=normalise;
 return buffer;
}
async function initAudio(){
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC){status('This device does not support Web Audio.');return false}
 try{
  audioCtx=new AC({latencyHint:'interactive'});
  synthBuffers=await Promise.all(synthBlobs.map(b=>b.arrayBuffer().then(a=>audioCtx.decodeAudioData(a))));
  kickBuffers=KICK_SPECS.map(createKickBuffer);
  const ir=audioCtx.createBuffer(2,audioCtx.sampleRate*1.15,audioCtx.sampleRate);for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3.2)}reverbBuffer=ir;
  // Do not resume during page load: Android WebView may reject autoplay before a user gesture.
  // Decoding is allowed while suspended; resume is requested from the user's first interaction.
  return true;
 }catch(e){console.error('PARAI PAD audio initialisation failed:',e);audioCtx=null;synthBuffers=[];reverbBuffer=null;status('Audio engine startup failed: '+(e&&e.message?e.message:'Web Audio unavailable'));return false}
}
function unlock(){
 if(!audioCtx)return;
 if(audioCtx.state==='suspended')audioCtx.resume().catch(e=>{console.warn('Audio resume was blocked:',e)});
}
document.addEventListener('pointerdown',unlock,{capture:true,passive:true});
function playBuffer(buffer,gainValue){
 if(!audioCtx||!buffer)return;
 // Monophonic live instrument: a new hit replaces the previous voice.
 if(activeSource){try{activeSource.stop()}catch(e){};activeNodes.forEach(n=>{try{n.disconnect()}catch(e){}});activeSource=null;activeNodes=[]}
 const src=audioCtx.createBufferSource(),gain=audioCtx.createGain(),nodes=[src,gain];
 src.buffer=buffer;src.connect(gain);gain.gain.setValueAtTime(Math.max(0,Math.min(1,gainValue)),audioCtx.currentTime);
 const dry=audioCtx.createGain();nodes.push(dry);dry.gain.value=1;gain.connect(dry);dry.connect(audioCtx.destination);
 if(reverbAmount>0&&reverbBuffer){const conv=audioCtx.createConvolver(),wet=audioCtx.createGain();nodes.push(conv,wet);conv.buffer=reverbBuffer;wet.gain.value=reverbAmount*.45;gain.connect(conv);conv.connect(wet);wet.connect(audioCtx.destination)}
 if(delayAmount>0){const delay=audioCtx.createDelay(1),fb=audioCtx.createGain(),wet=audioCtx.createGain();nodes.push(delay,fb,wet);delay.delayTime.value=.19;fb.gain.value=.18;wet.gain.value=delayAmount*.35;gain.connect(delay);delay.connect(fb);fb.connect(delay);delay.connect(wet);wet.connect(audioCtx.destination)}
 activeSource=src;activeNodes=nodes;src.onended=()=>{nodes.forEach(n=>{try{n.disconnect()}catch(e){}});if(activeSource===src){activeSource=null;activeNodes=[]}};src.start();
}
function readWavText(view,offset){return String.fromCharCode(view.getUint8(offset),view.getUint8(offset+1),view.getUint8(offset+2),view.getUint8(offset+3))}
function decodePcmWav(arrayBuffer){
 if(!audioCtx)throw new Error('Audio engine is not ready');
 const view=new DataView(arrayBuffer);
 if(view.byteLength<44||readWavText(view,0)!=='RIFF'||readWavText(view,8)!=='WAVE')throw new Error('This is not a standard RIFF WAV file');
 let fmt=null,data=null,offset=12;
 while(offset+8<=view.byteLength){
  const id=readWavText(view,offset),size=view.getUint32(offset+4,true),start=offset+8;
  const end=Math.min(view.byteLength,start+size);
  if(id==='fmt ')fmt={start,size};
  if(id==='data'){data={start,size:end-start};if(fmt)break}
  if(size===0xffffffff)break;
  offset=start+size+(size&1);
 }
 if(!fmt||!data||fmt.size<16)throw new Error('WAV header is incomplete (missing fmt or data chunk)');
 let tag=view.getUint16(fmt.start,true);
 const channels=view.getUint16(fmt.start+2,true),rate=view.getUint32(fmt.start+4,true),blockAlign=view.getUint16(fmt.start+12,true),bits=view.getUint16(fmt.start+14,true);
 if(tag===0xfffe){
  if(fmt.size<40)throw new Error('WAV extensible header is incomplete');
  tag=view.getUint16(fmt.start+24,true);
 }
 if(!channels||channels>8||!rate||!blockAlign)throw new Error('WAV channel or sample-rate information is invalid');
 if(tag!==1&&tag!==3)throw new Error('This WAV uses compressed audio; please convert it to PCM WAV');
 if(tag===3&&bits!==32&&bits!==64)throw new Error('Unsupported floating-point WAV bit depth');
 if(tag===1&&![8,16,24,32].includes(bits))throw new Error('Unsupported PCM WAV bit depth: '+bits);
 const bytesPerSample=bits/8;
 if(blockAlign<channels*bytesPerSample)throw new Error('WAV block alignment is invalid');
 const frames=Math.floor(data.size/blockAlign);
 if(!frames)throw new Error('WAV contains no audio samples');
 const out=audioCtx.createBuffer(channels,frames,rate);
 for(let c=0;c<channels;c++){
  const channel=out.getChannelData(c);
  for(let i=0;i<frames;i++){
   const p=data.start+i*blockAlign+c*bytesPerSample;
   let sample;
   if(tag===3)sample=bits===32?view.getFloat32(p,true):view.getFloat64(p,true);
   else if(bits===8)sample=(view.getUint8(p)-128)/128;
   else if(bits===16)sample=view.getInt16(p,true)/32768;
   else if(bits===24){let v=view.getUint8(p)|(view.getUint8(p+1)<<8)|(view.getUint8(p+2)<<16);if(v&0x800000)v|=0xff000000;sample=v/8388608}
   else sample=view.getInt32(p,true)/2147483648;
   channel[i]=Number.isFinite(sample)?Math.max(-1,Math.min(1,sample)):0;
  }
 }
 return out;
}
async function decodeBlob(blob){
 if(!audioCtx)throw new Error('Audio engine is not ready');
 const arr=await blob.arrayBuffer();
 const isWav=arr.byteLength>=12&&readWavText(new DataView(arr),0)==='RIFF'&&readWavText(new DataView(arr),8)==='WAVE';
 try{return await audioCtx.decodeAudioData(arr.slice(0))}
 catch(error){if(isWav)return decodePcmWav(arr);throw new Error('The audio decoder could not read this file ('+(error&&error.message?error.message:'unsupported format')+')')}
}
function wavFromSegment(buffer,startSec,endSec){
 const rate=buffer.sampleRate,start=Math.max(0,Math.floor(startSec*rate)),end=Math.min(buffer.length,Math.max(start+1,Math.floor(endSec*rate))),n=end-start;
 const out=new ArrayBuffer(44+n*2),v=new DataView(out),put=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))};
 put(0,'RIFF');v.setUint32(4,36+n*2,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,n*2,true);
 const channels=[];for(let c=0;c<buffer.numberOfChannels;c++)channels.push(buffer.getChannelData(c));
 let peak=0;for(let i=0;i<n;i++){let x=0;for(let c=0;c<channels.length;c++)x+=channels[c][start+i]/channels.length;peak=Math.max(peak,Math.abs(x))}
 const scale=peak>0?Math.min(4,.96/peak):1,fadeIn=Math.max(1,Math.floor(rate*.006)),fadeOut=Math.max(1,Math.floor(rate*.022));
 for(let i=0;i<n;i++){let x=0;for(let c=0;c<channels.length;c++)x+=channels[c][start+i]/channels.length;const fi=Math.min(1,i/fadeIn),fo=Math.min(1,(n-1-i)/fadeOut);x=Math.max(-1,Math.min(1,x*scale*fi*fo));v.setInt16(44+i*2,Math.round(x*32767),true)}
 return new Blob([out],{type:'audio/wav'});
}
function detectHits(buffer){
 const hop=Math.max(1,Math.floor(buffer.sampleRate*.01)),len=Math.ceil(buffer.length/hop),rms=new Float32Array(len),chs=[];
 for(let c=0;c<buffer.numberOfChannels;c++)chs.push(buffer.getChannelData(c));
 let peak=0;
 for(let f=0;f<len;f++){const a=f*hop,b=Math.min(buffer.length,a+hop);let sum=0,count=0;for(let i=a;i<b;i++){let x=0;for(let c=0;c<chs.length;c++)x+=chs[c][i]/chs.length;sum+=x*x;count++}rms[f]=Math.sqrt(sum/Math.max(1,count));peak=Math.max(peak,rms[f])}
 const sorted=Array.from(rms).sort((a,b)=>a-b),noise=sorted[Math.floor(sorted.length*.35)]||0;
 const threshold=Math.max(.00022,noise*2.8,peak*.055),hits=[];let last=-1;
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
 if(!replay&&recording)events.push({type:'pad',bankId,pad,time:performance.now()-recordStart});
 if(!audioCtx){status('Audio engine is unavailable. Reload the app and tap a pad once.');return}
 if(audioCtx.state==='suspended'){try{await audioCtx.resume()}catch(e){status('Tap the pad again to enable audio on this device.');return}}
 const buffer=mode==='synth'?synthBuffers[pad]:(item?item.buffer:(mode==='samples'?null:synthBuffers[pad]));
 if(buffer)playBuffer(buffer,volume);
 else if(mode==='samples')status('No sample in '+bankName(bankId)+' / '+PAD_NAMES[pad]+'. Extract or assign one first.');
 const btn=document.querySelector('[data-bank="'+bankId+'"][data-pad="'+pad+'"]');
 if(btn){btn.classList.add('active');setTimeout(()=>btn.classList.remove('active'),100)}
 updateRecordUI();
}
function triggerPad(bankId,pad){
 const now=performance.now();if(now-lastPadTriggerAt<85)return;lastPadTriggerAt=now;
 selectedPad=pad;playPad(bankId,pad,false);
}
function playKick(type=selectedKick,replay=false){
 if(!audioCtx||!kickBuffers[type]){status('Kick engine is not ready yet.');return}
 if(audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});
 if(!replay&&recording)events.push({type:'kick',kickType:type,time:performance.now()-recordStart});
 playBuffer(kickBuffers[type],volume);
 const pad=$('kickPad');if(pad){pad.classList.add('active');setTimeout(()=>pad.classList.remove('active'),130)}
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
 // Two-octave layout: 15 white keys and 10 raised black keys.
 // The original eight Parai samples repeat across the second octave.
 for(let white=0;white<15;white++){
  const pad=white%8,name=PAD_NAMES[pad],octave=white<8?1:2;
  const k=key(selectedBank,pad),cell=document.createElement('div');cell.className='pad-cell';
  const btn=document.createElement('button');btn.className='mini-pad white-key';btn.dataset.bank=selectedBank;btn.dataset.pad=pad;btn.type='button';
  const label=document.createElement('b');label.textContent=name;
  const state=document.createElement('small');state.textContent=samples[k]?'SAMPLE READY':'SYNTH BACKUP';
  btn.append(label,state);
  btn.setAttribute('aria-label','Play octave '+octave+' '+name+' Parai sample');btn.onpointerdown=e=>{e.preventDefault();e.stopPropagation();triggerPad(selectedBank,pad)};
  const load=document.createElement('button');load.className='load-pad';load.type='button';load.textContent='LOAD';
  load.setAttribute('aria-label','Load sample for '+name+' (shared across octaves)');
  const picker=document.createElement('input');picker.type='file';picker.accept='.wav,.wave,.mp3,.m4a,.ogg,audio/*';picker.hidden=true;
  load.onclick=()=>picker.click();picker.onchange=()=>{if(picker.files&&picker.files[0])assignPadSample(selectedBank,pad,picker.files[0]);picker.value=''};
  cell.append(btn,load,picker);host.append(cell);
 }
 // Piano black-key grouping repeats in each octave. Black keys trigger the
 // neighbouring existing Parai sample set; they do not invent new sounds.
 const blackKeys=[
  {position:1,pad:1},{position:2,pad:2},{position:4,pad:4},{position:5,pad:5},{position:6,pad:6},
  {position:9,pad:1},{position:10,pad:2},{position:12,pad:4},{position:13,pad:5},{position:14,pad:6}
 ];
 blackKeys.forEach(item=>{
  const keyButton=document.createElement('button');keyButton.type='button';keyButton.className='black-key';
  keyButton.style.left='calc('+item.position+' * 48px)';
  keyButton.dataset.bank=selectedBank;keyButton.dataset.pad=item.pad;keyButton.dataset.accent='true';
  keyButton.setAttribute('aria-label','Alternate piano key for '+PAD_NAMES[item.pad]+'; plays the same Parai sample');
  keyButton.title='Alternate key · '+PAD_NAMES[item.pad];
  keyButton.onpointerdown=e=>{e.preventDefault();e.stopPropagation();triggerPad(selectedBank,item.pad)};
  host.append(keyButton);
 });
 const perf=performances[selectedBank];$('sourceName').textContent=perf?perf.name:'No performance loaded in this bank';
 $('analyseBtn').disabled=!perf;
 $('bankStatus').textContent=PAD_NAMES.filter((_,p)=>samples[key(selectedBank,p)]).length+'/8 Parai samples loaded · 25 playable keys across two octaves.';
}
async function assignPadSample(bankId,pad,file){
 if(file.size>30*1024*1024){status('Pad samples must be 30 MB or smaller.');return}
 try{const ext=(file.name.split('.').pop()||'').toLowerCase();if(!file.type.startsWith('audio/')&&!['wav','wave','mp3','m4a','ogg','oga','flac'].includes(ext)){status('Choose a supported audio sample.');return}
  status('Loading '+PAD_NAMES[pad]+' sample…');const blob=file.slice(0,file.size,file.type||'application/octet-stream');const buffer=await decodeBlob(blob);const k=key(bankId,pad);await storePut('samples',{bankId,pad,blob,name:file.name},k);samples[k]={blob,name:file.name,buffer};renderBanks();status(PAD_NAMES[pad]+' sample loaded into '+bankName(bankId)+'.');
 }catch(e){status('Sample could not be loaded: '+(e&&e.message?e.message:'unsupported audio format'))}
}
async function uploadPerformance(bankId,file){
 if(file.size>100*1024*1024){status('This recording is over 100 MB. Choose a shorter or smaller audio file.');return}
 const extension=(file.name.split('.').pop()||'').toLowerCase();
 const knownAudio=['wav','wave','mp3','m4a','aac','ogg','oga','flac','opus','webm'];
 const head=await file.slice(0,12).arrayBuffer();
 const view=new DataView(head);
 const isWav=view.byteLength>=12&&readWavText(view,0)==='RIFF'&&readWavText(view,8)==='WAVE';
 const isAudio=file.type.startsWith('audio/')||knownAudio.includes(extension)||isWav;
 if(!isAudio){status('This file does not look like supported audio. Choose a WAV, MP3, M4A, OGG or FLAC file.');return}
 try{
  const mime=file.type||(extension==='wav'||extension==='wave'?'audio/wav':'application/octet-stream');
  const blob=file.slice(0,file.size,mime);
  await storePut('performances',{id:bankId,blob,name:file.name,size:file.size,type:mime});
  performances[bankId]={blob,name:file.name,size:file.size,type:mime};candidates[bankId]=[];
  renderBanks();status('Audio uploaded to '+bankName(bankId)+'. Tap BUILD PADS to analyse it.');
 }catch(e){status('Upload failed: '+(e&&e.message?e.message:'phone storage error'))}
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
  const buffer=await decodeBlob(item.blob);item.buffer=buffer;const hits=detectHits(buffer),items=[];
  for(let i=0;i<hits.length;i++){
   const t=hits[i],start=Math.max(0,t-.012),next=hits[i+1]??(t+.65);
   const end=Math.min(buffer.duration,t+.62,Math.max(t+.075,next-.018));
   if(end-start<.055)continue;
   const features=hitFeatures(buffer,start,end);
   if(features.level<.00025)continue;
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
 }catch(e){console.error('PARAI PAD audio analysis failed:',e);status('Analysis failed: '+(e&&e.message?e.message:'audio could not be decoded'))}
}
async function clearBank(bankId){
 if(!confirm('Delete this bank’s uploaded performance and its eight samples?'))return;
 for(let p=0;p<8;p++){await storeDelete('samples',key(bankId,p)).catch(()=>{});delete samples[key(bankId,p)]}
 await storeDelete('performances',bankId).catch(()=>{});delete performances[bankId];delete candidates[bankId];renderBanks();status('Bank cleared.');
}
async function addBank(){
 const id='bank-'+Date.now(),bank={id,name:'Parai Bank '+(banks.length+1)};
 try{await storePut('banks',bank);banks.push(bank);selectedBank=id;renderBanks();status('New sample bank created.')}catch(e){status('Could not create bank: local storage is unavailable.')}
}
async function renameBank(){const bank=banks.find(x=>x.id===selectedBank);if(!bank)return;const name=prompt('Enter a name for this sample bank:',bank.name);if(name===null)return;const clean=name.trim().slice(0,32);if(!clean){status('Bank name cannot be empty.');return}bank.name=clean;try{await storePut('banks',bank);renderBanks();status('Bank renamed.')}catch(e){status('Could not save the bank name.')}}
function updateRecordUI(){
 $('eventCount').textContent=events.length+' pad events recorded';
 $('playPattern').disabled=!events.length||recording;
}
$('addBank').onclick=addBank;
const renameButton=$('renameBank');if(renameButton)renameButton.onclick=renameBank;
const clearButton=$('clearBank');if(clearButton)clearButton.onclick=()=>clearBank(selectedBank);
$('bankSelect').onchange=e=>{selectedBank=e.target.value;renderBanks()};
$('uploadInput').onchange=e=>{if(e.target.files[0])uploadPerformance(selectedBank,e.target.files[0]);e.target.value=''};
$('analyseBtn').onclick=()=>extractForBank(selectedBank);
$('reverb').oninput=e=>{reverbAmount=+e.target.value/100;$('reverbValue').textContent=e.target.value+'%'};
$('delay').oninput=e=>{delayAmount=+e.target.value/100;$('delayValue').textContent=e.target.value+'%'};
$('volume').oninput=e=>{volume=+e.target.value/100;$('volValue').textContent=e.target.value+'%'};
$('bpm').oninput=e=>$('bpmValue').textContent=e.target.value;
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));status(mode==='samples'?'Samples-only mode.':mode==='synth'?'Synth approximation mode (not a real Parai recording).':'Samples with synth backup for empty pads.')});
$('recordPattern').onclick=()=>{if(!recording){events=[];recordStart=performance.now();recording=true;$('recordPattern').textContent='■ STOP';$('recordState').textContent='RECORDING'}else{recording=false;$('recordPattern').textContent='● RECORD';$('recordState').textContent='NOT RECORDING'}updateRecordUI()};
$('playPattern').onclick=()=>{timers.forEach(clearTimeout);events.forEach(ev=>timers.push(setTimeout(()=>ev.type==='kick'?playKick(ev.kickType,true):playPad(ev.bankId,ev.pad,true),ev.time)));timers.push(setTimeout(updateRecordUI,(events[events.length-1]?.time||0)+300))};
$('clearPattern').onclick=()=>{recording=false;events=[];timers.forEach(clearTimeout);$('recordPattern').textContent='● RECORD';$('recordState').textContent='NOT RECORDING';updateRecordUI()};
function metroTick(){const b=audioCtx?.createOscillator(),g=audioCtx?.createGain();if(!b||!g)return;b.frequency.value=1000;g.gain.setValueAtTime(.12,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,audioCtx.currentTime+.04);b.connect(g);g.connect(audioCtx.destination);b.start();b.stop(audioCtx.currentTime+.045)}
function setMetro(){clearInterval(metroTimer);if(metroOn){if(audioCtx&&audioCtx.state==='suspended')audioCtx.resume().catch(()=>{});metroTick();metroTimer=setInterval(metroTick,60000/Math.max(1,+$('bpm').value))}}
$('metro').onclick=()=>{metroOn=!metroOn;$('metro').textContent='METRONOME '+(metroOn?'ON':'OFF');setMetro()};
$('bpm').onchange=()=>{if(metroOn)setMetro()};
document.querySelectorAll('[data-kick]').forEach(button=>button.onclick=()=>{
 selectedKick=Number(button.dataset.kick);
 document.querySelectorAll('[data-kick]').forEach(x=>x.classList.toggle('active',x===button));
 $('kickSelected').textContent=KICK_SPECS[selectedKick].name;
 playKick(selectedKick,false);
});
$('kickPad').onpointerdown=e=>{e.preventDefault();e.stopPropagation();playKick(selectedKick,false)};
$('openKeyboard').onclick=()=>{$('mainScreen').hidden=true;$('keyboardScreen').hidden=false;document.body.classList.add('keyboard-open');window.scrollTo(0,0)};
$('backToStudio').onclick=()=>{$('keyboardScreen').hidden=true;$('mainScreen').hidden=false;document.body.classList.remove('keyboard-open');window.scrollTo(0,0)};
const onlineAnalysis=$('onlineAnalysis');if(onlineAnalysis)onlineAnalysis.onchange=()=>{status('Online analysis is not connected. Audio analysis stays on this device; nothing is uploaded.')};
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
initAudio().then(ok=>{const indicator=$('audioState');if(indicator){indicator.textContent=ok?'● AUDIO READY':'● AUDIO UNAVAILABLE';indicator.classList.toggle('error',!ok)}restore()}).catch(e=>{console.error(e);status('Startup failed. Reload the app and try again.');restore()});
updateRecordUI();
})();