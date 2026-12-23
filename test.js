const {fork,spawn}=require('child_process'),PORT=8899,wait=ms=>new Promise(r=>setTimeout(r,ms));
const srv=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,PORT,DB_PATH:require('path').join(require('os').tmpdir(),'striker-test-'+process.pid+'.db'),STRIKER_TEST:'1',NODE_ENV:'test',HOLD_MS:'4000'},stdio:['ignore','inherit','inherit','ipc']});
let seq=0,fails=0,done=false;const kids=[];
const exited=p=>new Promise(r=>{if(p.exitCode!==null||p.signalCode)return r(p.exitCode);const t=setTimeout(()=>p.kill('SIGKILL'),4000);p.once('exit',c=>{clearTimeout(t);r(c)})});
async function finish(err){if(done)return;done=true;clearTimeout(guard);if(err){fails++;console.log('ERROR '+err.message)}
 kids.forEach(k=>k.kill());srv.kill('SIGTERM');const[code]=await Promise.all([exited(srv),...kids.map(exited)]);
 if(!err)ok('server shuts down cleanly (exit '+code+')',code===0||process.platform==='win32');
 console.log(fails+' failures');process.exitCode=fails?1:0;setTimeout(()=>{console.log('runner still had open handles');process.exit(1)},5000).unref()}
const guard=setTimeout(()=>finish(Error('suite timed out after 120 s')),120000);
srv.on('exit',c=>{if(!done)finish(Error('server exited early with code '+c))});
function client(kind){const k=fork(__dirname+'/test-client.js',[kind,PORT],{cwd:__dirname}),w={};kids.push(k);k.on('message',([id,o])=>{w[id]?.(o);delete w[id]});k.on('exit',c=>{if(!done)finish(Error(kind+' client exited with code '+c))});
 return(op,arg)=>new Promise((r,j)=>{const id=++seq,t=setTimeout(()=>j(Error('client did not answer: '+op)),8000);w[id]=o=>{clearTimeout(t);r(o)};k.send([id,op,arg])})}
const ready=async()=>{for(let i=0;i<100;i++){try{if((await fetch('http://localhost:'+PORT+'/health',{headers:{connection:'close'}})).ok)return}catch(e){}await wait(100)}throw Error('server never became ready')};
const ok=(n,v)=>{if(!v)fails++;console.log((v?'PASS ':'FAIL ')+n)};
const last=async c=>(await c('snaps'))[0],msgs=async c=>{await wait(150);return c('inbox')},err=(m,re)=>m.some(x=>x.type==='error'&&re.test(x.msg)),lob=m=>m.filter(x=>x.type==='lobby').pop();
(async()=>{await ready();
 const A=client('bot'),B=client('bot'),C=client('bot'),E=client('bot'),P=client('game');await wait(2500);for(const[c,n]of[[A,'PlayerA'],[B,'PlayerB'],[C,'PlayerC'],[E,'PlayerE']])await c('open',n);
 await A('send',{type:'create',name:'A',char:'rin'});let la=lob(await msgs(A));const code=la.code,tokenA=la.token;ok('create room '+code,/^[A-Z2-9]{5}$/.test(code));
 await E('send',{type:'join',code:'ZZZZZ'});ok('invalid code error',err(await msgs(E),/No room/));
 await B('send',{type:'join',code,name:'B',char:'nagi'});await C('send',{type:'join',code,name:'C',char:'bachira'});const bTok=lob(await msgs(B)).token;
 await P('eval',`$('oCode').value='${code}';CHAR=CHARS.chigiri;$('oJoinB').onclick()`);await wait(600);
 la=lob(await msgs(A));ok('four clients in one lobby',la.players.length===4&&la.players.every(p=>p.online));
 await E('send',{type:'join',code});ok('full room refused',err(await msgs(E),/full/));
 await B('send',{type:'update',team:1});ok('full team refused',err(await msgs(B),/full/));
 await A('send',{type:'start'});ok('start blocked until ready',err(await msgs(A),/ready/));
 for(const c of[A,B,C])await c('send',{type:'update',ready:true});await P('eval',"NET.ui.send({type:'update',ready:true})");await wait(200);
 ok('ready status shared',lob(await msgs(A)).players.every(p=>p.ready));
 await B('send',{type:'start'});ok('non-host cannot start',err(await msgs(B),/host/));
 await A('send',{type:'start'});await wait(1000);const st=(await msgs(B)).find(x=>x.type==='start'),names=st.roster.map(r=>r.name),ia=names.indexOf('PlayerA'),ib=names.indexOf('PlayerB');
 const page=await P('eval',"({on:NET.on,n:players.length,chars:players.map(p=>chr(p).id),gk:GK.length,state:G.state})");ok('page client entered match '+page.chars,page.on&&page.n===4&&page.chars[0]==='chigiri'&&['rin','nagi','bachira'].every(c=>page.chars.includes(c))&&page.gk===2);
 await wait(5800);
 const sa=await A('snaps',60),sb=await B('snaps',90),set=new Set(sb.map(s=>JSON.stringify(s)));ok('two clients receive identical state',sa.slice(0,30).every(s=>set.has(JSON.stringify(s))));
 const park=[[0,0],[12,10],[0,-12],[20,-15]],order=[ia,ib,...[0,1,2,3].filter(i=>i!==ia&&i!==ib)],setup=async o=>{const pos=[];order.forEach((s,j)=>pos[s]=(o.pos||park)[j]);await A('send',{type:'test',...o,pos,owner:order[o.owner||0]});await wait(80);await A('clear');await wait(80)},
  press=async(c,i,ms=120)=>{await c('send',{type:'input',i});await wait(ms)},idle={mx:0,mz:0},seen=async f=>{await wait(100);return(await B('snaps',200)).some(f)},me=s=>s.players[ia];
 await setup({});await B('clear');let x0=(await last(A)).players[ia].p[0];await press(A,{mx:99,mz:0,p:[30,0,0]},500);await press(A,idle);const x1=(await last(B)).players[ia].p[0];ok('movement synced, speed capped, position claims ignored ('+(x1-x0).toFixed(1)+' m)',x1>x0+2&&x1-x0<9);
 await setup({});await B('clear');await press(A,{...idle,dash:true});ok('dash synced',await seen(s=>me(s).dashCd>0));
 await setup({});await B('clear');await press(A,{...idle,pass:true},300);await press(A,{...idle,passRel:true});ok('passing synced',await seen(s=>s.ball.pass&&s.ball.pass.from===ia));
 await setup({});await B('clear');await press(A,{...idle,shoot:true},400);await press(A,{...idle,shootRel:true});ok('shooting and ball velocity synced',await seen(s=>s.ball.lastKick===ia&&Math.hypot(...s.ball.v)>15)&&await seen(s=>s.ev.some(e=>e[0]==='launch')));
 await setup({pos:[[0,0],[20,18],[1.2,0],[-20,18]]});await B('clear');await press(C,{mx:-1,mz:0,tackle:true},600);await press(C,idle);ok('tackle synced',await seen(s=>s.ball.owner!==ia&&s.players[order[2]].tklCd>0));
 await setup({meter:true});await B('clear');await press(A,{...idle,awaken:true});ok('Rin awakening synced',await seen(s=>me(s).awakeT>0&&me(s).egoT>0));
 await setup({});await B('clear');await press(A,{...idle,skill:true});ok('Rin Destroyer Dribble synced',await seen(s=>me(s).ddT>0));
 await setup({owner:1,meter:true});await B('clear');await press(B,{...idle,awaken:true},300);ok('Nagi awakening synced',await seen(s=>s.players[ib].nAwk>=0||s.players[ib].nAwkOn));
 ok('keepers synced, one per team',await seen(s=>s.keepers.length===2&&s.keepers[0].x<0&&s.keepers[1].x>0));
 const team=st.roster[ia].team,dir=team?-1:1;await setup({pos:park,ball:[dir*37.9,.5,3.8,dir*30]});await wait(600);
 const sc=await last(B);ok('goal and score synced '+sc.match.score,sc.match.score[team]>=1);
 await wait(5500);const t1=(await last(A)).match.time;await wait(4000);const g=await last(C);ok('timer counts down on server and is shared',g.match.time<t1);
 const view=await P('eval',"({s:G.score,t:G.time,k:GK.map(k=>k.s.x),b:[ball.p.x,ball.p.z]})"),now=await last(A);ok('page client score, timer and keepers match server',view.s+''===now.match.score+''&&Math.abs(view.t-now.match.time)<.5&&Math.abs(view.k[0]-now.keepers[0].x)<2);
 await B('close');await wait(500);ok('disconnect: CPU covers, match continues',(await last(A)).players[ib].human===false);
 await B('open');await B('send',{type:'rejoin',code,token:bTok});await wait(500);ok('reconnect restores player',(await last(B)).players[ib].human===true);
 await msgs(C);await A('close');await wait(600);la=lob(await msgs(C));ok('host migrates',la&&la.host!==0);
 await B('send',{type:'test',pos:park,owner:0,time:.1});await wait(7000);const m=await msgs(C);ok('match ends and room returns to lobby',m.some(x=>x.type==='over')&&!lob(m).playing);
 const pe=await P('eval',"({on:NET.on,mode:G.mode,n:players.length,f:HX})");ok('page client back to menu, 1v1 roster restored',!pe.on&&pe.n===2&&pe.f===30);
 // real-network cases, page client as room member
 await C('send',{type:'leave'});await B('send',{type:'leave'});await wait(200);await A('open');await A('send',{type:'create',name:'H'});const c2=lob(await msgs(A)).code;
 await P('eval',`$('oCode').value='${c2}';$('oJoinB').onclick()`);await wait(600);await A('send',{type:'update',ready:true});await P('eval',"NET.ui.send({type:'update',ready:true})");await wait(200);await A('send',{type:'start'});await wait(800);
 await A('send',{type:'test',pos:park,owner:0,time:.1});await P('eval','NET.ui.drop()');await wait(9000);const back=await P('eval',"({on:NET.on,playing:NET.ui.on().L.playing,n:NET.ui.on().L.players.filter(p=>p.online).length})");
 ok('player who reconnects after the match ended returns to the lobby',!back.on&&!back.playing&&back.n===2);
 await finish()})().catch(finish);
