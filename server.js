// PROJECT: STRIKER private-room server. No dependencies (Node 18+).
const http=require('http'),crypto=require('crypto'),zlib=require('zlib'),Sim=require('./sim'),Acc=require('./accounts');
const PORT=process.env.PORT||8080,HOLD=+process.env.HOLD_MS||30000,IDLE=+process.env.IDLE_MS||20000,MAX_ROOMS=+process.env.MAX_ROOMS||50,MAX_CONN=+process.env.MAX_CONN||300,
 ORIGINS=(process.env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean),TESTING=!!process.env.STRIKER_TEST&&process.env.NODE_ENV!=='production',socks=new Set(),CHARS=['isagi','nagi','bachira','chigiri','rin'],ALPHA='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rooms=new Map(),page=zlib.gzipSync(Sim.html),etag='"'+crypto.createHash('sha1').update(page).digest('hex')+'"';
const server=http.createServer((q,r)=>{if(q.url==='/health')return r.end('ok');if(q.url.startsWith('/api/'))return Acc.handle(q,r);if(q.url.split('?')[0]!=='/'){r.statusCode=404;return r.end()}if(q.headers['if-none-match']===etag){r.statusCode=304;return r.end()}r.writeHead(200,{etag,'cache-control':'no-cache','content-type':'text/html; charset=utf-8','content-encoding':'gzip'});r.end(page)});
// ---- minimal WebSocket (RFC 6455 text frames) ----
const frame=(op,data)=>{const n=data.length,h=n<126?Buffer.from([128|op,n]):n<65536?Buffer.from([128|op,126,n>>8,n&255]):null;return Buffer.concat([h,data])};
server.on('upgrade',(q,sock)=>{const key=q.headers['sec-websocket-key'];if(!key||socks.size>=MAX_CONN||ORIGINS.length&&!ORIGINS.includes(q.headers.origin))return sock.destroy();const user=Acc.session(q);if(!user)return sock.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');socks.add(sock);
 sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');sock.setNoDelay(true);
 const c={sock,...user,room:null,m:null,n:0,seen:Date.now(),send:o=>{if(!sock.destroyed&&sock.writableLength<1e6)sock.write(frame(1,Buffer.from(JSON.stringify(o))))}};let buf=Buffer.alloc(0);
 const rate=setInterval(()=>{c.n=0;if(Date.now()-c.seen>IDLE)sock.destroy()},1000);
 sock.on('data',d=>{buf=Buffer.concat([buf,d]);while(buf.length>=6){let n=buf[1]&127,o=2;if(!(buf[1]&128)||n===127)return sock.destroy();if(n===126){n=buf.readUInt16BE(2);o=4}if(n>2048)return sock.destroy();if(buf.length<o+4+n)return;
   const op=buf[0]&15,mask=buf.subarray(o,o+4),data=Buffer.from(buf.subarray(o+4,o+4+n));for(let i=0;i<n;i++)data[i]^=mask[i&3];buf=buf.subarray(o+4+n);
   if(op===8)return sock.end();if(op===9&&n<126){sock.write(frame(10,data));continue}if(op!==1||++c.n>150)continue;c.seen=Date.now();try{handle(c,JSON.parse(data))}catch(e){console.error(e);c.send({type:'error',msg:'Server could not handle that request.'})}}});
 sock.on('error',()=>{});sock.on('close',()=>{clearInterval(rate);socks.delete(sock);drop(c)})});
// ---- rooms ----
Acc.onRevoke(w=>{for(const r of[...rooms.values()])for(const m of[...r.members])if(w.uid===m.uid||w.session&&m.c?.session===w.session){const c=m.c;if(c){c.room=null;c.sock.destroy()}remove(r,m)}});
const connected=r=>r.members.filter(m=>m.c);
function lobby(r){if(!connected(r).some(m=>m.id===r.host))r.host=connected(r)[0]?.id??r.host;
 for(const m of connected(r))m.c.send({type:'lobby',code:r.code,you:m.id,token:m.token,host:r.host,playing:!!r.sim,players:r.members.map(m=>({id:m.id,name:m.name,char:m.char,team:m.team,ready:m.ready,online:!!m.c}))})}
const freeTeam=r=>r.members.filter(m=>m.team===0).length<2?0:1;
function add(c,r,d){const save=Acc.saveOf(c.uid),m={uid:c.uid,id:r.next++,token:crypto.randomBytes(16).toString('hex'),name:c.name,char:save.owned.includes(d.char)?d.char:save.equipped,team:freeTeam(r),ready:false,c};r.members.push(m);c.room=r;c.m=m;lobby(r)}
function remove(r,m){r.members.splice(r.members.indexOf(m),1);clearTimeout(m.timer);if(r.sim&&m.slot!==undefined)r.sim.control(m.slot,false);if(!r.members.length){stop(r);rooms.delete(r.code)}else lobby(r)}
function drop(c){const{room:r,m}=c;if(stopping||!r||m.c!==c)return;m.c=null;m.ready=false;if(r.sim)r.sim.control(m.slot,false); // CPU covers while away
 m.timer=setTimeout(()=>remove(r,m),HOLD);lobby(r)}
function handle(c,d){const err=msg=>c.send({type:'error',msg}),r=c.room,m=c.m;
 if(d.type==='ping')return c.send({type:'pong',t:d.t});
 if(d.type==='create'){if(r)return err('Leave your current room first.');if(rooms.size>=MAX_ROOMS)return err('The server is busy. Try again later.');let code;do code=Array.from({length:5},()=>ALPHA[crypto.randomInt(ALPHA.length)]).join('');while(rooms.has(code));
  const nr={code,members:[],host:0,next:0,sim:null};rooms.set(code,nr);return add(c,nr,d)}
 if(d.type==='join'||d.type==='rejoin'){if(r)return err('Leave your current room first.');const t=rooms.get(String(d.code).toUpperCase().trim());if(!t)return c.send({type:'error',msg:'No room with that code.',fatal:true});
  if(d.type==='rejoin'){const x=t.members.find(m=>m.token===d.token);if(!x||x.uid!==c.uid)return c.send({type:'error',msg:'Your place in that room has expired.',fatal:true});if(x.c){x.c.room=null;x.c.sock.destroy()}clearTimeout(x.timer);x.c=c;c.room=t;c.m=x;lobby(t);
   if(t.sim&&x.slot!==undefined){t.sim.control(x.slot,true);c.send({type:'start',roster:t.roster,slot:x.slot})}return}
  if(t.sim)return err('That match has already started.');if(t.members.some(x=>x.uid===c.uid))return err('This account is already in that room.');if(t.members.length>=4)return err('That room is full (4 of 4).');return add(c,t,d)}
 if(!r)return err('You are not in a room.');
 if(d.type==='leave'){c.room=null;remove(r,m);return c.send({type:'left'})}
 if(d.type==='input'){if(r.sim&&m.slot!==undefined&&d.i)r.sim.input(m.slot,d.i);return}
 if(d.type==='test'&&TESTING){r.sim?.test(d);return}
 if(r.sim)return err('The match is already running.');
 if(d.type==='update'){if(CHARS.includes(d.char)){if(!Acc.saveOf(m.uid).owned.includes(d.char))return err('You have not unlocked that character.');m.char=d.char}if((d.team===0||d.team===1)&&d.team!==m.team){if(r.members.filter(x=>x.team===d.team).length>=2)return err('That team is full.');m.team=d.team;m.ready=false}if(typeof d.ready==='boolean')m.ready=d.ready;return lobby(r)}
 if(d.type==='start'){if(m.id!==r.host)return err('Only the host can start.');if([0,1].some(t=>!r.members.some(x=>x.team===t)))return err('Each team needs at least one player.');if(r.members.some(x=>!x.c||!x.ready))return err('Everyone must be connected and ready.');return start(r)}}
function start(r){const roster=[];for(const team of[0,1]){const h=r.members.filter(m=>m.team===team);for(let slot=0;slot<2;slot++){const m=h[slot],i=roster.length;if(m)m.slot=i;roster.push({team,slot,charId:m?m.char:CHARS[crypto.randomInt(5)],human:!!m,inputId:'n'+i,name:m?m.name:'CPU'})}}
 try{r.sim=Sim.create();r.sim.start(roster)}catch(e){console.error(e);r.sim=null;return connected(r).forEach(m=>m.c.send({type:'error',msg:'The server could not start the match.'}))}
 r.roster=roster;for(const m of connected(r))m.c.send({type:'start',roster,slot:m.slot});
 let last=Date.now(),acc=0,n=0,over=0;
 r.loop=setInterval(()=>{const now=Date.now();acc+=Math.min(.25,(now-last)/1000);last=now;
  try{while(acc>=1/60){r.sim.tick(1/60);acc-=1/60;if(++n%2===0){const s=r.sim.snap(),f=frame(1,Buffer.from(JSON.stringify({type:'snap',s},(k,v)=>typeof v==='number'?Math.round(v*1000)/1000:v)));
     connected(r).forEach(m=>{const k=m.c.sock;if(!k.destroyed&&k.writableLength<65536)k.write(f)}); // skip, don't queue, on slow links
     if(s.match.state==='end'&&!over){over=now;const[x,y]=s.match.score;for(const p of connected(r))if(p.slot!==undefined)Acc.record(p.uid,x!==y&&p.team===(x>y?0:1))}}}
   if(over&&now-over>6000)finish(r)}catch(e){console.error(e);finish(r,'The match ended because of a server error.')}},1000/60)}
function stop(r){clearInterval(r.loop);r.sim=null}
function finish(r,msg){stop(r);for(const m of r.members){m.ready=false;delete m.slot}for(const m of connected(r)){m.c.send({type:'over',msg})}lobby(r)}
let stopping=false;
function shutdown(){if(stopping)return;stopping=true;for(const r of rooms.values()){stop(r);r.members.forEach(m=>clearTimeout(m.timer))}for(const s of socks)s.destroy();server.close(()=>process.exit(0));server.closeAllConnections();setTimeout(()=>process.exit(1),3000).unref()}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);process.on('disconnect',shutdown);
server.on('error',e=>{console.error('Server failed to start: '+e.message);process.exit(1)});
server.listen(PORT,process.env.HOST,()=>console.log('PROJECT: STRIKER server on http://localhost:'+PORT));
