// Runs the game's own script (from striker.html) in Node with rendering stubbed, one instance per match.
const fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'striker.html'),'utf8');
const src=html.match(/<script>([\s\S]*?)<\/script>/)[1].replace('const hitStop=','let hitStop=').replace('const shake=','let shake=');
const script=new vm.Script(src+`
;const EV=[];
{const wrap=(n,f)=>(...a)=>{if(EV.length<80)EV.push([n,...a]);return f(...a)};
 ring=wrap('ring',ring);burst=wrap('burst',burst);sfx=wrap('sfx',sfx);toast=wrap('toast',toast);shake=wrap('shake',shake);hitStop=wrap('hitStop',hitStop);
 const launch=shotLaunch;shotLaunch=(p,d)=>{EV.push(['launch',p.id,p.kickPow,d]);return launch(p,d)}}
globalThis.SIM={
 start(roster){setRoster('2v2',roster);for(const p of players){p.df=DIFF.normal;p.aimErr=p.human?0:DIFF.normal.err;p.tkK=1;p.spd=p.human?1:DIFF.normal.spd;if(isNagi(p))p.m.anim={trap:{}}}startMatch0();G.kt=6},
 tick(dt){dt*=bsTs;G.t+=dt;
  if(G.state==='kick'){G.kt-=dt;if(G.kt<=0){G.state='play';toast('GO!');sfx('whistle')}}
  else if(G.state==='goal'){G.gt-=dt;if(G.gt<=0){kickoff();G.state='kick';G.kt=2.2}}
  if(['play','kick','goal'].includes(G.state)){simulate(dt,G.state==='play');if(G.state==='play'){G.time-=dt;if(G.time<=0){G.time=0;endMatch()}}}},
 input(i,d){setRemoteIntent('n'+i,d)},
 control(i,human){const p=players[i];p.human=human;p.inputId=human?'n'+i:null;p.spd=human?1:DIFF.normal.spd;if(!human){delete inputSources['n'+i];delete remote['n'+i]}},
 snap(){const s=getSnapshot();s.ball.red=ball.red;s.ball.trail=ball.trail;s.ev=EV.splice(0);return s},
 test(o){G.state='play';o.pos.forEach(([x,z],i)=>{const p=players[i];p.p.set(x,0,z);p.v.set(0,0,0);p.noGrab=p.stun=p.shotCd=0});const p=players[o.owner];ball.owner=p;ball.pass=null;ball.p.set(p.p.x+.8,R,p.p.z);ball.pp.copy(ball.p);ball.v.set(0,0,0);if(o.meter)players.forEach(p=>{p.meter=100;p.nAwkCd=0});if(o.time!==undefined)G.time=o.time;if(o.ball){ball.owner=null;ball.lastKick=players[o.owner];ball.p.set(o.ball[0],o.ball[1],o.ball[2]);ball.pp.copy(ball.p);ball.v.set(o.ball[3],0,0)}}
}`);
class V3{constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z}set(x,y,z){this.x=x;this.y=y;this.z=z;return this}copy(v){return this.set(v.x,v.y,v.z)}clone(){return new V3(this.x,this.y,this.z)}add(v){return this.set(this.x+v.x,this.y+v.y,this.z+v.z)}sub(v){return this.set(this.x-v.x,this.y-v.y,this.z-v.z)}multiplyScalar(k){return this.set(this.x*k,this.y*k,this.z*k)}addScaledVector(v,k){return this.set(this.x+v.x*k,this.y+v.y*k,this.z+v.z*k)}lerp(v,k){return this.set(this.x+(v.x-this.x)*k,this.y+(v.y-this.y)*k,this.z+(v.z-this.z)*k)}setScalar(k){return this.set(k,k,k)}length(){return Math.hypot(this.x,this.y,this.z)}normalize(){return this.multiplyScalar(1/(this.length()||1))}applyQuaternion(){return this}applyEuler(){return this}applyMatrix4(){return this}}
const any=()=>{const store={};return new Proxy(function(){},{get(_,k){if(k in store)return store[k];if(k===Symbol.toPrimitive)return()=>0;if(k===Symbol.iterator)return function*(){};if(k==='then')return;if(k==='length')return 0;return store[k]=any()},set(_,k,v){store[k]=v;return true},apply:()=>any(),construct:()=>any()})};
function makeContext(extra={}){const T=new Proxy({Vector3:V3},{get:(t,k)=>k in t?t[k]:k==='GLTFLoader'?undefined:(t[k]=any())});
 const els={},doc=any();doc.getElementById=i=>els[i]||(els[i]=any());doc.querySelector=()=>any();doc.querySelectorAll=()=>Array.from({length:8},any);doc.createElement=()=>any();
 const c={THREE:T,document:doc,console:{log:console.log,warn(){},info(){},error:console.error},addEventListener(){},requestAnimationFrame(){},performance:{now:()=>0},setTimeout,clearTimeout,innerWidth:1600,innerHeight:900,devicePixelRatio:1,atob,...extra};c.window=c;return vm.createContext(c)}
module.exports={create(){const c=makeContext();script.runInContext(c);return c.SIM},makeContext,html};
