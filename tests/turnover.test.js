'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const T=require('../api/_lib/turnover');
function response(){return{statusCode:0,headers:{},body:null,headersSent:false,setHeader(k,v){this.headers[k]=v;},end(v){this.body=v;this.headersSent=true;}};}
async function call(fn,{method='POST',url='/api/turnover/',body={},headers={}}={}){const req={method,url,body,headers:{'x-forwarded-for':'198.51.100.5',...headers}};const res=response();await fn(req,res,global.__TOJAYD_DB);return res;}
function goodBody(type='before_arrival'){return{action:'submit',pin:'test-passcode',guestName:'Example Guest',checkIn:'2026-12-25',checkOut:'2026-12-27',stayDates:'25 Dec – 27 Dec 2026',roomsBooked:'Entire home',checkType:type,checkedBy:'Example Staff',checklist:Object.fromEntries(T.CHECKS.map(c=>[c.key,true])),counts:Object.fromEntries(T.COUNTS.map(c=>[c.key,4])),notes:'',videoSent:true};}
const realPin=process.env.TURNOVER_PIN,realAdmin=process.env.ADMIN_PASSWORD;
test.after(()=>{if(realPin===undefined)delete process.env.TURNOVER_PIN;else process.env.TURNOVER_PIN=realPin;if(realAdmin===undefined)delete process.env.ADMIN_PASSWORD;else process.env.ADMIN_PASSWORD=realAdmin;delete global.__TOJAYD_DB;T.resetRateLimit();});

test('PIN configuration, wrong PIN lockout, and correct PIN',async()=>{
  const fn=require('../api/turnover');delete process.env.TURNOVER_PIN;T.resetRateLimit();let r=await call(fn,{body:{action:'verify_pin',pin:'test-passcode'}});assert.equal(r.statusCode,503);assert.match(r.body,/turnover_not_configured/);
  process.env.TURNOVER_PIN='test-passcode';T.resetRateLimit();r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401);
  for(let i=1;i<5;i++){r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,401);}
  r=await call(fn,{body:{action:'verify_pin',pin:'wrong'}});assert.equal(r.statusCode,429);assert.match(r.body,/too_many_attempts/);assert.ok(JSON.parse(r.body).retryAfterSeconds>0);
  T.resetRateLimit();r=await call(fn,{body:{action:'verify_pin',pin:'test-passcode'}});assert.equal(r.statusCode,200);assert.deepEqual(JSON.parse(r.body),{ok:true});
});

test('submission validation accepts a valid JPEG and rejects bad MIME and oversized photos',()=>{
  assert.equal(T.CHECKS.length,31);assert.equal(T.COUNTS.length,5);
  const b=goodBody();b.photo={mime:'image/jpeg',name:'damage.jpg',dataB64:Buffer.from('small-image').toString('base64')};assert.equal(T.validateSubmission(b).ok,true);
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
