// one client per process. "bot" speaks the protocol; "game" runs the real page scripts (rendering stubbed).
const register=async(port,name)=>(await fetch('http://localhost:'+port+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:name,email:name+'@test.dev',password:'password123',confirm:'password123'})})).headers.get('set-cookie').split(';')[0];
const [,,kind,port]=process.argv,url='ws://localhost:'+port;let ws,snaps=[],inbox=[];
if(kind==='bot'){let cookie;const open=async name=>{cookie=cookie||await register(port,name);return new Promise((r,j)=>{ws=new WebSocket(url,{headers:{cookie}});ws.onopen=r;ws.onerror=()=>j(Error('connect failed'));ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.type==='snap'){snaps.push(d.s);if(snaps.length>600)snaps.shift()}else inbox.push(d)}})};
 setInterval(()=>ws&&ws.readyState===1&&ws.send('{"type":"ping"}'),2000);
 process.on('message',async([id,op,arg])=>{let out;if(op==='open')await open(arg);else if(op==='send')ws.send(JSON.stringify(arg));else if(op==='close')ws.close();else if(op==='inbox'){out=inbox;inbox=[]}else if(op==='snaps')out=snaps.slice(-(arg||1));else if(op==='clear')snaps=[];process.send([id,out])})}
else(async()=>{const Sim=require('./sim'),vm=require('vm'),cookie=await register(port,'PagePlayer');class WS extends WebSocket{constructor(u){super(u,{headers:{cookie}})}}const c=Sim.makeContext({WebSocket:WS,location:{protocol:'http:',host:'localhost:'+port},navigator:{},setInterval,performance});
 for(const m of Sim.html.matchAll(/<script>([\s\S]*?)<\/script>/g))if(!m[1].includes('const GACHA='))vm.runInContext(m[1],c);
 vm.runInContext("$('oUrl').value='';$('oCode').value='';$('oName').value='Page';setInterval(()=>{update(1/60);hit={}},16)",c);
 process.on('message',([id,op,arg])=>{const out=vm.runInContext(arg||'0',c);process.send([id,out===undefined?null:JSON.parse(JSON.stringify(out))])})})();
process.on('disconnect',()=>process.exit(0));
