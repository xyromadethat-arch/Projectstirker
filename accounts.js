// Accounts, sessions and server-owned progress (SQLite). The browser never writes progress.
const {DatabaseSync}=require('node:sqlite'),crypto=require('crypto'),fs=require('fs'),path=require('path'),vm=require('vm'),{promisify}=require('util');
const Sim=require('./sim'),scrypt=promisify(crypto.scrypt);
const PROD=process.env.NODE_ENV==='production',TESTING=!!process.env.STRIKER_TEST&&!PROD,DAYS=30;
const file=process.env.DB_PATH||path.join(__dirname,'data','striker.db');fs.mkdirSync(path.dirname(file),{recursive:true});
const db=new DatabaseSync(file);
db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE COLLATE NOCASE,email TEXT NOT NULL UNIQUE COLLATE NOCASE,pass TEXT NOT NULL,recovery TEXT NOT NULL,save TEXT NOT NULL,matches INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS redeemed(user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,code TEXT NOT NULL,PRIMARY KEY(user,code));`);
const get=(s,...a)=>db.prepare(s).get(...a),run=(s,...a)=>db.prepare(s).run(...a),sha=v=>crypto.createHash('sha256').update(v).digest('hex');
// ---- the game's own gacha rules, run server-side ----
let mem=null;const ctx=Sim.makeContext({crypto:crypto.webcrypto,localStorage:{getItem:()=>mem,setItem:(k,v)=>{mem=v}}});
vm.runInContext(Sim.html.match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
const G=vm.runInContext(Sim.html.split('// >>> GACHA CORE START')[1].split('// <<< GACHA CORE END')[0]+';GACHA',ctx),ALL=JSON.parse(vm.runInContext('JSON.stringify(Object.keys(CHARS))',ctx));
function withSave(uid,fn){mem=get('SELECT save FROM users WHERE id=?',uid)?.save??null;G.load();const out=fn(G);run('UPDATE users SET save=? WHERE id=?',JSON.stringify(G.state),uid);return out}
const saveOf=uid=>JSON.parse(get('SELECT save FROM users WHERE id=?',uid).save);
// ---- passwords ----
const hash=async(pw,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+(await scrypt(pw,salt,64)).toString('hex');
const verify=async(pw,stored)=>crypto.timingSafeEqual(Buffer.from(await hash(pw,stored.split(':')[0])),Buffer.from(stored));
const DUMMY='00:'+'0'.repeat(128);
const newRecovery=()=>crypto.randomBytes(12).toString('hex');
// ---- rate limits ----
const hits=new Map();function limit(key,max,ms=9e5){const now=Date.now();let h=hits.get(key);if(!h||h.end<now){if(hits.size>5000)hits.clear();hits.set(key,h={n:0,end:now+ms})}if(++h.n>max)throw [429,'Too many attempts. Try again later.']}
// ---- sessions ----
const cookie=q=>/(?:^|;\s*)sid=([a-f0-9]{64})/.exec(q.headers.cookie||'')?.[1];
const sameOrigin=q=>{const o=q.headers.origin;if(!o)return true;try{return new URL(o).host===q.headers.host}catch(e){return false}};
function session(q){const t=cookie(q);if(!t||!sameOrigin(q))return null;const s=get('SELECT u.id uid,u.username name,s.token session FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?',sha(t),Date.now());return s||null}
const setCookie=(r,v,age)=>r.setHeader('set-cookie',`sid=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${PROD?'; Secure':''}`);
function signIn(r,uid){const t=crypto.randomBytes(32).toString('hex');run('DELETE FROM sessions WHERE expires<?',Date.now());run('INSERT INTO sessions VALUES(?,?,?)',sha(t),uid,Date.now()+DAYS*864e5);setCookie(r,t,DAYS*86400)}
const profile=uid=>{const u=get('SELECT username,email,matches,wins FROM users WHERE id=?',uid);return{user:u.username,email:u.email,matches:u.matches,onlineWins:u.wins,save:saveOf(uid),redeemed:db.prepare('SELECT code FROM redeemed WHERE user=?').all(uid).map(x=>x.code)}};
const byLogin=id=>get('SELECT * FROM users WHERE username=? OR email=?',id,id);
const checkNew=d=>{const p=String(d.password||'');if(p.length<8||p.length>128)throw[400,'Password must be 8 to 128 characters.'];if(p!==d.confirm)throw[400,'Passwords do not match.'];return p};
const codes=()=>new Map((process.env.CODES||'').split(',').map(x=>x.split(':')).filter(x=>x[0]&&+x[1]>0).map(([c,n])=>[c.trim().toUpperCase(),Math.floor(+n)]));
let revoke=()=>{};
const routes={
 async register(d,q,r,ip){limit('reg'+ip,30,36e5);const name=String(d.username||''),email=String(d.email||'').trim().toLowerCase();
  if(!/^\w{3,16}$/.test(name))throw[400,'Username: 3 to 16 letters, numbers or _.'];if(email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw[400,'Enter a valid email address.'];
  const pw=await hash(checkNew(d)),code=newRecovery(),start={owned:TESTING?ALL:['isagi'],equipped:'isagi'};mem=JSON.stringify(start);G.load();
  let id;try{id=run('INSERT INTO users(username,email,pass,recovery,save) VALUES(?,?,?,?,?)',name,email,pw,sha(code),JSON.stringify(G.state)).lastInsertRowid}catch(e){if(/UNIQUE/.test(e.message))throw[409,'That username or email is already registered.'];throw e}
  signIn(r,Number(id));return{...profile(Number(id)),recovery:code}},
 async login(d,q,r,ip){const who=String(d.login||'').trim().toLowerCase();limit('ip'+ip,60);limit('login'+who,10);const u=byLogin(who);
  if(!await verify(String(d.password||'').slice(0,128),u?u.pass:DUMMY)||!u)throw[401,'Wrong username/email or password.'];signIn(r,u.id);return profile(u.id)},
 async recover(d,q,r,ip){const who=String(d.login||'').trim().toLowerCase();limit('ip'+ip,60);limit('rec'+who,5);const pw=checkNew(d),u=byLogin(who);
  if(!u||u.recovery!==sha(String(d.recovery||'').trim().toLowerCase()))throw[401,'Wrong account or recovery code.'];const code=newRecovery();
  run('UPDATE users SET pass=?,recovery=? WHERE id=?',await hash(pw),sha(code),u.id);run('DELETE FROM sessions WHERE user=?',u.id);revoke({uid:u.id});signIn(r,u.id);return{...profile(u.id),recovery:code}},
 logout(d,q,r){const s=session(q);if(s){run('DELETE FROM sessions WHERE token=?',s.session);revoke({session:s.session})}setCookie(r,'',0);return{}},
 spin(d,q,r,ip,s){const out=withSave(s.uid,g=>g.spin(d.n));if(!out.ok)throw[400,out.reason==='insufficient'?'Not enough Puzzle Pieces.':'Cannot spin.'];return{...profile(s.uid),results:out.results}},
 equip(d,q,r,ip,s){if(!withSave(s.uid,g=>g.equip(String(d.id))))throw[400,'You have not unlocked that character.'];return profile(s.uid)},
 redeem(d,q,r,ip,s){limit('code'+s.uid,10);const code=String(d.code||'').trim().toUpperCase(),n=codes().get(code);if(!n)throw[400,'Invalid code.'];
  try{run('INSERT INTO redeemed VALUES(?,?)',s.uid,code)}catch(e){throw[409,'You already redeemed that code.']}
  const save=saveOf(s.uid);save.pieces+=n;run('UPDATE users SET save=? WHERE id=?',JSON.stringify(save),s.uid);return{...profile(s.uid),added:n}},
 async delete(d,q,r,ip,s){limit('del'+s.uid,5);if(!await verify(String(d.password||''),get('SELECT pass FROM users WHERE id=?',s.uid).pass))throw[401,'Wrong password.'];run('DELETE FROM users WHERE id=?',s.uid);revoke({uid:s.uid});setCookie(r,'',0);return{}}};
const PUBLIC=['register','login','recover','logout'];
async function handle(q,r){const send=(c,o)=>{r.writeHead(c,{'content-type':'application/json','cache-control':'no-store'});r.end(JSON.stringify(o))};
 try{const name=q.url.split('?')[0].slice(5);
  if(q.method==='GET'&&name==='me'){const s=session(q);return send(200,s?profile(s.uid):{user:null})}
  if(q.method!=='POST'||!Object.hasOwn(routes,name))throw[404,'Not found.'];
  if(!sameOrigin(q)||!String(q.headers['content-type']).startsWith('application/json'))throw[403,'Request refused.'];
  let body='';for await(const c of q){body+=c;if(body.length>4096)throw[413,'Request too large.']}
  let d;try{d=JSON.parse(body||'{}')||{}}catch(e){throw[400,'Bad request.']}
  const s=PUBLIC.includes(name)?null:session(q);if(!s&&!PUBLIC.includes(name))throw[401,'Please log in.'];
  const ip=(PROD&&q.headers['x-forwarded-for']?.split(',').pop().trim())||q.socket.remoteAddress;
  send(200,await routes[name](d,q,r,ip,s))}
 catch(e){if(Array.isArray(e))return send(e[0],{error:e[1]});console.error(e.message);send(500,{error:'Server error.'})}}
// called only by the match server, with the server-simulated result
function record(uid,won){run('UPDATE users SET matches=matches+1,wins=wins+? WHERE id=?',won?1:0,uid);if(won)withSave(uid,g=>g.recordWin())}
module.exports={handle,session,saveOf,record,onRevoke:f=>revoke=f,close:()=>db.close()};
