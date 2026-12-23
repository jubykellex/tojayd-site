'use strict';
const S=require('./_lib/server'),T=require('./_lib/turnover');
module.exports=async(req,res)=>{
 try {
  if(req.method!=='POST')return S.fail(res,405,'method');
  const b=S.body(req);
  if(b.action==='verify_pin'){const r=await T.verifyPin(req,b.pin);return r.ok?S.send(res,200,{ok:true}):S.send(res,r.status,{error:r.error,...(r.retryAfterSeconds?{retryAfterSeconds:r.retryAfterSeconds}:{})});}
  if(b.action!=='submit')return S.fail(res,400,'bad_action');
  const auth=await T.verifyPin(req,b.pin);if(!auth.ok)return S.send(res,auth.status,{error:auth.error,...(auth.retryAfterSeconds?{retryAfterSeconds:auth.retryAfterSeconds}:{})});
  const v=T.validateSubmission(b);if(!v.ok)return S.send(res,400,{error:'invalid_submission',fields:v.errors});
  const q=S.db();if(!q)return S.fail(res,503,'not_configured');
  const x=v.value,key=T.stayKey(x.guestName,x.checkIn,x.checkOut,x.stayDates);
  const photo=x.photo;
  const rows=await q(`INSERT INTO turnover_checks (stay_key,guest_name,stay_dates,check_in_date,check_out_date,rooms_booked,check_type,checked_by,checklist,counts,notes,video_sent,photo_data_b64,photo_mime,photo_name,photo_size,submitted_ip)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16,$17) RETURNING id,created_at,stay_key`,
    [key,x.guestName,x.stayDates,x.checkIn,x.checkOut,x.roomsBooked,x.checkType,x.checkedBy,JSON.stringify(x.checklist),JSON.stringify(x.counts),x.notes||null,x.videoSent,photo?.dataB64||null,photo?.mime||null,photo?.name||null,photo?.size||null,S.clientIp(req)]);
  return S.send(res,201,rows[0]);
 } catch(e) { console.error(e); if(!res.headersSent)S.fail(res,500,'server_error'); }
};
