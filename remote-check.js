// Smoke test against a running server: node remote-check.js https://your-app.example
const url=(process.argv[2]||'http://localhost:8080').replace(/^http/,'ws');
const die=m=>{console.log('FAIL '+m);process.exit(1)};setTimeout(()=>die('timed out'),120000);
const http=url.replace(/^ws/,'http'),PW=require('crypto').randomBytes(12).toString('hex');
const post=(p,body,cookie='')=>fetch(http.replace(/\/$/,'')+'/api/'+p,{method:'POST',headers:{'content-type':'application/json',cookie},body:JSON.stringify(body)});
const client=async()=>{const n='chk_'+require('crypto').randomBytes(5).toString('hex'),r=await post('register',{username:n,email:n+'@check.invalid',password:PW,confirm:PW});if(!r.ok)die('register: '+(await r.json()).error);const cookie=r.headers.get('set-cookie').split(';')[0];return new Promise(res=>{const ws=new WebSocket(url,{headers:{cookie}}),q=[];let wake;ws.onerror=()=>die('cannot connect to '+url);
 ws.onmessage=e=>{q.push(JSON.parse(e.data));wake&&wake()};
 ws.onopen=()=>res({remove:()=>post('delete',{password:PW},cookie),send:o=>ws.send(JSON.stringify(o)),close:()=>ws.close(),async next(f){for(;;){while(q.length){const d=q.shift();if(d.type==='error')die(d.msg);if(f(d))return d}await new Promise(r=>wake=r)}}})})};
const type=t=>d=>d.type===t;
(async()=>{const A=await client(),B=await client();A.send({type:'create',name:'CheckA'});const l=await A.next(type('lobby'));console.log('PASS room '+l.code);
 B.send({type:'join',code:l.code,name:'CheckB'});await B.next(d=>d.type==='lobby'&&d.players.length===2);console.log('PASS join by code');
 const t=Date.now();A.send({type:'ping',t});await A.next(type('pong'));console.log('PASS round trip '+(Date.now()-t)+' ms');
 A.send({type:'update',ready:true});B.send({type:'update',team:1});B.send({type:'update',ready:true});await A.next(d=>d.type==='lobby'&&d.players.every(p=>p.ready));
 A.send({type:'start'});await A.next(type('start'));await B.next(type('start'));await A.next(type('snap'));console.log('PASS match running');
 let n=0,t0=Date.now();await B.next(d=>d.type==='snap'&&++n===90);console.log('PASS '+Math.round(90000/(Date.now()-t0))+' updates/s (target 30)');
 A.send({type:'leave'});B.send({type:'leave'});await B.next(type('left'));A.close();B.close();await A.remove();await B.remove();console.log('ALL PASSED');process.exit(0)})();
