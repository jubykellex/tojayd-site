'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const T=require('../api/_lib/turnover');
function response(){return{statusCode:0,headers:{},body:null,headersSent:false,setHeader(k,v){this.headers[k]=v;},end(v){this.body=v;this.headersSent=true;}};}
async function call(fn,{method='POST',url='/api/turnover/',body={},headers={}}={}){const req={method,url,body,headers:{'x-forwarded-for':'198.51.100.5',...headers}};const res=response();await fn(req,res,global.__TOJAYD_DB);return res;}
function goodBody(type='before_arrival'){return{action:'submit',pin:'test-passcode',guestName:'Example Guest',checkIn:'2026-12-25',checkOut:'2026-12-27',stayDates:'25 Dec – 27 Dec 2026',roomsBooked:'Entire home',checkType:type,checkedBy:'Example Staff',checklist:Object.fromEntries(T.CHECKS.map(c=>[c.key,true])),counts:Object.fromEntries(T.COUNTS.map(c=>[c.key,4])),notes:'',videoSent:true};}
const realPin=process.env.TURNOVER_PIN,realAdmin=process.env.ADMIN_PASSWORD;
test.after(()=>{if(realPin===undefined)delete process.env.TURNOVER_PIN;else process.env.TURNOVER_PIN=realPin;if(realAdmin===undefined)delete process.env.ADMIN_PASSWORD;else process.env.ADMIN_PASSWORD=realAdmin;delete global.__TOJAYD_DB;T.resetRateLimit();});

test('PIN configuration, wrong PIN lockout, and correct PIN',async()=>{
  const fn=require('../api/turnover');const attempts=new Map();let now=Date.now();const oldNow=Date.now;Date.now=()=>now;
  global.__TOJAYD_DB=async(sql,params)=>{const key=params[0];if(sql.startsWith('SELECT failures')){const a=attempts.get(key);return a?[{failures:a.failures,window_start:new Date(a.start).toISOString()}]:[];}if(sql.startsWith('INSERT INTO turnover_pin_attempts')){const a=attempts.get(key),expired=!a||now-a.start>=900000,next=expired?{failures:1,start:now}:{failures:a.failures+1,start:a.start};attempts.set(key,next);return[{failures:next.failures,window_start:new Date(next.start).toISOString()}];}if(sql.startsWith('DELETE FROM turnover_pin_attempts')){attempts.delete(key);return [];}throw new Error('unexpected query');};
  try {
    delete process.env.TURNOVER_PIN;T.resetRateLimit();let r=await call(fn,{body:{action:'verify_pin',pin:'test-passcode'}});assert.equal(r.statusCode,503);assert.match(r.body,/turnover_not_configured/);
    process.env.TURNOVER_PIN='test-passcode';T.resetRateLimit();r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401);
    const hash=require('crypto').createHash('sha256').update('198.51.100.5').digest('hex');assert.ok(attempts.has(hash));assert.equal(attempts.has('198.51.100.5'),false);
    for(let i=1;i<5;i++){r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401);}
    r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,429);assert.match(r.body,/too_many_attempts/);assert.ok(JSON.parse(r.body).retryAfterSeconds>0);
    now+=900001;r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401,'expired window accepts a new failure');assert.equal(attempts.get(hash).failures,1);
    r=await call(fn,{body:{action:'verify_pin',pin:'test-passcode'}});assert.equal(r.statusCode,200);assert.deepEqual(JSON.parse(r.body),{ok:true});assert.equal(attempts.has(hash),false,'success clears persisted failures');
  } finally { Date.now=oldNow; }
});

test('PIN limiter fails closed when the DB is unavailable and falls back once for a missing table',async()=>{
  const fn=require('../api/turnover');process.env.TURNOVER_PIN='test-passcode';T.resetRateLimit();global.__TOJAYD_DB=null;
  let r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,503);assert.match(r.body,/turnover_rate_limit_unavailable/);
  let warnings=0;const oldWarn=console.warn;console.warn=()=>{warnings++;};
  try {
    global.__TOJAYD_DB=async(sql)=>{if(sql==='SELECT 1')return[{'?column?':1}];const e=new Error('relation "turnover_pin_attempts" does not exist');e.code='42P01';throw e;};
    for(let i=0;i<5;i++){r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401);}
    r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,429);assert.equal(warnings,1);
    global.__TOJAYD_DB=async()=>{throw new Error('database unavailable');};r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,503);
  } finally {console.warn=oldWarn;}
});

test('submission validation accepts a valid JPEG and rejects bad MIME and oversized photos',()=>{
  assert.equal(T.CHECKS.length,31);assert.equal(T.COUNTS.length,5);
  const b=goodBody();b.photo={mime:'image/jpeg',name:'damage.jpg',dataB64:Buffer.from([0xff,0xd8,0xff,0xdb,0x00,0x43]).toString('base64')};assert.equal(T.validateSubmission(b).ok,true);
  b.photo={mime:'image/jpeg',name:'text.jpg',dataB64:Buffer.from('plain text').toString('base64')};assert.ok(T.validateSubmission(b).errors.includes('photo_data'));
  b.photo.mime='image/svg+xml';assert.ok(T.validateSubmission(b).errors.includes('photo_mime'));
  b.photo={mime:'image/jpeg',name:'big.jpg',dataB64:Buffer.alloc(2*1024*1024+1).toString('base64')};assert.ok(T.validateSubmission(b).errors.includes('photo_size'));
});

test('turnover submit rejects invalid payload and stores valid rows with parameterised SQL',async()=>{
  process.env.TURNOVER_PIN='test-passcode';T.resetRateLimit();let seen;
  global.__TOJAYD_DB=async(sql,params)=>{seen={sql,params};return[{id:41,created_at:'2026-12-23T10:00:00Z',stay_key:params[0]}];};
  const fn=require('../api/turnover');let r=await call(fn,{body:{...goodBody(),guestName:''}});assert.equal(r.statusCode,400);
  r=await call(fn,{body:goodBody()});assert.equal(r.statusCode,201);assert.match(seen.sql,/\$1/);assert.ok(Array.isArray(seen.params));assert.equal(seen.params[1],'Example Guest');assert.match(JSON.parse(r.body).stay_key,/example guest/);
  r=await call(fn,{body:goodBody('after_checkout')});assert.equal(r.statusCode,201);
});

test('admin turnover list groups before and after and protects photos',async()=>{
  process.env.ADMIN_PASSWORD='test-admin-password';process.env.TURNOVER_PIN='test-passcode';
  const before={id:4,stay_key:'same-stay',guest_name:'Example Guest',stay_dates:'25 Dec – 27 Dec 2026',rooms_booked:'Entire home',check_type:'before_arrival',checked_by:'Staff A',checklist:{keys_handed:true,wifi_tested:true},counts:{keys_remotes:3,plates_glasses:8,cutlery:8,bath_towels:6,hand_towels:4},notes:'',video_sent:true,has_photo:false,created_at:'2026-12-23T09:00:00Z'};
  const after={...before,id:5,check_type:'after_checkout',checked_by:'Staff B',checklist:{keys_handed:false,wifi_tested:true},counts:{keys_remotes:2,plates_glasses:8,cutlery:8,bath_towels:5,hand_towels:4},notes:'One key missing',video_sent:false,has_photo:true,created_at:'2026-12-23T10:00:00Z'};
  global.__TOJAYD_DB=async(sql,params)=>{if(sql.includes('photo_data_b64,photo_mime'))return[{photo_data_b64:Buffer.from('photo').toString('base64'),photo_mime:'image/jpeg'}];return[before,after];};
  const fn=require('../api/admin');let r=await call(fn,{method:'GET',url:'/api/admin/?action=turnover'});assert.equal(r.statusCode,401);
  r=await call(fn,{method:'GET',url:'/api/admin/?action=turnover',headers:{'x-admin-key':'test-admin-password'}});assert.equal(r.statusCode,200);const grouped=JSON.parse(r.body).stays[0];assert.equal(grouped.count_diffs.length,2);assert.deepEqual(grouped.count_diffs.map(x=>[x.key,x.before,x.after]),[['keys_remotes',3,2],['bath_towels',6,5]]);assert.deepEqual(grouped.regressed_items.map(x=>x.key),['keys_handed']);
  r=await call(fn,{method:'GET',url:'/api/admin/?action=turnover_photo&id=5'});assert.equal(r.statusCode,401);
  r=await call(fn,{method:'GET',url:'/api/admin/?action=turnover_photo&id=5',headers:{'x-admin-key':'test-admin-password'}});assert.equal(r.statusCode,200);assert.equal(r.headers['X-Content-Type-Options'],'nosniff');assert.deepEqual(r.body,Buffer.from('photo'));
});

test('WhatsApp summary includes Message 2 headings, per-item marks, counts and video status',()=>{
  const summary=require('../turnover/summary');const items=T.CHECKS.map(c=>[c.key,c.section,c.label]),counts=T.COUNTS.map(c=>[c.key,c.label]);const data=goodBody();data.checklist[items[1][0]]=false;
  const text=summary({id:41},data,items,counts);assert.match(text,/TOJAYD TURNOVER CHECK · Before arrival/);assert.match(text,/Check ID: TC-41/);assert.match(text,/✅ Keys and remotes collected \/ handed over/);assert.match(text,/❌ Wi-Fi router on and internet tested/);assert.match(text,/Keys & remotes: 4/);assert.match(text,/60-second video: Sent/);
});

test('23 Dec inventory update: legacy starter_pack accepted, missing throws tolerated, unknown keys still rejected',()=>{
  assert.equal(T.CHECKS.length,31);assert.ok(T.CHECKS.some(c=>c.key==='throws'));assert.ok(!T.CHECKS.some(c=>c.key==='starter_pack'));
  const b=goodBody();b.checklist.starter_pack=true;let v=T.validateSubmission(b);assert.equal(v.ok,true);assert.equal(v.value.checklist.starter_pack,true);
  const o=goodBody();delete o.checklist.throws;o.checklist.starter_pack=false;v=T.validateSubmission(o);assert.equal(v.ok,true);assert.equal(v.value.checklist.throws,false);
  const u=goodBody();u.checklist.made_up=true;assert.ok(T.validateSubmission(u).errors.includes('checklist'));
  const m=goodBody();delete m.checklist.wifi_tested;assert.ok(T.validateSubmission(m).errors.includes('checklist'));
  const labels=T.CHECKS.map(c=>c.label).join('|');for(const t of ['Throws: 7 throws','Cutlery set (9 counts)','AC (1 split and 4 wall panels AC)','Bath towel — 1 each in every room (total of 6 towels)','Hand towel — 1 each in the rooms & 1 in the kitchen (total of 5 towels)'])assert.ok(labels.includes(t),t);
  assert.ok(!labels.includes('Starter pack'));
});
