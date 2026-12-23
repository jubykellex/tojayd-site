'use strict';
const crypto = require('crypto');
const { clientIp, isDate, db } = require('./server');

const CHECKS = [
  ['keys_handed','Keys & access','Keys and remotes collected / handed over'], ['wifi_tested','Keys & access','Wi-Fi router on and internet tested'],
  ['smart_tv','Keys & access','Smart TV on, remote working, guest accounts signed out'], ['ac_remotes','Keys & access','AC remotes working (living room + bedrooms)'],
  ['solar_inverter','Keys & access','Solar inverter showing normal, no warning lights'], ['fire_extinguisher','Keys & access','Fire extinguisher in place, gauge in the green'],
  ['sofa_cushions','Living & dining','Sofa cushions in place'], ['throws','Living & dining','Throws: 7 throws'], ['dining_set','Living & dining','Dining chairs and table clean and set'],
  ['decor_intact','Living & dining','Decorative pieces in place, none broken'], ['welcome_cards','Living & dining','Welcome card and A6 stand card in place, Wi-Fi written in'],
  ['appliances','Kitchen','Kettle, microwave, blender, toaster'],
  ['pots_pans','Kitchen','Pots and pans'], ['plates_glasses','Kitchen','Plates, bowls, mugs and glasses'], ['cutlery_set','Kitchen','Cutlery set (9 counts)'],
  ['fridge_clean','Kitchen','Fridge and freezer clean and empty of guest food'], ['hob_gas_off','Kitchen','Hob clean, gas knobs fully off'], ['dish_supplies','Kitchen','Dish soap, sponge, kitchen towel'],
  ['fresh_linens','Bedrooms','Fresh white linens on each booked bed'], ['pillows_cushions','Bedrooms','Pillows and throw cushions'], ['hangers_wardrobe','Bedrooms','Hangers in wardrobe, nothing left behind'],
  ['bedside_lamps','Bedrooms','Bedside lamps working'], ['ac_cooling','Bedrooms','AC (1 split and 4 wall panels AC), cooling checked'], ['windows_locked','Bedrooms','Windows closed and locked'], ['unused_rooms_locked','Bedrooms','Bedrooms not booked: locked, keys kept back'],
  ['bath_towels','Bathrooms','Bath towel — 1 each in every room (total of 6 towels)'], ['hand_towels','Bathrooms','Hand towel — 1 each in the rooms & 1 in the kitchen (total of 5 towels)'], ['toilet_rolls','Bathrooms','Toilet rolls: 2 spare per bathroom'],
  ['soap_shower_gel','Bathrooms','Hand soap and shower gel topped up'], ['water_pressure_hot','Bathrooms','Water pressure and hot water working'], ['mirrors_drains','Bathrooms','Mirrors clean, drains running clear']
].map(([key, section, label]) => ({ key, section, label }));
const COUNTS = [
  { key:'keys_remotes', label:'Keys & remotes' }, { key:'plates_glasses', label:'Plates, bowls, mugs & glasses' },
  { key:'cutlery', label:'Cutlery set (9 counts)' }, { key:'bath_towels', label:'Bath towels (total of 6)' }, { key:'hand_towels', label:'Hand towels (total of 5)' }
];
const failed = new Map();
let attemptsTableMissing = false;
let loggedMissingAttemptsTable = false;
const resetRateLimit = () => { failed.clear(); attemptsTableMissing = false; loggedMissingAttemptsTable = false; };
function rateState(ip, now = Date.now()) { const s = failed.get(ip); if (!s || now - s.start >= 900000) return { start: now, n: 0 }; return s; }
function missingAttemptsTable(error) { return error?.code === '42P01' || /relation ["']?turnover_pin_attempts["']? does not exist/i.test(String(error?.message || '')); }
async function attemptState(q, ipHash) {
  const rows = await q('SELECT failures, window_start FROM turnover_pin_attempts WHERE ip_hash=$1', [ipHash]);
  return rows[0] || null;
}
async function recordFailure(q, ipHash) {
  const rows = await q(`INSERT INTO turnover_pin_attempts (ip_hash,failures,window_start) VALUES ($1,1,now())
    ON CONFLICT (ip_hash) DO UPDATE SET
      failures=CASE WHEN turnover_pin_attempts.window_start <= now()-interval '15 minutes' THEN 1 ELSE turnover_pin_attempts.failures+1 END,
      window_start=CASE WHEN turnover_pin_attempts.window_start <= now()-interval '15 minutes' THEN now() ELSE turnover_pin_attempts.window_start END
    RETURNING failures,window_start`, [ipHash]);
  return rows[0];
}
async function clearFailures(q, ipHash) { await q('DELETE FROM turnover_pin_attempts WHERE ip_hash=$1', [ipHash]); }
async function verifyPin(req, pinFromBody) {
  const want = process.env.TURNOVER_PIN || '';
  if (want.length < 4) return { status:503, error:'turnover_not_configured' };
  const ipHash = crypto.createHash('sha256').update(clientIp(req) || 'unknown').digest('hex');
  const q = db();
  if (!q) return { status:503, error:'turnover_rate_limit_unavailable' };
  let state;
  if (attemptsTableMissing) {
    try { await q('SELECT 1'); state = rateState(ipHash); }
    catch { return { status:503, error:'turnover_rate_limit_unavailable' }; }
  }
  else {
    try { state = await attemptState(q, ipHash); }
    catch (error) {
      if (!missingAttemptsTable(error)) return { status:503, error:'turnover_rate_limit_unavailable' };
      attemptsTableMissing = true;
      if (!loggedMissingAttemptsTable) { console.warn('turnover_pin_attempts table is missing; using in-memory PIN limiter until migration runs'); loggedMissingAttemptsTable = true; }
      state = rateState(ipHash);
    }
  }
  const now = Date.now(), start = state ? new Date(state.window_start || state.start).getTime() : now, failures = Number(state?.failures ?? state?.n ?? 0);
  if (failures >= 5 && now - start < 900000) return { status:429, error:'too_many_attempts', retryAfterSeconds:Math.max(1,Math.ceil((900000-(now-start))/1000)) };
  const got = typeof pinFromBody === 'string' ? pinFromBody : '';
  const ok = crypto.timingSafeEqual(crypto.createHash('sha256').update(got).digest(), crypto.createHash('sha256').update(want).digest());
  if (!ok) {
    if (attemptsTableMissing) { if (!failures) state = { start:now, n:0 }; state.n++; failed.set(ipHash,state); }
    else {
      try { await recordFailure(q, ipHash); }
      catch (error) {
        if (!missingAttemptsTable(error)) return { status:503, error:'turnover_rate_limit_unavailable' };
        attemptsTableMissing = true;
        if (!loggedMissingAttemptsTable) { console.warn('turnover_pin_attempts table is missing; using in-memory PIN limiter until migration runs'); loggedMissingAttemptsTable = true; }
        state = rateState(ipHash, now); if (!state.n) state.start = now; state.n++; failed.set(ipHash,state);
      }
    }
    await new Promise(r=>setTimeout(r,700)); return { status:401,error:'wrong_pin' };
  }
  if (attemptsTableMissing) failed.delete(ipHash);
  else { try { await clearFailures(q, ipHash); } catch (error) { if (missingAttemptsTable(error)) { attemptsTableMissing=true; failed.delete(ipHash); } else return { status:503,error:'turnover_rate_limit_unavailable' }; } }
  return { status:200, ok:true };
}
function stayKey(guestName, checkIn, checkOut, stayDates) {
  return [guestName, checkIn, checkOut, stayDates].map(x=>String(x||'').trim().toLocaleLowerCase('en-GB').replace(/\s+/g,' ')).join('|');
}
function validISODate(v) { if (!isDate(v)) return false; const d=new Date(v+'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===v; }
function formatStayDates(a,b) { const fmt=v=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z'));const x=fmt(a),y=fmt(b);return a.slice(0,4)===b.slice(0,4)?x.replace(/ \d{4}$/,'')+' – '+y:x+' – '+y; }
// Compatibility: pages opened before the 23 Dec 2026 inventory update may still send 'starter_pack'
// (accepted and stored, no longer shown) and may omit the new 'throws' item (stored as not ticked).
const LEGACY_CHECK_KEYS = ['starter_pack'];
const OPTIONAL_CHECK_KEYS = ['throws'];
function normalizeChecklist(list) { const out={...list}; for (const c of CHECKS) if (OPTIONAL_CHECK_KEYS.includes(c.key) && out[c.key]===undefined) out[c.key]=false; return out; }
function validateSubmission(body) {
  const errors=[]; const b=body||{};
  if (!['before_arrival','after_checkout'].includes(b.checkType)) errors.push('check_type');
  if (typeof b.guestName!=='string'||!b.guestName.trim()||b.guestName.length>120) errors.push('guest_name');
  if (!validISODate(b.checkIn)||!validISODate(b.checkOut)||b.checkOut<b.checkIn) errors.push('stay_dates');
  if (validISODate(b.checkIn)&&validISODate(b.checkOut)&&b.checkOut>=b.checkIn&&(typeof b.stayDates!=='string'||b.stayDates!==formatStayDates(b.checkIn,b.checkOut))) errors.push('stay_dates_display');
  if (!['1','2','3','Entire home'].includes(b.roomsBooked)) errors.push('rooms_booked');
  if (typeof b.checkedBy!=='string'||!b.checkedBy.trim()||b.checkedBy.length>120) errors.push('checked_by');
  if (!b.checklist||typeof b.checklist!=='object'||Array.isArray(b.checklist)) errors.push('checklist');
  else if (Object.keys(b.checklist).some(k=>!CHECKS.some(c=>c.key===k)&&!LEGACY_CHECK_KEYS.includes(k)) || CHECKS.some(c=>typeof b.checklist[c.key]!=='boolean'&&!(OPTIONAL_CHECK_KEYS.includes(c.key)&&b.checklist[c.key]===undefined)) || Object.keys(b.checklist).some(k=>LEGACY_CHECK_KEYS.includes(k)&&typeof b.checklist[k]!=='boolean')) errors.push('checklist');
  if (!b.counts||typeof b.counts!=='object'||Array.isArray(b.counts)) errors.push('counts');
  else if (Object.keys(b.counts).some(k=>!COUNTS.some(c=>c.key===k)) || COUNTS.some(c=>typeof b.counts[c.key]!=='number'||!Number.isInteger(b.counts[c.key])||b.counts[c.key]<0||b.counts[c.key]>99)) errors.push('counts');
  if (typeof b.notes!=='string'||b.notes.length>3000) errors.push('notes');
  if (typeof b.videoSent!=='boolean') errors.push('video_sent');
  let photo=null;
  if (b.photo) {
    const p=b.photo, allow=['image/jpeg','image/png','image/webp'];
    if (!allow.includes(p.mime)) errors.push('photo_mime');
    let buf; try { buf=Buffer.from(String(p.dataB64||''),'base64'); } catch { buf=Buffer.alloc(0); }
    if (!buf.length||buf.length>2*1024*1024) errors.push('photo_size');
    if (p.dataB64 && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(p.dataB64)) errors.push('photo_data');
    if (buf.length && ['image/jpeg','image/png','image/webp'].includes(p.mime)) {
      const validSignature = p.mime==='image/jpeg' ? buf.length>=3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff
        : p.mime==='image/png' ? buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))
        : buf.length>=12&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP';
      if (!validSignature) errors.push('photo_data');
    }
    if (!errors.some(e=>e.startsWith('photo'))) photo={mime:p.mime,name:String(p.name||'turnover-photo').slice(0,160),size:buf.length,dataB64:p.dataB64};
  }
  return errors.length?{ok:false,errors}:{ok:true,value:{guestName:b.guestName.trim(),checkIn:b.checkIn,checkOut:b.checkOut,stayDates:b.stayDates,roomsBooked:b.roomsBooked,checkType:b.checkType,checkedBy:b.checkedBy.trim(),checklist:normalizeChecklist(b.checklist),counts:Object.fromEntries(COUNTS.map(c=>[c.key,b.counts[c.key]])),notes:b.notes.trim(),videoSent:b.videoSent,photo}};
}
function groupAndDiffChecks(rows) {
  const groups=new Map();
  rows.forEach(r=>{const key=r.stay_key;if(!groups.has(key))groups.set(key,{stay_key:key,guest_name:r.guest_name,stay_dates:r.stay_dates,rooms_booked:r.rooms_booked,checks:[]});groups.get(key).checks.push(r);});
  return [...groups.values()].map(g=>{
    const before=g.checks.filter(x=>x.check_type==='before_arrival').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0]||null;
    const after=g.checks.filter(x=>x.check_type==='after_checkout').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0]||null;
    const count_diffs=[],regressed_items=[];
    if(before&&after){ for(const c of COUNTS){const a=Number(before.counts?.[c.key]||0),b=Number(after.counts?.[c.key]||0);if(a!==b)count_diffs.push({key:c.key,label:c.label,before:a,after:b,diff:b-a});}
      for(const c of CHECKS)if(before.checklist?.[c.key]===true&&after.checklist?.[c.key]===false)regressed_items.push({key:c.key,label:c.label}); }
    return {...g,before,after,count_diffs,regressed_items};
  }).sort((a,b)=>new Date(b.after?.created_at||b.before?.created_at||0)-new Date(a.after?.created_at||a.before?.created_at||0));
}
module.exports={CHECKS,COUNTS,LEGACY_CHECK_KEYS,stayKey,verifyPin,validateSubmission,groupAndDiffChecks,resetRateLimit};
