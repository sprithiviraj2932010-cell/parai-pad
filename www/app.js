(()=>{
const names=['THA','THAM','THAK','THEEM','THAA','THOM','SHARP','DEEP'];
const tones=[[175,65,.20,'triangle'],[115,48,.34,'sine'],[250,90,.075,'square'],[310,130,.42,'sine'],[135,55,.25,'triangle'],[78,34,.48,'sine'],[390,120,.06,'square'],[58,25,.55,'sine']];
let ctx,master,delay,feedback,wet,volume=.8,mode='mix',selected=0,recording=false,events=[],start=0,timers=[],metroTimer=null,metroOn=false;
const $=id=>document.getElementById(id);
const samples=Array(8).fill(null);
async function audio(){
 try{
  if(!ctx){
   const AC=window.AudioContext||window.webkitAudioContext;
   if(!AC)throw new Error('This Android WebView does not support Web Audio.');
   ctx=new AC();
   master=ctx.createGain();master.gain.value=volume;
   delay=ctx.createDelay(1);delay.delayTime.value=.22;
   feedback=ctx.createGain();feedback.gain.value=.18;
   wet=ctx.createGain();wet.gain.value=0;
   delay.connect(feedback);feedback.connect(delay);delay.connect(wet);wet.connect(master);master.connect(ctx.destination);
   ctx.onstatechange=()=>{const s=$('audioStatus');if(s)s.textContent='Sound engine: '+ctx.state.toUpperCase()};
  }
  if(ctx.state!=='running')await ctx.resume();
  if(ctx.state!=='running')throw new Error('Audio engine did not start.');
  $('audioStatus').textContent='Sound engine: ON';
  return true;
 }catch(err){
  const s=$('audioStatus');if(s)s.textContent='Sound engine could not start. Close and reopen the app, then tap a pad.';
  return false;
 }
}
function synth(i){
 const [f,end,d,type]=tones[i],t=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();
 o.type=type;o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(end,t+d);
 g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.75,t+.006);g.gain.exponentialRampToValueAtTime(.0001,t+d);
 o.connect(g);g.connect(master);o.start(t);o.stop(t+d+.03);
 const n=ctx.createBufferSource(),ng=ctx.createGain(),filter=ctx.createBiquadFilter(),len=Math.floor(ctx.sampleRate*.08),buf=ctx.createBuffer(1,len,ctx.sampleRate),a=buf.getChannelData(0);
 for(let k=0;k<len;k++)a[k]=(Math.random()*2-1)*(1-k/len);
 n.buffer=buf;filter.type='lowpass';filter.frequency.value=i===2||i===6?5000:2100;ng.gain.setValueAtTime(.15,t);ng.gain.exponentialRampToValueAtTime(.0001,t+.08);n.connect(filter);filter.connect(ng);ng.connect(master);n.start(t);
}
async function play(i,replay=false){
 if(!await audio())return;
 if(!replay&&recording)events.push({pad:i,time:performance.now()-start});
 if(mode!=='synth'&&samples[i]){const s=ctx.createBufferSource();s.buffer=samples[i].buffer;s.connect(master);s.start()}
 if(mode!=='samples')synth(i);
 const b=document.querySelector('[data-pad="'+i+'"]');b.classList.add('active');setTimeout(()=>b.classList.remove('active'),110);update();
}
document.querySelectorAll('.pad').forEach(b=>{const i=+b.dataset.pad;b.addEventListener('click',()=>{play(i);selected=i;renderSamples()});b.addEventListener('contextmenu',e=>e.preventDefault())});
$('bpm').oninput=e=>$('bpmValue').textContent=e.target.value;
$('volume').oninput=e=>{volume=+e.target.value/100;$('volValue').textContent=e.target.value+'%';if(master)master.gain.setTargetAtTime(volume,ctx.currentTime,.02)};
$('effect').onchange=async e=>{if(!await audio())return;const v={dry:[0,.18],room:[.12,.18],hall:[.36,.22],echo:[.55,.38]}[e.target.value];wet.gain.setTargetAtTime(v[0],ctx.currentTime,.05);feedback.gain.setTargetAtTime(v[1],ctx.currentTime,.05);delay.delayTime.setTargetAtTime(e.target.value==='echo'?.38:.22,ctx.currentTime,.05)};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b))});
function renderSamples(){$('samples').replaceChildren();samples.forEach((s,i)=>{const row=document.createElement('div');row.className='sample';const span=document.createElement('span');span.textContent=names[i]+' · '+(s?s.name:'No sample');const btn=document.createElement('button');btn.textContent=s?'REMOVE':'SELECT';btn.onclick=()=>{selected=i;if(s){samples[i]=null;saveSample(i,null);renderSamples()}else $('upload').click()};row.append(span,btn);$('samples').append(row)})}
function db(){return new Promise((res,rej)=>{const q=indexedDB.open('ParaiPadSamples',1);q.onupgradeneeded=()=>q.result.createObjectStore('samples');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function saveSample(i,file){try{const d=await db();d.transaction('samples','readwrite').objectStore('samples')[file?'put':'delete'](file||i,file?i:undefined)}catch(e){}}
$('upload').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(!await audio())return;try{samples[selected]={buffer:await ctx.decodeAudioData(await f.arrayBuffer()),name:f.name};await saveSample(selected,f);renderSamples()}catch(err){alert('Could not decode this audio. Try WAV, MP3 or M4A.')}e.target.value=''};
async function restore(){try{const d=await db(),tx=d.transaction('samples','readonly'),keys=await new Promise((res,rej)=>{const q=tx.objectStore('samples').getAllKeys();q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});for(const i of keys){const f=await new Promise(res=>{const q=d.transaction('samples','readonly').objectStore('samples').get(i);q.onsuccess=()=>res(q.result)});if(f){if(!await audio())continue;samples[+i]={buffer:await ctx.decodeAudioData(await f.arrayBuffer()),name:f.name}}renderSamples()}catch(e){}}
function update(){$('count').textContent=events.length+' strokes · Event recording only, not audio export.';$('play').disabled=!events.length||recording}
$('record').onclick=()=>{if(!recording){events=[];start=performance.now();recording=true;$('record').textContent='■ STOP';$('status').textContent='RECORDING'}else{recording=false;$('record').textContent='● RECORD';$('status').textContent='NOT RECORDING'}update()};
$('play').onclick=()=>{timers.forEach(clearTimeout);events.forEach(ev=>timers.push(setTimeout(()=>play(ev.pad,true),ev.time)));setTimeout(update,events.at(-1).time+300)};
$('clear').onclick=()=>{recording=false;events=[];timers.forEach(clearTimeout);$('record').textContent='● RECORD';$('status').textContent='NOT RECORDING';update()};
async function tick(){if(!await audio())return;const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=1000;g.gain.value=.07;o.connect(g);g.connect(master);o.start();o.stop(ctx.currentTime+.025)}
function setMetro(){clearInterval(metroTimer);if(metroOn){tick();metroTimer=setInterval(tick,60000/+ $('bpm').value)}}
$('metro').onclick=()=>{metroOn=!metroOn;$('metro').textContent='METRONOME '+(metroOn?'ON':'OFF');setMetro()};
$('bpm').onchange=()=>{if(metroOn)setMetro()};
renderSamples();restore();update();
})();