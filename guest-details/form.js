/* Tojayd guest details form (Dec 2026). Builds a WhatsApp message from the answers; nothing is stored or sent by the site. */
(function(){
'use strict';
var C=window.TOJAYD_CONFIG||{}, WA=String(C.WHATSAPP||'2347070069822').replace(/\D/g,'');
var f=document.getElementById('gd'); if(!f) return;
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var val=function(n){var el=f.elements[n]; if(!el) return ''; if(el instanceof RadioNodeList||el.length&&el[0]&&el[0].type==='radio'){var c=$('input[name="'+n+'"]:checked',f);return c?c.value:'';} if(el.type==='checkbox') return el.checked?'yes':''; return String(el.value||'').trim();};

/* Prefill from the link you send, e.g. /guest-details/?stay=entire&in=2026-12-19&out=2027-01-05&via=airbnb
   Only stay facts go in links, never personal details. */
var qs=new URLSearchParams(location.search);
var STAY={entire:'Entire home',three:'3 bedrooms',two:'2 bedrooms',master:'Master suite'};
var VIA={direct:0,airbnb:1,booking:2,agent:3};
if(STAY[qs.get('stay')]) f.elements.stay.value=STAY[qs.get('stay')];
if(/^\d{4}-\d{2}-\d{2}$/.test(qs.get('in')||'')) f.elements.arrive.value=qs.get('in');
if(/^\d{4}-\d{2}-\d{2}$/.test(qs.get('out')||'')) f.elements.depart.value=qs.get('out');
if(qs.get('via') in VIA) f.elements.via.selectedIndex=VIA[qs.get('via')]+1;
if(qs.get('agent')) f.elements.agent.value=qs.get('agent').replace(/[^\w -]/g,'').slice(0,30);

function nights(){var a=val('arrive'), d=val('depart'); if(!a||!d) return 0; return Math.round((Date.parse(d)-Date.parse(a))/864e5);}
function isAgent(){return /agent/i.test(val('via'));}

/* Which stays get the extra landlord-style questions (who pays, job, proof of employment, rental agreement)? */
function needsExtendedChecks(n, via){
  // Set 10 Dec 2026: 28 nights or more, matching the monthly rate. Keep /policies/#id in step if this changes.
  return n >= 28;
}

function idItems(ng, extended){
  var items;
  if(ng==='yes') items=['One photo ID: NIN slip or card, driver\'s licence, international passport, or voter\'s card. Front, clear and not cut off.'];
  else if(ng==='no') items=['Your passport photo page.','Your Nigerian visa, entry stamp or residence permit.'];
  else return null;
  items.push('A selfie, so we can match you to your ID.');
  if(extended && /employer|company/i.test(val('payer'))) items.push('A letter or email from the company confirming it is paying, if we ask.');
  return items;
}
function idHtml(items){ if(!items) return '<p class="small" style="margin:0">Answer "Are you a Nigerian citizen?" above to see what to send.</p>';
  return '<ul>'+items.map(function(t){return '<li>'+t.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</li>';}).join('')+'</ul>'; }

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
  show('extended',ext); req('payer',ext); req('job',ext); req('a6',ext);
  show('payerName',ext && val('payer') && !/myself/i.test(val('payer'))); req('payerName',ext && val('payer') && !/myself/i.test(val('payer')));
  show('work',/work/i.test(val('purpose')) || (ext && /employer/i.test(val('payer'))));
  $$('[data-num]',f).forEach(function(s,i){s.textContent=String(i+5+(ext?1:0));});
  $('[data-idlist]').innerHTML=idHtml(idItems(ng,ext));
  f.elements.depart.min=val('arrive')||'';
}
f.addEventListener('input',update); f.addEventListener('change',update); update();

var now=new Date(), todayStr=now.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
$('[data-today]').textContent=todayStr;
function d(iso){ if(!iso) return ''; var p=iso.split('-'); return new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }

function message(){
  var ext=needsExtendedChecks(nights(), val('via')), L=[];
  var add=function(label,v){ if(v) L.push(label+': '+v); };
  L.push('TOJAYD GUEST DETAILS','');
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
  L.push('','*Agreement*','Ticked all house agreement points.'+(ext?' Will sign the rental agreement before receiving keys.':''));
  L.push('','*Declaration*','Signed: '+val('sign'),'Date: '+todayStr);
  L.push('','ID photos follow in this chat.');
  return L.join('\n');
}

var errEl=$('[data-err]'), lastText='';
function fail(msg,el){ errEl.textContent=msg; errEl.hidden=false; if(el) el.focus(); }
f.addEventListener('submit',function(e){
  e.preventDefault(); errEl.hidden=true; update();
  if(!f.reportValidity()) return;
  if(nights()<2) return fail('Please check your dates: the departure date must be at least 2 nights after arrival.',f.elements.depart);
  var norm=function(s){return s.toLowerCase().replace(/[^a-z]/g,'');};
  if(norm(val('sign'))!==norm(val('name'))) return fail('Please type your full name to sign, the same as in "About you".',f.elements.sign);
  lastText=message();
  var url='https://wa.me/'+WA+'?text='+encodeURIComponent(lastText);
  var w=window.open(url,'_blank','noopener'); if(!w) location.href=url;
  var done=$('[data-done]'); $('[data-idlist-done]').innerHTML=idHtml(idItems(val('ng'),needsExtendedChecks(nights(),val('via'))));
  done.hidden=false; done.focus(); done.scrollIntoView({behavior:'smooth',block:'start'});
});
$('[data-copy]').addEventListener('click',function(){ var b=this;
  (navigator.clipboard?navigator.clipboard.writeText(lastText):Promise.reject()).then(function(){b.textContent='Copied';},function(){window.prompt('Copy your details:',lastText);}); });
})();
