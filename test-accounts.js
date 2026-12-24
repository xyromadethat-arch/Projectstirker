// Account and security tests against a normal (non-test-mode) server.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const PORT=8898,base='http://localhost:'+PORT,dir=fs.mkdtempSync(path.join(os.tmpdir(),'striker-')),DB=path.join(dir,'a.db');
const env={...process.env,PORT,DB_PATH:DB,CODES:'WELCOME:12',NODE_ENV:'test'};delete env.STRIKER_TEST;
let srv,fails=0;const ok=(n,v)=>{if(!v)fails++;console.log((v?'PASS ':'FAIL ')+n)};
const boot=async()=>{srv=spawn(process.execPath,['server.js'],{cwd:__dirname,env,stdio:'ignore'});for(let i=0;i<100;i++){try{if((await fetch(base+'/health',{headers:{connection:'close'}})).ok)return}catch(e){}await new Promise(r=>setTimeout(r,100))}throw Error('no server')};
const stop=()=>new Promise(r=>{srv.once('exit',r);srv.kill()});
const call=async(p,body,cookie='',headers={})=>{const r=await fetch(base+'/api/'+p,{method:body?'POST':'GET',headers:{connection:'close','content-type':'application/json',cookie,...headers},body:body&&JSON.stringify(body)});return{status:r.status,d:await r.json(),set:r.headers.get('set-cookie')||''}};
const sock=(cookie,origin)=>new Promise(res=>{const ws=new WebSocket('ws://localhost:'+PORT,{headers:{...(cookie&&{cookie}),...(origin&&{origin})}}),q=[];ws.onmessage=e=>q.push(JSON.parse(e.data));ws.onerror=()=>res(null);ws.onopen=()=>res({ws,q,ask:async o=>{q.length=0;ws.send(JSON.stringify(o));await new Promise(r=>setTimeout(r,200));return q[0]||{}}})});
// A database made by the email version must keep accounts, sessions, progress and codes.
async function upgrade(){const{DatabaseSync}=require('node:sqlite'),crypto=require('crypto'),sha=v=>crypto.createHash('sha256').update(v).digest('hex');
 env.DB_PATH=path.join(dir,'old.db');const db=new DatabaseSync(env.DB_PATH),token='ab'.repeat(32),salt='cd'.repeat(16);
 db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE COLLATE NOCASE,email TEXT NOT NULL UNIQUE COLLATE NOCASE,pass TEXT NOT NULL,recovery TEXT NOT NULL,save TEXT NOT NULL,matches INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE sessions(token TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
 CREATE TABLE redeemed(user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,code TEXT NOT NULL,PRIMARY KEY(user,code));`);
 db.prepare('INSERT INTO users VALUES(7,?,?,?,?,?,9,4)').run('Veteran','old@example.com',salt+':'+crypto.scryptSync('old-password',salt,64).toString('hex'),sha('oldcode'),JSON.stringify({owned:['isagi','rin'],equipped:'rin',pieces:6,pity:33}));
 db.prepare('INSERT INTO sessions VALUES(?,7,?)').run(sha(token),Date.now()+1e7);db.exec("INSERT INTO redeemed VALUES(7,'WELCOME')");db.close();
 await boot();const me=(await call('me',null,'sid='+token)).d;
 ok('upgrade keeps session and progress',me.user==='Veteran'&&me.save.pieces===6&&me.save.pity===33&&me.save.equipped==='rin'&&me.matches===9&&me.onlineWins===4);
 ok('upgrade keeps redeemed codes and removes email',me.redeemed[0]==='WELCOME'&&!('email' in me));
 ok('old account logs in with its password',(await call('login',{username:'Veteran',password:'old-password'})).status===200);
 await stop();await boot(); // second start must not migrate again
 ok('old recovery code still works',(await call('recover',{username:'Veteran',recovery:'oldcode',password:'new-password-2',confirm:'new-password-2'})).status===200);
 const after=new DatabaseSync(env.DB_PATH);ok('email column is gone',!after.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='email'));after.close();
 ok('exactly one backup made',fs.readdirSync(dir).filter(f=>f.includes('.before-no-email-')&&!/-(wal|shm)$/.test(f)).length===1)}
(async()=>{try{await boot();const reg={username:'Kaito',password:'correct-horse',confirm:'correct-horse'};
 ok('mismatched confirmation refused',(await call('register',{...reg,confirm:'x'})).status===400);
 const r=await call('register',reg),jar=r.set.split(';')[0];ok('register, HttpOnly strict cookie',r.status===200&&/HttpOnly; SameSite=Strict/.test(r.set));
 ok('no hashes in responses',!/pass|scrypt/i.test(JSON.stringify(Object.keys(r.d))));
 ok('duplicate username (any case) refused',(await call('register',{...reg,username:'KAITO'})).status===409);
 ok('password not stored in plain text',![DB,DB+'-wal'].some(f=>fs.existsSync(f)&&fs.readFileSync(f).includes('correct-horse')));
 ok('wrong password refused',(await call('login',{username:'Kaito',password:'nope-nope'})).status===401);
 ok('login by username, any case',(await call('login',{username:'kaito',password:'correct-horse'})).status===200);
 ok('guest websocket refused',!await sock());ok('foreign-origin websocket refused',!await sock(jar,'https://evil.example'));
 ok('foreign-origin request refused',(await call('redeem',{code:'WELCOME'},jar,{origin:'https://evil.example'})).status===403);
 ok('guest cannot spin',(await call('spin',{n:1})).status===401);
 ok('cannot spin without pieces',(await call('spin',{n:10,pieces:999},jar)).status===400);
 ok('cannot equip a locked character',(await call('equip',{id:'rin'},jar)).status===400);
 const s=await sock(jar),l=await s.ask({type:'create',char:'rin',name:'Fake'});ok('lobby uses account name and owned character',l.players?.[0].name==='Kaito'&&l.players[0].char==='isagi');
 ok('locked character refused in lobby',/unlocked/.test((await s.ask({type:'update',char:'rin'})).msg));
 ok('code redeemed once',(await call('redeem',{code:'welcome'},jar)).d.save.pieces===12&&(await call('redeem',{code:'WELCOME'},jar)).status===409);
 const sp=await call('spin',{n:10},jar);ok('server-side spin charges and records pity',sp.d.results.length===10&&sp.d.save.pieces===2&&sp.d.save.totalSpins===10);
 await stop();await boot();const again=(await call('login',{username:'Kaito',password:'correct-horse'}));ok('progress survives restart and second login',again.d.save.totalSpins===10&&again.d.redeemed[0]==='WELCOME');
 ok('session survives restart',(await call('me',null,jar)).d.user==='Kaito');
 await call('logout',{},jar);ok('logout ends the session',(await call('me',null,jar)).d.user===null);
 const rec=await call('recover',{username:'Kaito',recovery:r.d.recovery,password:'new-password-1',confirm:'new-password-1'});ok('recovery code resets password',rec.status===200&&rec.d.recovery!==r.d.recovery);
 ok('old password and used code rejected',(await call('login',{username:'Kaito',password:'correct-horse'})).status===401&&(await call('recover',{username:'Kaito',recovery:r.d.recovery,password:'abcdefgh1',confirm:'abcdefgh1'})).status===401);
 let last;for(let i=0;i<11;i++)last=await call('login',{username:'ghost',password:'xxxxxxxx'});ok('login attempts rate limited',last.status===429);
 await stop();await upgrade();
}catch(e){fails++;console.log('ERROR '+e.message)}
 if(srv.exitCode===null)await stop();fs.rmSync(dir,{recursive:true,force:true});console.log(fails+' failures');process.exitCode=fails?1:0})();
