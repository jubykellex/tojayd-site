/* Tojayd guest registration (Dec 2026).
   Online mode (normal): answers, ID uploads and a drawn signature are saved through /api/guest/, the guest gets a signed PDF,
   and a copy goes to us on WhatsApp. Offline mode (if the service is unreachable): builds a WhatsApp message, as before. */
(function(){
'use strict';
var C=window.TOJAYD_CONFIG||{}, WA=String(C.WHATSAPP||'2347070069822').replace(/\D/g,'');
var f=document.getElementById('gd'); if(!f) return;
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var val=function(n){var el=f.elements[n]; if(!el) return ''; if(el instanceof RadioNodeList||el.length&&el[0]&&el[0].type==='radio'){var c=$('input[name="'+n+'"]:checked',f);return c?c.value:'';} if(el.type==='checkbox') return el.checked?'yes':''; return String(el.value||'').trim();};

var API='/api/guest/', qs=new URLSearchParams(location.search), prefill=window.TOJAYDGuestPrefill?window.TOJAYDGuestPrefill.parsePrefill(qs):{};
var token=prefill.token||null;
var online=false, terms=null, invite=null, files=[], busy=0, wizardIndex=0;

/* Stay keys used in links and by the server, and the labels in the form. */
var STAY={entire:'Entire home',three:'3 bedrooms',two:'2 bedrooms',master:'Master suite'};
var STAY_KEY={}; Object.keys(STAY).forEach(function(k){STAY_KEY[STAY[k]]=k;});
var VIA=['direct','airbnb','booking','agent'];
function viaKey(){var i=f.elements.via.selectedIndex; return VIA[i-1]||'direct';}

/* Prefill from the link we send, e.g. /guest-details/?stay=entire&in=2026-12-19&out=2027-01-05&via=airbnb
   Only stay facts go in links, never personal details. */
if(window.TOJAYDGuestPrefill) window.TOJAYDGuestPrefill.applyPrefill(f,prefill);
if(VIA.indexOf(qs.get('via'))>=0) f.elements.via.selectedIndex=VIA.indexOf(qs.get('via'))+1;
if(qs.get('agent')) f.elements.agent.value=qs.get('agent').replace(/[^\w -]/g,'').slice(0,30);

function nights(){var a=val('arrive'), d=val('depart'); if(!a||!d) return 0; return Math.round((Date.parse(d)-Date.parse(a))/864e5);}
function isAgent(){return /agent/i.test(val('via'));}

/* Which stays get the extra landlord-style questions and the long-stay agreement? */
function needsExtendedChecks(n, via){
  // Set 10 Dec 2026: 28 nights or more, matching the monthly rate. Keep /policies/#id and api/_lib/agreement.js in step.
  return n >= 28;
}

/* What ID each guest needs. kind = the upload slot on the server. */
function idItems(ng, extended){
  var items;
  if(ng==='yes') items=[{kind:'photo_id',text:'One photo ID: NIN slip or card, driver\'s licence, international passport, or voter\'s card. Front, clear and not cut off.'}];
  else if(ng==='no') items=[{kind:'passport',text:'Your passport photo page.'},{kind:'visa',text:'Your Nigerian visa, entry stamp or residence permit.'}];
  else return null;
  items.push({kind:'selfie',text:'A selfie, so we can match you to your ID.'});
  if(extended && /employer|company/i.test(val('payer'))) items.push({kind:'employment',text:'A letter or email from the company confirming it is paying.',optional:true});
  return items;
}
function idHtml(items){ if(!items) return '<p class="small" style="margin:0">Answer "Are you a Nigerian citizen?" above to see what to send.</p>';
  return '<ul>'+items.map(function(t){return '<li>'+esc(t.text)+'</li>';}).join('')+'</ul>'; }

function show(key,on){ $$('[data-show="'+key+'"]',f).forEach(function(el){ el.hidden=!on;
  /* hidden fields are disabled so the browser does not try to validate them */
  $$('input,select,textarea',el).concat(el.matches('input,select,textarea')?[el]:[]).forEach(function(c){c.disabled=!on;}); }); }
function req(name,on){ $$('[name="'+name+'"]',f).forEach(function(c){c.required=on;}); }

function update(){
  var ng=val('ng'), guests=(+val('adults')||1)+(+val('children')||0), ext=needsExtendedChecks(nights(), val('via'));
  show('agent',isAgent());
  show('foreign',ng==='no'); req('nationality',ng==='no'); req('been',ng==='no');
  show('others',guests>1); req('others',guests>1);
  show('visitors',val('visitors')==='yes'); req('visitorsWho',val('visitors')==='yes');
  show('purposeOther',val('purpose')==='Other'); req('purposeOther',val('purpose')==='Other');
  show('extended',ext); req('payer',ext); req('job',ext);
  show('extended-offline',ext&&!online); req('a6',ext&&!online);
  show('extended-online',ext&&online); req('along',ext&&online);
  show('payerName',ext && val('payer') && !/myself/i.test(val('payer'))); req('payerName',ext && val('payer') && !/myself/i.test(val('payer')));
  show('work',/work/i.test(val('purpose')) || (ext && /employer/i.test(val('payer'))));
  var n=5; $$('fieldset',f).forEach(function(fs){ var num=$('[data-num]',fs); if(!num||fs.hidden) return; num.textContent=String(n++); });
  var items=idItems(ng,ext);
  $('[data-idlist]').innerHTML=idHtml(items);
  if(online){ renderUploads(items); if(ext) renderDoc(); }
  f.elements.depart.min=val('arrive')||'';
  if(f.elements.dob){
    var adult=new Date(); adult.setUTCFullYear(adult.getUTCFullYear()-18);
    f.elements.dob.max=adult.toISOString().slice(0,10);
  }
  if(val('phone')&&phoneOk(val('phone'))&&f.elements.phone.value!==normPhone(val('phone'))) f.elements.phone.value=normPhone(val('phone'));
  if(val('ecPhone')&&phoneOk(val('ecPhone'))&&f.elements.ecPhone.value!==normPhone(val('ecPhone'))) f.elements.ecPhone.value=normPhone(val('ecPhone'));
  if(val('sign')) setInline('sign', norm(val('sign'))===norm(val('name'))?'':'Please type your full name to sign, the same as in "About you".');
  updateWizard();
  saveDraft();
}

/* ---------- Online mode: uploads ---------- */
var LABEL={photo_id:'Photo ID',passport:'Passport photo page',visa:'Visa, entry stamp or permit',selfie:'Selfie',employment:'Company letter',other:'Other document'};
function renderUploads(items){
  var box=$('[data-uploads]');
  if(!items){ box.innerHTML='<p class="small">Answer "Are you a Nigerian citizen?" above to see what to upload.</p>'; return; }
  var sig=items.map(function(i){return i.kind;}).join()+'|'+files.map(function(x){return x.id;}).join()+'|'+busy;
  if(box.getAttribute('data-rendered')===sig) return; box.setAttribute('data-rendered',sig);
  box.innerHTML=items.map(function(it){
    var mine=files.filter(function(x){return x.kind===it.kind;});
    var preview=mine.length&&mine[0].preview?'<div class="up-preview"><img src="'+esc(mine[0].preview)+'" alt="" width="72" height="72"><span>'+esc(mine[0].filename||LABEL[it.kind])+'</span></div>':'';
    return '<div class="up'+(mine.length?' ok':'')+'" data-drop="'+it.kind+'"><div class="up-h"><p><strong>'+esc(LABEL[it.kind])+(it.optional?' <span class="opt">(if we ask)</span>':'')+'</strong><br><span class="small">'+esc(it.text)+'</span></p></div>'+
      '<label class="up-drop"><strong>'+(mine.length?'Add another photo or PDF':'Tap to photograph or drop a file')+'</strong><span class="small">JPEG, PNG or PDF, up to 2.5 MB</span>'+
      '<input type="file" data-kind="'+it.kind+'" accept="'+(it.kind==='selfie'?'image/*':'image/*,.pdf')+'" aria-label="Upload '+esc(LABEL[it.kind])+'"></label>'+
      preview+
      '<p class="st" aria-live="polite">'+(mine.length?'Uploaded':'Not uploaded yet')+'</p>'+
      '<p class="up-size" data-size hidden></p>'+
      (mine.length?'<ul class="files">'+mine.map(function(x){return '<li><span>'+esc(x.filename||LABEL[x.kind])+' · '+Math.max(1,Math.round(x.size/1024))+' KB</span><button type="button" data-remove="'+x.id+'">Remove</button></li>';}).join('')+'</ul>':'')+'</div>';
  }).join('');
}

/* Photos are shrunk on the phone (longest side 1800px, JPEG) so uploads are quick on mobile data. PDFs go as they are. */
function prepare(file){
  return new Promise(function(resolve,reject){
    if(file.size>8*1024*1024) return reject('That file is over 8 MB. Please send a smaller photo or PDF.');
    if(file.type==='application/pdf'||/\.pdf$/i.test(file.name||'')){ if(file.size>2.5*1024*1024) return reject('That PDF is over 2.5 MB. Please send a photo of it instead.');
      var r=new FileReader(); r.onload=function(){resolve({mime:'application/pdf',name:file.name,data:String(r.result).split(',')[1]});}; r.onerror=function(){reject('We could not read that file.');}; return r.readAsDataURL(file); }
    var url=URL.createObjectURL(file), img=new Image();
    img.onload=function(){
      var s=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight)), c=document.createElement('canvas');
      c.width=Math.round(img.naturalWidth*s); c.height=Math.round(img.naturalHeight*s);
      var g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(url);
      var data=c.toDataURL('image/jpeg',0.85).split(',')[1];
      if(data.length*0.75>2.5*1024*1024) data=c.toDataURL('image/jpeg',0.6).split(',')[1];
      resolve({mime:'image/jpeg',name:(file.name||'photo').replace(/\.\w+$/,'')+'.jpg',data:data});
    };
    img.onerror=function(){URL.revokeObjectURL(url); reject('We could not open that photo. Please try a JPEG or PNG, or a screenshot of it.');};
    img.src=url;
  });
}

var API_MS=20000;
function api(method,body){
  var ctrl=typeof AbortController==='function'?new AbortController():null;
  var timer=setTimeout(function(){ if(ctrl) ctrl.abort(); }, API_MS);
  return fetch(API+(token?'?b='+encodeURIComponent(token):''),{method:method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',signal:ctrl?ctrl.signal:undefined})
    .then(function(r){return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||('http_'+r.status)); return j; });})
    .catch(function(err){
      if(err&&(err.name==='AbortError'||err.name==='TimeoutError')) throw 'timeout';
      if(typeof err==='string') throw err;
      throw 'network';
    })
    .then(function(j){ clearTimeout(timer); return j; }, function(err){ clearTimeout(timer); throw err; });
}

/* A link opened without a token gets one the first time something is saved, so a refresh keeps the uploads. */
function ensureToken(){
  if(token) return Promise.resolve(token);
  var stay=STAY_KEY[val('stay')];
  if(!stay||!val('arrive')||!val('depart')) return Promise.reject('stay_first');
  return api('POST',{action:'start',stay:stay,checkIn:val('arrive'),checkOut:val('depart'),channel:viaKey(),agent:val('agent')}).then(function(j){
    token=j.token; var u=new URL(location.href); ['stay','in','out','via','agent'].forEach(function(k){u.searchParams.delete(k);}); u.searchParams.set('b',token);
    history.replaceState(null,'',u.pathname+u.search); lockStay(); return token; });
}
function lockStay(){ ['stay','via'].forEach(function(n){f.elements[n].disabled=true;}); ['arrive','depart'].forEach(function(n){f.elements[n].readOnly=true;}); }

function takeFile(file, kind, card, input){
  var st=$('.st',card), sizeEl=$('[data-size]',card);
  if(sizeEl){
    sizeEl.hidden=false;
    sizeEl.classList.toggle('is-err', file.size>2.5*1024*1024 && (file.type==='application/pdf'||/\.pdf$/i.test(file.name||'')));
    sizeEl.textContent=(file.name||'File')+' · '+Math.max(1,Math.round(file.size/1024))+' KB';
  }
  if(file.size>8*1024*1024){ st.textContent='That file is over 8 MB. Please send a smaller photo or PDF.'; if(input) input.value=''; return; }
  st.textContent='Uploading…'; busy++; errEl.hidden=true;
  var localPreview=null;
  if(file.type&&file.type.indexOf('image/')===0) localPreview=URL.createObjectURL(file);
  ensureToken().then(function(){return prepare(file);}).then(function(p){return api('POST',{action:'upload',kind:kind,mime:p.mime,name:p.name,data:p.data});})
    .then(function(j){ if(localPreview) j.file.preview=localPreview; files.push(j.file); busy--; update(); },
      function(err){ busy--; if(localPreview) URL.revokeObjectURL(localPreview); st.textContent=uploadError(err); if(input) input.value=''; });
}
f.addEventListener('change',function(e){
  var t=e.target; if(!t.matches('input[type=file][data-kind]')||!t.files[0]) return;
  takeFile(t.files[0], t.getAttribute('data-kind'), t.closest('.up'), t);
});
f.addEventListener('dragover',function(e){
  var card=e.target.closest('[data-drop]'); if(!card) return;
  e.preventDefault(); card.classList.add('is-over'); var drop=$('.up-drop',card); if(drop) drop.classList.add('is-over');
});
f.addEventListener('dragleave',function(e){
  var card=e.target.closest('[data-drop]'); if(!card) return;
  card.classList.remove('is-over'); var drop=$('.up-drop',card); if(drop) drop.classList.remove('is-over');
});
f.addEventListener('drop',function(e){
  var card=e.target.closest('[data-drop]'); if(!card) return;
  e.preventDefault(); card.classList.remove('is-over');
  var file=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0]; if(!file) return;
  takeFile(file, card.getAttribute('data-drop'), card, $('input[type=file]',card));
});
f.addEventListener('click',function(e){
  var b=e.target.closest('[data-remove]'); if(!b) return;
  var id=+b.getAttribute('data-remove'); b.disabled=true;
  api('POST',{action:'remove',id:id}).then(function(){ files=files.filter(function(x){return x.id!==id;}); update(); },function(){b.disabled=false;});
});
function uploadError(err){
  if(err==='stay_first') return 'Please fill in "Your stay" at the top first, then upload.';
  if(err==='too_big') return 'That file is too large. Please try a photo instead.';
  if(err==='bad_type') return 'Please upload a photo (JPEG or PNG) or a PDF.';
  if(err==='too_many_files') return 'That is the most files we can take. Remove one first.';
  if(typeof err==='string'&&err.indexOf(' ')>0) return err;
  return 'That did not upload. Please check your connection and try again.';
}

/* ---------- Online mode: the long-stay agreement ---------- */
function d(iso){ if(!iso) return ''; var p=iso.split('-'); return new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function md(t){ return esc(t).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>'); }
function scheduleOne(){
  var g=(+val('adults')||1)+(+val('children')||0), rows=[
    ['Lead guest',val('name')||'(your name)'],['Accommodation',val('stay')],['Arrival, from 2pm',d(val('arrive'))],['Departure, by 11am',d(val('depart'))],
    ['Nights',String(nights())],['Guests staying',g+(val('others')?': you, '+val('others').split(/\n+/).map(function(s){return s.trim();}).filter(Boolean).join(', '):'')],
    ['Total fee',invite&&invite.fee||'See your booking confirmation'],['Caution deposit',invite&&invite.deposit||'See your booking confirmation'],['Payment',invite&&invite.payment||'As clause 5']];
  return '<h3>Schedule 1: Stay details</h3><table>'+rows.map(function(r){return '<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td></tr>';}).join('')+'</table>';
}
function docHtml(){
  if(!terms) return '<p>Loading the agreement…</p>';
  var h='', list=false;
  terms.agreement.forEach(function(b){
    if(b.t!=='li'&&list){h+='</ul>';list=false;}
    if(b.t==='h'){ if(/^Schedule 2/.test(b.text)) h+=scheduleOne(); h+='<h3>'+esc(b.text)+'</h3>'; }
    else if(b.t==='clause') h+='<p class="cl"><span>'+b.n+'</span><span>'+md(b.text)+'</span></p>';
    else if(b.t==='li'){ if(!list){h+='<ul>';list=true;} h+='<li>'+md(b.text)+'</li>'; }
    else h+='<p>'+md(b.text)+'</p>';
  });
  return (list?h+'</ul>':h);
}
var docTimer;
function renderDoc(){ clearTimeout(docTimer); docTimer=setTimeout(function(){ var el=$('[data-doc]'), top=el.scrollTop; el.innerHTML=docHtml(); el.scrollTop=top; },150); }
$('[data-doc-print]').addEventListener('click',function(e){ e.preventDefault();
  var w=window.open('','_blank'); if(!w) return;
  w.document.write('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tojayd long-stay agreement</title><style>body{font:16px/1.6 Montserrat,Arial,sans-serif;color:#1C1A22;max-width:46rem;margin:2rem auto;padding:0 1rem}h1,h3{color:#3A2148}.cl{display:grid;grid-template-columns:2.6em 1fr}td{border-bottom:1px solid #ddd;padding:.4rem .8rem .4rem 0;vertical-align:top}</style><h1>Long-stay agreement</h1>'+docHtml());
  w.document.close(); });

/* ---------- Online mode: signature pad ---------- */
var pad=$('[data-sig]'), pctx, drawn=false, padInk=null;
function sizePad(){ var r=pad.getBoundingClientRect(), k=Math.min(2,window.devicePixelRatio||1); if(!r.width) return;
  pad.width=Math.round(r.width*k); pad.height=Math.round(r.height*k); pctx=pad.getContext('2d'); pctx.setTransform(k,0,0,k,0,0);
  pctx.lineWidth=2.2; pctx.lineCap='round'; pctx.lineJoin='round'; pctx.strokeStyle='#1C1A22'; }
function paintPad(){
  sizePad();
  if(!padInk||!pctx) return;
  var img=new Image(); img.onload=function(){ if(!pctx) return; pctx.drawImage(img,0,0,pad.clientWidth,pad.clientHeight); drawn=true; }; img.src=padInk;
}
(function(){
  var last=null;
  function pt(e){var r=pad.getBoundingClientRect(); return {x:e.clientX-r.left,y:e.clientY-r.top};}
  pad.addEventListener('pointerdown',function(e){ if(!pctx) sizePad(); last=pt(e); e.preventDefault(); try{pad.setPointerCapture(e.pointerId);}catch(x){} });
  pad.addEventListener('pointermove',function(e){ if(!last) return; var p=pt(e); pctx.beginPath(); pctx.moveTo(last.x,last.y); pctx.lineTo(p.x,p.y); pctx.stroke(); last=p; drawn=true; });
  function endStroke(){ if(drawn) padInk=pad.toDataURL('image/png'); last=null; }
  ['pointerup','pointercancel'].forEach(function(ev){pad.addEventListener(ev,endStroke);});
  $('[data-sig-clear]').addEventListener('click',function(){ drawn=false; padInk=null; sizePad(); });
  window.addEventListener('resize',paintPad);
  window.addEventListener('orientationchange',paintPad);
})();

/* ---------- Shared ---------- */
var now=new Date(), todayStr=now.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
$$('[data-today]').forEach(function(el){el.textContent=todayStr;});

function message(ref,pdfUrl){
  var ext=needsExtendedChecks(nights(), val('via')), L=[];
  var add=function(label,v){ if(v) L.push(label+': '+v); };
  L.push('TOJAYD GUEST DETAILS'+(ref?' ('+ref+')':''),'');
  L.push('*Stay*'); add('Stay',val('stay')); add('Booked via',val('via')+(isAgent()&&val('agent')?' ('+val('agent')+')':''));
  add('Arrival',d(val('arrive'))+(val('time')?', around '+val('time'):'')); add('Departure',d(val('depart'))); add('Nights',String(nights()));
  L.push('','*Lead guest*'); add('Full name',val('name')); add('Nigerian citizen',val('ng')==='yes'?'Yes':'No');
  add('Nationality',val('ng')==='no'?val('nationality'):''); add('Date of birth',d(val('dob'))); add('WhatsApp',val('phone')); add('Email',val('email')); add('Home address',val('address').replace(/\s*\n\s*/g,', '));
  L.push('','*Who is staying*'); add('Adults',val('adults')); add('Children',val('children')||'0');
  if(val('others')) L.push('Other guests:\n'+val('others').split(/\n+/).map(function(s){return '- '+s.trim();}).filter(function(s){return s.length>2;}).join('\n'));
  add('Day visitors',val('visitors')==='yes'?'Yes: '+val('visitorsWho'):'No'); add('Car registration',val('car'));
  L.push('','*Purpose*'); add('Purpose',val('purpose')==='Other'?'Other: '+val('purposeOther'):val('purpose')); add('Company',val('company'));
  if(val('ng')==='no') add('Visited Nigeria before',val('been')==='yes'?'Yes':'No');
  if(ext){ L.push('','*Longer stay*'); add('Paying',val('payer')); add('Payer name',val('payerName')); add('Job or business',val('job')); add('Can provide proof of employment',val('proof')?'Yes':'Not confirmed'); }
  L.push('','*Emergency contact*'); add('Name',val('ecName')); add('Phone',val('ecPhone'));
  if(ref){
    L.push('','*Signed online*','Signed: '+val('sign'),'Date: '+todayStr);
    if(ext) L.push('Signed the long-stay agreement.');
    L.push('Signed copy: '+pdfUrl,'',val('idOnWhatsApp')?'ID photos follow in this chat.':'ID uploaded on the website.');
  } else {
    L.push('','*Agreement*','Ticked all house agreement points.'+(ext?' Will sign the rental agreement before receiving keys.':''));
    L.push('','*Declaration*','Signed: '+val('sign'),'Date: '+todayStr,'','ID photos follow in this chat.');
  }
  return L.join('\n');
}

var errEl=$('[data-err]'), lastText='', submitBtn=$('[data-submit]'), stepBack=$('[data-step-back]'), stepNext=$('[data-step-next]');
var stepper=$('[data-stepper]'), stepperToggle=$('[data-stepper-toggle]'), stepperList=$('[data-stepper-list]'), stepLive=$('[data-step-live]');
var errorStep=-1, draftReady=false;
function activeSteps(){return $$('fieldset',f).filter(function(el){return !el.hidden;});}
function stepName(fs){ var legend=$('legend',fs); return legend?legend.textContent.replace(/^\s*\d+\.\s*/,'').trim():'Your details'; }
function draftKey(){ return 'tojayd_gd_'+(token||'new'); }
function saveDraft(){
  if(!draftReady||f.hidden) return;
  try{
    var data={step:wizardIndex,values:{}};
    $$('input,select,textarea',f).forEach(function(el){
      if(!el.name||el.type==='file'||el.name==='dob'||el.name==='sign') return;
      if(el.type==='radio'){ if(el.checked) data.values[el.name]=el.value; }
      else if(el.type==='checkbox') data.values[el.name]=!!el.checked;
      else data.values[el.name]=el.value;
    });
    sessionStorage.setItem(draftKey(), JSON.stringify(data));
  }catch(e){}
}
function restoreDraft(){
  try{
    var raw=sessionStorage.getItem(draftKey()) || sessionStorage.getItem('tojayd_gd_new');
    if(!raw) return;
    var data=JSON.parse(raw), values=data.values||{};
    Object.keys(values).forEach(function(name){
      var el=f.elements[name]; if(!el) return;
      var v=values[name];
      if(el instanceof RadioNodeList || (el.length&&el[0]&&el[0].type==='radio')){
        $$('input[name="'+name+'"]',f).forEach(function(r){ r.checked=r.value===v; });
      } else if(el.type==='checkbox') el.checked=!!v;
      else if(!el.disabled && !el.readOnly && name!=='dob' && name!=='sign') el.value=v;
    });
    if(typeof data.step==='number') wizardIndex=data.step;
    if(window.TOJAYDGuestPrefill) window.TOJAYDGuestPrefill.applyPrefill(f, prefill);
    if(VIA.indexOf(qs.get('via'))>=0) f.elements.via.selectedIndex=VIA.indexOf(qs.get('via'))+1;
  }catch(e){}
}
function clearDraft(){
  try{ sessionStorage.removeItem(draftKey()); sessionStorage.removeItem('tojayd_gd_new'); }catch(e){}
}
function idReady(){
  if(val('idOnWhatsApp')) return true;
  if(!online) return !!val('ng');
  var items=idItems(val('ng'),needsExtendedChecks(nights(),val('via')))||[];
  if(!items.length) return false;
  return items.every(function(it){ return it.optional || files.some(function(x){ return x.kind===it.kind; }); });
}
function stepProblem(fs){
  if(!fs) return {msg:'Something went wrong with this form. Please reload the page, or message us on WhatsApp.'};
  var bad=firstInvalid(fs);
  if(bad) return {msg:problemText(bad), el:bad};
  if(fs.querySelector('[name="adults"]')&&(guestCount()<1||guestCount()>10)) return {msg:'Please check the number of guests: adults and children together can be up to 10.', el:f.elements.adults};
  if(fs.querySelector('[name="others"]')&&guestCount()>1&&otherNameList().length<guestCount()-1) return {msg:'Please write the full name of every other guest, one name per line.', el:f.elements.others};
  if(fs.querySelector('[name="arrive"]')&&nights()>0&&nights()<2) return {msg:'Please check your dates: the departure date must be at least 2 nights after arrival.', el:f.elements.depart};
  if(fs.querySelector('[name="phone"]')&&!phoneOk(val('phone'))) return {msg:'Please enter a WhatsApp number with country code, for example +234 800 000 0000.', el:f.elements.phone};
  if(fs.querySelector('[name="ecPhone"]')&&!phoneOk(val('ecPhone'))) return {msg:'Please enter the emergency phone number with country code, for example +234 800 000 0000.', el:f.elements.ecPhone};
  if(fs.querySelector('[name="dob"]')&&!adultDob(val('dob'))) return {msg:'Please enter a date of birth for an adult lead guest. The date cannot be in the future.', el:f.elements.dob};
  if(fs.querySelector('[name="sign"]')&&val('sign')&&norm(val('sign'))!==norm(val('name'))) return {msg:'Please type your full name to sign, the same as in "About you".', el:f.elements.sign};
  if(online&&fs.querySelector('[data-uploads]')&&!idReady()) return {msg:val('ng')?'Please upload your ID, or tick "I would rather send my ID as photos on WhatsApp after I sign."':'Please go back and answer "Are you a Nigerian citizen?" first.', el:$('input[data-kind]',fs)||fs};
  return null;
}
function announceStep(){
  var list=activeSteps(), label=stepName(list[wizardIndex]||{});
  var text='Step '+(wizardIndex+1)+' of '+list.length+': '+label;
  if($('[data-step-label]')) $('[data-step-label]').textContent=text;
  if(stepLive) stepLive.textContent=text;
}
function renderStepper(){
  if(!stepperList) return;
  var list=activeSteps();
  stepperList.innerHTML=list.map(function(fs,i){
    var done=i<wizardIndex && !stepProblem(fs);
    var err=i===errorStep;
    return '<li><button type="button" data-jump="'+i+'"'+(i===wizardIndex?' aria-current="step"':'')+' class="'+(done?'is-done ':'')+(err?'is-error':'')+'"><span class="n">'+(done&&!err?'✓':String(i+1))+'</span><span>'+esc(stepName(fs))+(err?' (needs a fix)':'')+'</span></button></li>';
  }).join('');
}
function afterStepChange(){
  updateWizard();
  var now=activeSteps()[wizardIndex];
  if(now){ now.setAttribute('tabindex','-1'); try{ now.focus({preventScroll:true}); }catch(x){ now.focus(); } }
  var top=stepper||now; if(top&&top.scrollIntoView) top.scrollIntoView({block:'start'});
  if(online&&pad&&pad.offsetWidth) paintPad();
  if(stepper&&window.matchMedia('(max-width:719px)').matches){ stepper.classList.remove('is-open'); if(stepperToggle) stepperToggle.setAttribute('aria-expanded','false'); var hint=$('.stepper-hint'); if(hint) hint.textContent='See all steps'; }
  saveDraft();
}
function updateWizard(){
  var list=activeSteps(); if(!list.length) return;
  wizardIndex=Math.max(0,Math.min(wizardIndex,list.length-1));
  list.forEach(function(el,i){el.classList.toggle('wizard-hidden',i!==wizardIndex);});
  announceStep();
  $('[data-step-track]').style.width=((wizardIndex+1)/list.length*100)+'%';
  stepBack.hidden=wizardIndex===0; stepNext.hidden=wizardIndex===list.length-1; submitBtn.hidden=wizardIndex!==list.length-1;
  renderStepper();
}
function jumpToStep(i){
  var list=activeSteps(); if(i<0||i>=list.length) return;
  if(i===wizardIndex){ afterStepChange(); return; }
  if(i<wizardIndex){ errorStep=-1; wizardIndex=i; errEl.hidden=true; afterStepChange(); return; }
  for(var s=wizardIndex;s<i;s++){
    var problem=stepProblem(list[s]);
    if(problem){ errorStep=s; wizardIndex=s; afterStepChange(); fail(problem.msg, problem.el); return; }
  }
  errorStep=-1; wizardIndex=i; errEl.hidden=true; afterStepChange();
}
function fieldLabel(el){
  if(!el) return 'this answer';
  var group=el.closest('[role="radiogroup"]'), q=group&&group.getAttribute('aria-labelledby')&&document.getElementById(group.getAttribute('aria-labelledby'));
  if(q&&q.textContent) return q.textContent.replace(/\s+/g,' ').trim();
  var lab=el.closest('label'), span=lab&&$('span',lab);
  var text=span?span.textContent: (lab?lab.textContent: (el.getAttribute('aria-label')||el.name||'this answer'));
  return String(text).replace(/\s+/g,' ').replace(/\s*\(optional[^)]*\)\s*/ig,'').trim() || 'this answer';
}
function ukDate(iso){
  if(!iso) return '';
  var p=String(iso).split('-'), months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  if(p.length!==3||!months[+p[1]-1]) return d(iso);
  return (+p[2])+' '+months[+p[1]-1]+' '+p[0];
}
function normPhone(raw){
  var s=String(raw||'').trim(), digits=s.replace(/\D/g,'');
  if(/^0\d{10}$/.test(digits)) return '+234'+digits.slice(1);
  if(/^234\d{10}$/.test(digits)) return '+'+digits;
  if(s.charAt(0)==='+' && digits.length>=10 && digits.length<=15) return '+'+digits;
  if(digits.length>=10 && digits.length<=15) return '+'+digits;
  return '';
}
function phoneOk(raw){ return !!normPhone(raw); }
function adultDob(iso){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||'')) return false;
  var born=new Date(iso+'T00:00:00Z'), now=new Date();
  if(born>now) return false;
  var age=now.getUTCFullYear()-born.getUTCFullYear();
  var m=now.getUTCMonth()-born.getUTCMonth();
  if(m<0||(m===0&&now.getUTCDate()<born.getUTCDate())) age--;
  return age>=18;
}
function otherNameList(){ return val('others').split(/\n+/).map(function(s){return s.trim();}).filter(Boolean); }
function inlineBox(name){
  var box=$('[data-err-for="'+name+'"]'); if(box) return box;
  var el=f.elements[name]; if(!el) return null;
  if(el.length&&!el.tagName) el=el[0];
  box=document.createElement('p');
  box.className='fld-err'; box.setAttribute('data-err-for', name); box.hidden=true;
  var host=(el.closest&& (el.closest('label')||el.closest('.radios')||el.closest('.chk')))||el;
  if(host&&host.parentNode) host.parentNode.insertBefore(box, host.nextSibling);
  return box;
}
function setInline(name, msg){
  var box=inlineBox(name); if(!box) return;
  box.textContent=msg||''; box.hidden=!msg;
  var el=f.elements[name]; if(el&&el.length&&!el.tagName) el=el[0];
  if(el&&el.setAttribute){ if(msg) el.setAttribute('aria-invalid','true'); else el.removeAttribute('aria-invalid'); }
}
function clearInline(name){ setInline(name,''); }
function problemText(el){
  var v=el.validity||{}, name=fieldLabel(el).replace(/[?.]+$/,'').trim();
  if(el.name==='stay') return 'Please choose which stay you booked.';
  if(el.name==='via') return 'Please choose how you booked.';
  if(el.name==='purposeOther') return 'Please tell us a little more about the purpose of your stay.';
  if(v.valueMissing){
    if(el.type==='checkbox') return 'Please tick this point in the house agreement.';
    if(el.type==='radio') return 'Please choose an answer for '+name+'.';
    return 'Please fill in '+name+'.';
  }
  if(v.typeMismatch) return el.type==='email'?'Please enter a valid email address.':'Please check '+name+'.';
  if(el.name==='dob'&&(v.rangeOverflow||v.rangeUnderflow||v.badInput)) return 'Please enter a date of birth for an adult lead guest. The date cannot be in the future.';
  if(el.type==='date'&&(v.rangeOverflow||v.rangeUnderflow||v.badInput)) return 'Please enter '+name+' as a date, for example '+ukDate(el.max||el.min||'')+'.';
  if(v.rangeOverflow||v.rangeUnderflow||v.stepMismatch||v.badInput) return 'Please check '+name+'.';
  if(v.tooShort||v.tooLong||v.patternMismatch) return 'Please check '+name+'.';
  return 'Please check '+name+'.';
}
function controlsIn(root){
  return $$('input,select,textarea',root||f).filter(function(c){
    if(c.disabled||c.type==='hidden'||c.type==='file'||c.type==='button'||c.type==='submit') return false;
    if(c.closest('[hidden]')) return false;
    return true;
  });
}
function firstInvalid(root){
  var list=controlsIn(root), i, c;
  for(i=0;i<list.length;i++){ c=list[i]; if(typeof c.checkValidity==='function'&&!c.checkValidity()) return c; }
  return null;
}
function stepOf(el){
  var fs=el&&el.closest('fieldset'); if(!fs) return -1;
  return activeSteps().indexOf(fs);
}
function goToStep(i){
  var list=activeSteps(); if(i<0||i>=list.length) return;
  wizardIndex=i; updateWizard();
}
function showProblem(msg,el){
  var i=stepOf(el); if(i>=0) goToStep(i);
  fail(msg, el);
}
function validateScope(root){
  var bad=firstInvalid(root); if(!bad) return true;
  showProblem(problemText(bad), bad); return false;
}
function guestCount(){ return (+val('adults')||0)+(+val('children')||0); }

function moveStep(delta){
  var list=activeSteps(), field=list[wizardIndex];
  if(!field){ fail('Something went wrong with this form. Please reload the page, or message us on WhatsApp.'); return; }
  if(delta>0){
    var problem=stepProblem(field);
    if(problem){ errorStep=wizardIndex; renderStepper(); return fail(problem.msg, problem.el); }
  }
  errorStep=-1;
  wizardIndex=Math.max(0,Math.min(wizardIndex+delta,list.length-1));
  errEl.hidden=true;
  afterStepChange();
}
stepBack.addEventListener('click',function(){moveStep(-1);});
stepNext.addEventListener('click',function(){moveStep(1);});
if(stepperToggle) stepperToggle.addEventListener('click',function(){
  var open=!stepper.classList.contains('is-open');
  stepper.classList.toggle('is-open', open);
  stepperToggle.setAttribute('aria-expanded', open?'true':'false');
  var hint=$('.stepper-hint'); if(hint) hint.textContent=open?'Hide steps':'See all steps';
});
if(stepperList) stepperList.addEventListener('click',function(e){
  var btn=e.target.closest('[data-jump]'); if(!btn) return;
  jumpToStep(+btn.getAttribute('data-jump'));
});
function fail(msg,el){
  errEl.textContent=msg; errEl.hidden=false;
  if(el&&el.name) setInline(el.name, msg);
  if(el){
    var i=stepOf(el); if(i>=0&&i!==wizardIndex) goToStep(i);
    try{ el.focus({preventScroll:true}); }catch(x){ try{ el.focus(); }catch(y){} }
    if(el.scrollIntoView) el.scrollIntoView({block:'center'});
  }
  if(errEl.scrollIntoView) errEl.scrollIntoView({block:'nearest'});
}
var norm=function(s){return s.toLowerCase().replace(/[^a-z]/g,'');};

function serverError(e){
  var raw=String(e||''), parts=raw.split(':'), field=parts[1];
  var MSG={sign_name:'Please type your full name to sign, the same as in "About you".',signature:'Please draw your signature in the box.',agree:'Please tick each point in the house agreement.',
    'missing:ids':'Please upload your ID, or tick "I would rather send my ID on WhatsApp".',already_submitted:'This form has already been signed. Reload the page to see your copy.',
    not_found:'This link has expired or been cancelled. Please ask us for a new one on WhatsApp.',busy:'We are busy right now. Please try again in a few minutes.',
    timeout:'Saving took too long. Please check your connection and try again, or message us on WhatsApp.',
    network:'We could not reach the booking system. Please check your connection and try again, or message us on WhatsApp.',
    stay_first:'Please fill in "Your stay" first, then sign and send.',
    bad_token:'This link has expired or been cancelled. Please ask us for a new one on WhatsApp.',
    server_error:'Something went wrong saving your form. Please try again, or message us on WhatsApp.',
    http_500:'Something went wrong saving your form. Please try again, or message us on WhatsApp.',
    http_503:'The booking system is unavailable just now. Please try again, or message us on WhatsApp.'};
  var el=field&&f.elements[field]; if(el&&el.length&&!el.tagName) el=el[0];
  if(field&&el){ showProblem(MSG[raw]||MSG[parts[0]]||'Please check the highlighted answer and try again.', el.focus?el:el[0]); return; }
  return fail(MSG[raw]||MSG[parts[0]]||(parts[0]==='missing'?'Please check the highlighted answer and try again.':'Something went wrong saving your form. Please try again, or message us on WhatsApp.'), el&&el.focus?el:null);
}

f.addEventListener('submit',function(e){
  e.preventDefault();
  try{
    errEl.hidden=true; update();
    if(wizardIndex<activeSteps().length-1) return moveStep(1);
    if(!validateScope(f)) return;
    if(guestCount()<1||guestCount()>10) return showProblem('Please check the number of guests: adults and children together can be up to 10.', f.elements.adults);
    if(nights()<2) return showProblem('Please check your dates: the departure date must be at least 2 nights after arrival.',f.elements.depart);
    if(norm(val('sign'))!==norm(val('name'))) return showProblem('Please type your full name to sign, the same as in "About you".',f.elements.sign);
    if(!online){ return sendOffline(); }
    var ext=needsExtendedChecks(nights(),val('via')), items=idItems(val('ng'),ext)||[];
    if(!val('ng')) return showProblem('Please choose an answer for: Are you a Nigerian citizen?', f.elements.ng);
    if(!val('idOnWhatsApp')){
      var missing=items.filter(function(it){return !it.optional && !files.some(function(x){return x.kind===it.kind;});})[0];
      if(missing){
        var input=$('input[data-kind="'+missing.kind+'"]');
        return showProblem('Please upload: '+LABEL[missing.kind]+'. Or tick "I would rather send my ID on WhatsApp".', input||$('[data-uploads]'));
      }
    }
    if(busy) return fail('Please wait for your uploads to finish.');
    if(!drawn) return showProblem('Please draw your signature in the box.', pad);
    var details={}; ['name','ng','nationality','dob','phone','email','address','time','adults','children','others','visitors','visitorsWho','car','purpose','purposeOther','company','been','payer','payerName','job','ecName','ecPhone']
      .forEach(function(k){details[k]=val(k);}); details.proof=!!val('proof'); details.idOnWhatsApp=!!val('idOnWhatsApp');
    var agree={a1:!!val('a1'),a2:!!val('a2'),a3:!!val('a3'),a4:!!val('a4'),a5:!!val('a5'),long:ext?!!val('along'):false};
    submitBtn.disabled=true; submitBtn.textContent='Saving…';
    ensureToken().then(function(){ return api('POST',{action:'submit',details:details,agree:agree,sign:{name:val('sign'),png:pad.toDataURL('image/png')}}); })
      .then(function(j){
        if(!j||!j.ref||!j.document) throw 'server_error';
        showDone(j.ref,location.origin+j.document,!!val('idOnWhatsApp'));
      },
        function(err){ submitBtn.disabled=false; submitBtn.textContent='Sign and send'; serverError(err); });
  }catch(err){
    submitBtn.disabled=false; submitBtn.textContent=online?'Sign and send':'Send my details on WhatsApp';
    fail('Something went wrong with this form. Please try again, or message us on WhatsApp.');
  }
});

function showDone(ref,pdfUrl,idOnWa){
  f.hidden=true; $('[data-fixed]').hidden=true;
  var done=$('[data-done-online]'); $('[data-ref]').textContent=ref; $('[data-pdf]').href=pdfUrl;
  var text=val('name')?message(ref,pdfUrl):'TOJAYD GUEST DETAILS ('+ref+')\nI have signed my guest registration online.\nSigned copy: '+pdfUrl;
  $('[data-wa]').href='https://wa.me/'+WA+'?text='+encodeURIComponent(text);
  if(idOnWa){ $('[data-wa-ids]').hidden=false; $('[data-idlist-wa]').innerHTML=idHtml(idItems(val('ng'),needsExtendedChecks(nights(),val('via')))); }
  done.hidden=false; done.focus(); done.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  clearDraft();
}

function sendOffline(){
  try{
    lastText=message();
    var url='https://wa.me/'+WA+'?text='+encodeURIComponent(lastText);
    var w=window.open(url,'_blank','noopener'); if(!w) location.href=url;
    var done=$('[data-done]'); $('[data-idlist-done]').innerHTML=idHtml(idItems(val('ng'),needsExtendedChecks(nights(),val('via'))));
    done.hidden=false; done.focus(); done.scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
    clearDraft();
  }catch(err){
    fail('WhatsApp did not open. Please copy your details and send them to +234 707 006 9822, or try again.');
  }
}
$('[data-copy]').addEventListener('click',function(){ var b=this;
  (navigator.clipboard?navigator.clipboard.writeText(lastText):Promise.reject()).then(function(){b.textContent='Copied';},function(){window.prompt('Copy your details:',lastText);}); });

/* ---------- Start-up: online if the service answers, otherwise the WhatsApp-only form ---------- */
function setMode(on){
  online=on;
  $$('[data-mode="online"]').forEach(function(el){el.hidden=!on;});
  $$('[data-mode="offline"]').forEach(function(el){el.hidden=on;});
  submitBtn.textContent=on?'Sign and send':'Send my details on WhatsApp';
  if(!on) $('[data-intro]').textContent='About 5 minutes. When you press the button at the end, WhatsApp opens with your answers written out. Nothing is sent until you press send in WhatsApp.';
  update(); if(on) sizePad();
}
function applyInvite(v){
  invite=v; files=v.files||[];
  if(STAY[v.stay]) f.elements.stay.value=STAY[v.stay];
  f.elements.arrive.value=v.checkIn; f.elements.depart.value=v.checkOut;
  if(VIA.indexOf(v.channel)>=0) f.elements.via.selectedIndex=VIA.indexOf(v.channel)+1;
  if(v.nameHint&&!f.elements.name.value) f.elements.name.value=v.nameHint;
  lockStay();
  if(v.fixed){ var box=$('[data-fixed]'); box.hidden=false;
    box.innerHTML='<p><strong>'+esc(v.stayLabel)+'</strong>, '+esc(d(v.checkIn))+' to '+esc(d(v.checkOut))+' ('+v.nights+' nights)</p>'+
      (v.fee?'<p class="small">Total fee: '+esc(v.fee)+'</p>':'')+(v.deposit?'<p class="small">Caution deposit: '+esc(v.deposit)+'</p>':'')+
      '<p class="small">Something wrong? Message us on <a class="tlink" href="https://wa.me/'+WA+'">WhatsApp</a> before you sign.</p>'; }
}

function fetchAgreement(){
  var ctrl=typeof AbortController==='function'?new AbortController():null;
  var timer=setTimeout(function(){ if(ctrl) ctrl.abort(); }, API_MS);
  return fetch(API+'?agreement=1',{credentials:'same-origin',signal:ctrl?ctrl.signal:undefined}).then(function(r){
    clearTimeout(timer); if(!r.ok) throw 'down'; return r.json();
  }, function(err){ clearTimeout(timer); throw err; });
}
var start=token?api('GET'):fetchAgreement();
var termsReq=fetchAgreement().catch(function(){return null;});
f.addEventListener('input',function(e){
  update();
  if(!e.target||!e.target.name) return;
  var box=$('[data-err-for="'+e.target.name+'"]');
  if(!box||box.hidden) return;
  var fs=e.target.closest('fieldset'), problem=fs?stepProblem(fs):null;
  if(!problem||!problem.el||problem.el.name!==e.target.name){ clearInline(e.target.name); if(!problem) errEl.hidden=true; }
});
f.addEventListener('change',update);
Promise.all([start,termsReq]).then(function(res){
  terms=res[1]; if(terms&&terms.owner) $$('[data-owner]').forEach(function(el){el.textContent=terms.owner;});
  if(token){ var v=res[0];
    if(v.status==='submitted'||v.status==='verified'){ applyInvite(v); return showDone(v.ref,location.origin+'/api/document/?b='+token,false); }
    applyInvite(v); }
  setMode(true);
  restoreDraft(); draftReady=true; update();
}).catch(function(err){
  if(token&&err==='not_found'){ setMode(false); restoreDraft(); draftReady=true; update(); fail('This link has expired or been cancelled. Please ask us for a new one on WhatsApp, or fill in the form below to send your details there.'); return; }
  setMode(false);
  restoreDraft(); draftReady=true; update();
});
update();
})();
