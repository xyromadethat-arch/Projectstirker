// ===== Accounts (client). The server owns all account progress. =====
window.ACCOUNT=(()=>{
const A={user:null},has=typeof GACHA!=='undefined';
async function api(name,body){const r=await fetch('/api/'+name,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:undefined),d=await r.json();if(!r.ok)throw Error(d.error);return d}
function apply(d){A.user=d.user||null;A.info=A.user?d:null;if(has){GACHA.setCloud(A.user?d.save:null);window.gachaRefresh&&gachaRefresh()}A.onchange&&A.onchange()}
A.refresh=async()=>{if(typeof fetch==='undefined')return;try{apply(await api('me'))}catch(e){}};
A.call=async(name,body)=>{const d=await api(name,body||{});if(name!=='spin')apply(d);else{A.info=d;GACHA.setCloud(d.save)}return d};
A.refresh();return A})();
// ===== Phase 6.4 online client: sends intents only, renders the server's state =====
window.NET=(()=>{
const el=document.createElement('div');el.id='online';el.className='scr';el.hidden=true;
el.innerHTML=`<h2><small>2V2 &middot; PRIVATE ROOMS</small>ONLINE</h2><div id="oAuth" class="sl" hidden><select id="aMode"><option value="login">Log in</option><option value="register">Create account</option><option value="recover">Recover account</option></select><br>
<input id="aUser" maxlength="254" autocomplete="username"> <input id="aEmail" type="email" placeholder="Email" autocomplete="email"> <input id="aCode" placeholder="Recovery code"> <input id="aPass" type="password" maxlength="128"> <input id="aPass2" type="password" maxlength="128" placeholder="Confirm password"> <button class="btn" id="aGo">Continue</button></div>
<div id="oKey" class="sl" hidden>Save this recovery code. It is shown only once and is the only way to reset your password:<br><b id="oKeyV" style="user-select:all"></b><br><button class="btn" id="oKeyOk">I saved it</button></div>
<div id="oJoin" class="sl"><div>Signed in as <b id="oWho"></b> <button class="btn alt" id="aOut">Log out</button> <input id="aRedeem" maxlength="32" placeholder="Redeem code"> <button class="btn alt" id="aRedeemB">Redeem</button></div><input id="oName" hidden value=""><input id="oUrl" hidden value=""><button class="btn" id="oCreate">Create Private Room</button> <input id="oCode" maxlength="5" placeholder="CODE"> <button class="btn" id="oJoinB">Join Private Room</button></div>
<div id="oLobby" class="sl" hidden>Room code <b id="oRoom" style="font-size:36px"></b> <button class="btn alt" id="oCopy">Copy Room Code</button><div id="oList"></div>Team <select id="oTeam"><option value="0">Blue</option><option value="1">Red</option></select> Character <select id="oChar"></select><br><button class="btn" id="oReady">Ready</button> <button class="btn" id="oStart">Start Match</button> <button class="btn alt" id="oLeave">Leave Room</button></div>
<div id="oMsg" class="gMsg" aria-live="polite"></div><button class="btn alt" id="oBack">BACK</button>`;
document.body.appendChild(el);el.addEventListener&&el.addEventListener('keydown',e=>e.stopPropagation());
const badge=document.createElement('div');badge.style.cssText='position:fixed;right:8px;bottom:8px;z-index:60;font:700 12px sans-serif;color:#cdefff;background:#061236cc;padding:4px 8px';badge.hidden=true;document.body.appendChild(badge);
const quit=document.createElement('button');quit.className='btn alt';quit.textContent='Leave match';quit.style.cssText='position:fixed;left:8px;bottom:8px;z-index:60;font-size:12px';quit.hidden=true;document.body.appendChild(quit);
const N={on:false};let ws=null,sess=null,L=null,want=false,retry=0,buf=[],order=[],mine=0,equipped=null,pingT=0,ping=0,sendT=0,rx=0,rt=0;
const KEY='strikerRoom',store=v=>{try{v?sessionStorage.setItem(KEY,JSON.stringify(v)):sessionStorage.removeItem(KEY)}catch(e){}},stored=()=>{try{return JSON.parse(sessionStorage.getItem(KEY))}catch(e){return null}};
const msg=t=>$('oMsg').textContent=t,status=t=>{badge.hidden=false;badge.textContent=t};
const send=o=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify(o))};
const address=()=>{let u=$('oUrl').value.trim();const s=location.protocol==='https:'?'wss://':'ws://';if(!u)return s+(location.host||'localhost:8080');u=u.replace(/^http/i,'ws');return /^wss?:\/\//i.test(u)?u:(/^(localhost|127\.|192\.168\.|10\.)/.test(u)?'ws://':'wss://')+u};
function closed(){if(want&&sess&&retry++<15){status('Reconnecting…');clearTimeout(rt);rt=setTimeout(()=>connect(),2000)}else{status('Disconnected');if(want){want=false;sess=null;msg('Could not reach the server.');reset()}}}
function lost(){const w=ws;ws=null;try{w.close()}catch(e){}closed()}
function connect(first){want=true;clearTimeout(rt);status('Connecting…');const url=address();rx=Date.now();
 try{ws=new WebSocket(url)}catch(e){status('Offline');return msg('That server address is not valid.')}
 const w=ws;w.onopen=()=>{retry=0;rx=Date.now();status('Connected');send(sess?{type:'rejoin',...sess}:first)};
 w.onmessage=e=>{if(w!==ws)return;rx=Date.now();let d;try{d=JSON.parse(e.data)}catch(x){return}on(d)};
 w.onclose=()=>{if(w===ws)closed()}}
function on(d){if(d.type==='lobby'){L=d;sess={code:d.code,token:d.token};store(sess);if(!d.playing&&N.on)end();lobbyUI()}
 else if(d.type==='error'){msg(d.msg);if(d.fatal||!sess){sess=null;store(null);want=false;ws.close();reset()}}
 else if(d.type==='start')begin(d);else if(d.type==='snap'){if(N.on){buf.push({t:performance.now(),s:d.s});if(buf.length>20)buf.shift();events(d.s.ev)}}
 else if(d.type==='over'){end();ACCOUNT.refresh();msg(d.msg||'Match finished.')}else if(d.type==='pong')ping=Math.round(performance.now()-d.t)}
function lobbyUI(){const me=L.players.find(p=>p.id===L.you);$('oJoin').hidden=true;$('oLobby').hidden=false;$('oRoom').textContent=L.code;
 $('oList').innerHTML=L.players.map(p=>`<div>${p.team?'RED':'BLUE'} · ${p.name} · ${p.char.toUpperCase()} · ${p.online?(p.ready?'READY':'not ready'):'reconnecting'}${p.id===L.host?' · HOST':''}</div>`).join('')+`<div>${L.players.length}/4 players. Empty places are filled by CPU.</div>`;
 $('oTeam').value=me.team;$('oChar').value=me.char;$('oReady').textContent=me.ready?'Not ready':'Ready';$('oStart').hidden=L.host!==L.you}
function reset(){end();L=null;$('oJoin').hidden=!ACCOUNT.user&&typeof fetch!=='undefined';$('oLobby').hidden=true}
function begin(d){N.on=false;buf=[];mine=d.slot;order=[mine,...[0,1,2,3].filter(i=>i!==mine)];equipped=equipped||CHAR.id;
 setRoster('2v2',order.map(i=>({...d.roster[i],human:i===mine,inputId:'local'})));
 players.forEach((p,j)=>{p.human=!!d.roster[order[j]].human});startMatch0();el.hidden=true;quit.hidden=false;N.on=true;
 document.querySelector('#sb .a span').textContent='BLUE';document.querySelector('#sb .r span').textContent='RED';$('rst2').hidden=true}
function end(){if(!N.on)return;N.on=false;quit.hidden=true;$('rst2').hidden=false;toMenu();if(equipped)selectCharacter(equipped);equipped=null;$('menu').hidden=true;el.hidden=false}
const byServer=i=>i===null||i===undefined?null:players[order.indexOf(i)];
function events(ev){const F={ring,burst,sfx,toast,shake,hitStop};for(const[n,...a]of ev){if(n==='launch'){const p=byServer(a[0]);if(p){p.kickPow=a[1];shotLaunch(p,a[2])}}else if(F[n])F[n](...a)}}
const lerp=(a,b,k)=>a+(b-a)*k,turn=(a,b,k)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*k;
N.frame=dt=>{const now=performance.now();
 if(now-sendT>30){sendT=now;send({type:'input',i:humanIntent()});for(const k in hit)delete hit[k]}
 if(!buf.length)return;const at=now-90;let i=buf.length-1;while(i>0&&buf[i-1].t>=at)i--;const B=buf[i],A=buf[i-1]||B,k=clamp((at-A.t)/(B.t-A.t||1),0,1),s=B.s,a=A.s;
 const was=G.state;Object.assign(G,s.match,{score:[...s.match.score]});
 s.players.forEach((o,n)=>{const p=byServer(n),q=a.players[n];for(const key of SYNC)if(key in o&&key!=='human')p[key]=o[key];p.p.set(lerp(q.p[0],o.p[0],k),0,lerp(q.p[2],o.p[2],k));p.v.set(...o.v);p.a=turn(q.a,o.a,k);poseBody(p,dt)});
 ball.owner=byServer(s.ball.owner);ball.lastKick=byServer(s.ball.lastKick);ball.p.set(...s.ball.p.map((v,j)=>lerp(a.ball.p[j],v,k)));ball.v.set(...s.ball.v);ball.red=s.ball.red;ball.mesh.position.copy(ball.p);
 const sp=Math.hypot(ball.v.x,ball.v.z);if(sp>.05)ball.mesh.rotateOnWorldAxis(spinAx.set(ball.v.z,0,-ball.v.x).normalize(),sp*dt/R);
 s.keepers.forEach((o,n)=>{if(!GK[n])return;const q=a.keepers[n]||o;Object.assign(GK[n].s,o,{x:lerp(q.x,o.x,k),z:lerp(q.z,o.z,k)})});
 if(G.state==='end'&&was!=='end'){const[x,y]=G.score;$('endT').textContent=x>y?'Blue wins':x<y?'Red wins':'Draw';$('endS').textContent=`BLUE ${x} – ${y} RED`;$('endR').textContent='Online wins count toward your account’s Puzzle Pieces. Returning to the lobby…';$('end').hidden=false}
 if(now-pingT>2000){pingT=now;send({type:'ping',t:now});status('Online · '+ping+' ms')}};

// Heartbeat runs in lobby AND match (animation frames stop in background tabs); silence means a dead link.
setInterval(()=>{if(!ws||!want)return;if(Date.now()-rx>(ws.readyState===1?12000:30000))return lost();send({type:'ping',t:performance.now()})},2000);
document.addEventListener&&document.addEventListener('visibilitychange',()=>{if(document.hidden&&N.on)send({type:'input',i:{mx:0,mz:0}})});
const owned=()=>(window.StrikerGacha?StrikerGacha.state.owned:['isagi']);
const hello=type=>({type,name:$('oName').value,char:CHAR.id});
async function open(){if(G.state!=='menu')return;$('menu').hidden=true;el.hidden=false;msg('');await ACCOUNT.refresh();view();if(!ACCOUNT.user)return;$('oChar').innerHTML=owned().map(id=>`<option value="${id}">${id.toUpperCase()}</option>`).join('');const s=stored();if(!sess&&s){sess=s;retry=0;connect()}}
const go=first=>{msg('');sess=null;store(null);retry=0;if(ws){want=false;ws.close()}connect(first)};
$('oCreate').onclick=()=>go(hello('create'));$('oJoinB').onclick=()=>{const code=$('oCode').value.trim().toUpperCase();if(code.length!==5)return msg('Room codes are 5 characters.');go({...hello('join'),code})};
$('oCopy').onclick=()=>navigator.clipboard.writeText(L.code).then(()=>msg('Room code copied.'),()=>msg('Copy failed. The code is '+L.code));
$('oTeam').onchange=e=>send({type:'update',team:+e.target.value});$('oChar').onchange=e=>send({type:'update',char:e.target.value});
$('oReady').onclick=()=>send({type:'update',ready:!L.players.find(p=>p.id===L.you).ready});$('oStart').onclick=()=>send({type:'start'});
const leave=()=>{send({type:'leave'});sess=null;store(null);want=false;clearTimeout(rt);const w=ws;setTimeout(()=>w&&w.close(),100);reset();badge.hidden=true};
$('oLeave').onclick=leave;quit.onclick=leave;$('quit2').addEventListener('click',()=>{if(sess)leave()});
$('oBack').onclick=()=>{if(sess)leave();el.hidden=true;$('menu').hidden=false;badge.hidden=true};
const btn=document.createElement('button');btn.className='btn';btn.textContent='Play Online';btn.onclick=open;$('play').parentNode.appendChild(btn);
const mode=()=>{const m=$('aMode').value;$('aUser').placeholder=m==='register'?'Username':'Username or email';$('aPass').placeholder=m==='recover'?'New password':'Password';$('aEmail').hidden=m!=='register';$('aCode').hidden=m!=='recover';$('aPass2').hidden=m==='login'};
function view(){const inside=!!ACCOUNT.user,key=!$('oKey').hidden;$('oAuth').hidden=inside||key;if(!L)$('oJoin').hidden=!inside||key;$('oWho').textContent=ACCOUNT.user||''}
$('aMode').onchange=mode;mode();$('oKey').hidden=true;
$('aGo').onclick=async()=>{const m=$('aMode').value,u=$('aUser').value.trim(),pass=$('aPass').value;msg('Please wait…');
 try{$('oKey').hidden=true;const d=await ACCOUNT.call(m,{username:u,login:u,email:$('aEmail').value,password:pass,confirm:$('aPass2').value,recovery:$('aCode').value});$('aPass').value=$('aPass2').value='';msg('');
  if(d.recovery){$('oKeyV').textContent=d.recovery;$('oKey').hidden=false;view()}else open2()}catch(e){msg(e.message)}};
const open2=()=>{$('menu').hidden=false;el.hidden=true;open()};
$('oKeyOk').onclick=()=>{$('oKey').hidden=true;$('oKeyV').textContent='';open2()};
$('aOut').onclick=async()=>{if(sess)leave();try{await ACCOUNT.call('logout');msg('Logged out.')}catch(e){msg(e.message)}view()};
$('aRedeemB').onclick=async()=>{try{const d=await ACCOUNT.call('redeem',{code:$('aRedeem').value});msg('+'+d.added+' Puzzle Pieces.');$('aRedeem').value=''}catch(e){msg(e.message)}};
N.ui={open,connect:go,send,on:()=>({L,sess}),drop:()=>ws.close()};return N})();
