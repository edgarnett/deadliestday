// "Write to your representatives": address -> districts -> local FARS figures -> editable letter.
// Inlined into index.html by build_site.py (placeholder __LETTER__ in template.html).
// The pure functions are exported for tests (node --test tests/letter.test.mjs); the DOM code
// below them runs only in the page.
(function(root){
"use strict";

const STATES={"01":"AL","02":"AK","04":"AZ","05":"AR","06":"CA","08":"CO","09":"CT","10":"DE","11":"DC","12":"FL","13":"GA","15":"HI","16":"ID","17":"IL","18":"IN","19":"IA","20":"KS","21":"KY","22":"LA","23":"ME","24":"MD","25":"MA","26":"MI","27":"MN","28":"MS","29":"MO","30":"MT","31":"NE","32":"NV","33":"NH","34":"NJ","35":"NM","36":"NY","37":"NC","38":"ND","39":"OH","40":"OK","41":"OR","42":"PA","44":"RI","45":"SC","46":"SD","47":"TN","48":"TX","49":"UT","50":"VT","51":"VA","53":"WA","54":"WV","55":"WI","56":"WY"};
const GEOCODER="https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress";

// ---- Census geocoder response -> the districts we need -------------------------------------
function parseGeocode(json,congress){
  const m=json&&json.result&&json.result.addressMatches&&json.result.addressMatches[0];
  if(!m)return null;
  const g=m.geographies||{},first=re=>{const k=Object.keys(g).find(k=>re.test(k));return k&&g[k]&&g[k][0]?{key:k,rec:g[k][0]}:null;};
  const st=(g.States||[])[0],co=(g.Counties||[])[0];
  const cd=first(/^\d+(st|nd|rd|th) Congressional Districts$/);
  let house=null,cdCongress=null;
  if(cd){
    cdCongress=parseInt(cd.key,10);
    // GEOID is state FIPS + 2-digit district ("0901"; "00" = at large). Some vintages also carry a CDnnn field.
    const code=cd.rec["CD"+cdCongress]!=null?cd.rec["CD"+cdCongress]:(cd.rec.GEOID&&cd.rec.GEOID.length===4?cd.rec.GEOID.slice(2):null);
    house=code==null||!/^\d+$/.test(code)?null:parseInt(code,10);
  }
  const up=first(/State Legislative Districts - Upper$/),lo=first(/State Legislative Districts - Lower$/);
  const fips=st?st.STATE:(co?co.STATE:null);
  return {
    address:m.matchedAddress,
    lat:m.coordinates&&m.coordinates.y,lon:m.coordinates&&m.coordinates.x,
    fips,usps:STATES[fips]||null,stateName:st?st.NAME:null,
    county:co?{geoid:co.GEOID,name:co.NAME}:null,
    house,                                   // congressional district number, 0 = at large; null if unknown
    houseMatches:cd?cdCongress===congress:false, // the district lines are those of the Congress in our data
    upper:up?up.rec.BASENAME:null,lower:lo?lo.rec.BASENAME:null,
  };
}

// ---- district names: Census BASENAME vs Open States district ------------------------------
// "Coos 01" ~ "Coos 1", "Hampden-Hampshire-Worcester" ~ "Hampden, Hampshire and Worcester",
// "Chittenden South East" ~ "Chittenden-Southeast", "Ward 2" ~ "2", "007" ~ "7".
function normDistrict(s){
  return String(s==null?"":s).toLowerCase()
    .replace(/&/g," and ").replace(/\b(north|south)[\s-]+(east|west)\b/g,"$1$2")
    .replace(/\b(state|senate|house|assembly|legislative|district|ward|no\.?)\b/g," ")
    .replace(/[^a-z0-9]+/g," ").split(" ").filter(w=>w&&w!=="and")
    .map(w=>/^\d+$/.test(w)?String(parseInt(w,10)):w).sort().join(" ");
}
function matchDistrict(members,chambers,basename){
  if(basename==null)return [];
  const pool=members.filter(p=>chambers.includes(p.chamber)),n=normDistrict(basename);
  let hit=pool.filter(p=>normDistrict(p.district)===n);
  // multi-seat districts numbered by seat (Idaho "10A"/"10B") where the Census has one district "10"
  if(!hit.length&&/^\d+$/.test(n))hit=pool.filter(p=>normDistrict(String(p.district).replace(/[a-z]$/i,""))===n);
  return hit;
}

// ---- who to write to --------------------------------------------------------------------
function recipients(file,geo){
  const out=[],usps=file.usps,fed=file.federal||[],leg=file.legislators||[];
  fed.filter(p=>p.chamber==="sen").forEach(p=>out.push({...p,level:"federal",role:"U.S. Senator"}));
  const house=fed.filter(p=>p.chamber==="rep");
  let reps=house.length===1?house:(geo.houseMatches&&geo.house!=null?house.filter(p=>p.district===geo.house):[]);
  reps.forEach(p=>out.push({...p,level:"federal",role:usps==="DC"?"Delegate to the U.S. House":"U.S. Representative"}));
  const houseFound=reps.length>0;
  const upper=matchDistrict(leg,["upper","legislature"],geo.upper),lower=matchDistrict(leg,["lower"],geo.lower);
  if(usps==="DC")leg.filter(p=>/at-large|chair/i.test(p.district)).forEach(p=>{if(!upper.includes(p))upper.push(p);});
  upper.forEach(p=>out.push({...p,level:"state",role:roleName(usps,p.chamber)}));
  lower.forEach(p=>out.push({...p,level:"state",role:roleName(usps,p.chamber)}));
  const hasLegislature=leg.length>0;
  return {list:out,houseFound,stateFound:hasLegislature?(upper.length+lower.length>0):null};
}
function roleName(usps,chamber){
  if(usps==="DC")return "D.C. Councilmember";
  if(chamber==="upper"||chamber==="legislature")return "State Senator";
  if(["CA","NV","NY","NJ"].includes(usps))return "Assemblymember";
  if(["MD","VA","WV"].includes(usps))return "Delegate";
  return "State Representative";
}
function salutation(r){
  const t=r.role==="U.S. Senator"||r.role==="State Senator"?"Senator":
    r.role==="Assemblymember"?"Assemblymember":r.role==="Delegate"||r.role.startsWith("Delegate")?"Delegate":
    r.role==="D.C. Councilmember"?"Councilmember":"Representative";
  return `Dear ${t} ${r.last||r.name}`;
}

// ---- figures (every number comes from the FARS file for this state) ------------------------
function sumYears(rows,metrics){const t={};metrics.forEach((m,i)=>t[m]=rows.reduce((s,r)=>s+r[i],0));return t;}
function asObj(row,metrics){const t={};metrics.forEach((m,i)=>t[m]=row[i]);return t;}
function figures(file,countyGeoid,countyName){
  const yrs=file.years,ms=file.metrics,st=file.state;
  const c=countyGeoid&&file.counties?file.counties[countyGeoid]:null;
  const area=c?{kind:"county",name:countyName||(c.name+" County"),rows:c.y}:{kind:"state",name:st.name,rows:st.y};
  return {
    from:yrs[0],to:yrs[yrs.length-1],kind:area.kind,area:area.name,stateName:st.name,
    total:sumYears(area.rows,ms),first:asObj(area.rows[0],ms),last:asObj(area.rows[area.rows.length-1],ms),
    stateTotal:sumYears(st.y,ms),countyMissing:!!countyGeoid&&!c,
  };
}

// ---- the letter ----------------------------------------------------------------------------
const num=n=>Number(n).toLocaleString("en-US");
const people=(n,one,many)=>`${num(n)} ${n===1?one:many}`;
function startSentence(s){return s.charAt(0).toUpperCase()+s.slice(1);}
function draftLetter(o){
  const f=o.fig,r=o.recipient,place=f.kind==="county"?`${f.area}, ${f.stateName}`:f.stateName,t=f.total,L=[];
  L.push(r?`${salutation(r)},`:"Dear [name],");
  L.push("");
  L.push(`I live in ${place}, and I am writing to ask you to make our streets safer.`);
  L.push("");
  const parts=[];
  if(t.ped)parts.push(people(t.ped,"person on foot","people on foot"));
  if(t.bike)parts.push(people(t.bike,"person on a bicycle","people on bicycles"));
  let p=`According to federal crash records, ${people(t.all,"person was","people were")} killed in traffic crashes in ${f.area} from ${f.from} to ${f.to}`;
  p+=parts.length?`, including ${parts.join(" and ")}.`:".";
  if(t.kids)p+=` ${startSentence(people(t.kids,"of those killed was a child","of those killed were children"))} under 18${t.kidped?`, ${num(t.kidped)} of them on foot`:""}.`;
  p+=` In ${f.to} alone, ${people(f.last.all,"person","people")} died on ${f.kind==="county"?"the county's":"the state's"} roads`;
  if(f.first.all>=10&&f.first.all!==f.last.all)p+=`, ${f.last.all>f.first.all?"up":"down"} from ${num(f.first.all)} in ${f.from}`;
  p+=".";
  L.push(p);
  if(f.kind==="county"){
    L.push("");
    L.push(`Across ${f.stateName}, ${num(f.stateTotal.all)} people were killed in traffic crashes over the same ${f.to-f.from+1} years, ${num(f.stateTotal.ped)} of them pedestrians.`);
  }
  if(o.halloween){const h=o.halloween;
    L.push("");
    L.push(`Children on foot are especially at risk. Nationally, ${num(h.kids)} children were killed as pedestrians on Halloween from ${h.from} to ${h.to}, more than on any other day of the year; the next-deadliest day had ${num(h.next)}.`);
  }
  L.push("");
  L.push("These deaths are not inevitable. "+askFor(r));
  L.push("");
  L.push("Thank you for your attention to this.");
  L.push("");
  L.push("Sincerely,");
  L.push(o.name||"[Your name]");
  L.push(o.address||"[Your address]");
  L.push("");
  L.push(`Source: NHTSA Fatality Analysis Reporting System (FARS), ${f.from}–${f.to}, counting people who died within 30 days of a crash, by crash location. See deadliestday.org.`);
  return L.join("\n");
}
// The specific ask, by level of government. Bill numbers are for the 119th Congress (2025-2026);
// bills not passed by January 3, 2027 must be reintroduced, so check and update these then.
const ASKS={
  federal:"I urge you to support the Complete Streets Act of 2025 (S. 1953 in the Senate, H.R. 3712 in the House), which would require every state to spend 5 percent of its federal highway funds on grants for safer streets and would set federal design standards for new projects in metropolitan areas. I also ask you to include its provisions in the next surface transportation reauthorization.",
  state:"I urge you to introduce or support a bill based on the model Intelligent Speed Assistance Act, which the American Association of Motor Vehicle Administrators approved in January 2026. It would require drivers convicted of extreme or repeated speeding to drive only vehicles fitted with a device that keeps them from exceeding the speed limit.",
  general:"I urge you to support measures that protect people walking and cycling, such as street redesigns, lower speeds, and speed-limiting devices for drivers convicted of extreme speeding.",
};
const ASK_LINKS={
  federal:[["S. 1953","https://www.congress.gov/bill/119th-congress/senate-bill/1953"],["H.R. 3712","https://www.congress.gov/bill/119th-congress/house-bill/3712"]],
  state:[["Model Intelligent Speed Assistance Act (AAMVA, PDF)","https://aamva.org/getmedia/ae61f86e-db62-4030-9cf9-a908152d3550/Model-Intelligent-Speed-Assistance-Act-2026.pdf"]],
};
function askFor(r){
  const lv=r&&ASKS[r.level]?r.level:"general",links=ASK_LINKS[lv];
  return ASKS[lv]+(links?" The text is at "+links.map(l=>l[1]).join(" and ")+".":"");
}
function halloweenFigures(pedcal,years){
  if(!pedcal||!years||!years.length)return null;
  const h=pedcal.find(d=>d.md==="10-31");if(!h)return null;
  const next=Math.max(...pedcal.filter(d=>d.md!=="10-31").map(d=>d.kids));
  if(h.kids<=next)return null; // the sentence claims Oct 31 is the top day; only say it if the data say so
  return {kids:h.kids,next,from:years[0].year,to:years[years.length-1].year};
}

const api={ASKS,ASK_LINKS,askFor,STATES,parseGeocode,normDistrict,matchDistrict,recipients,roleName,salutation,figures,draftLetter,halloweenFigures};
if(typeof module!=="undefined"&&module.exports)module.exports=api;
root.DDLetter=api;
if(typeof document==="undefined"||!document.getElementById("letter"))return;

// ---- page wiring ---------------------------------------------------------------------------
const PD=typeof D!=="undefined"?D:{};  // the page's data object (const D in template.html)
const $=id=>document.getElementById(id),cfg=PD.letter||{};
const hal=halloweenFigures(PD.pedcal,PD.years);
let file=null,geo=null,fig=null,recs=[];

function jsonp(url,ms){return new Promise((res,rej)=>{
  const cb="ddgeo"+Date.now()+Math.floor(Math.random()*1e6),s=document.createElement("script");
  const done=()=>{delete root[cb];s.remove();clearTimeout(t);};
  const t=setTimeout(()=>{done();rej(new Error("timeout"));},ms||20000);
  root[cb]=j=>{done();res(j);};s.onerror=()=>{done();rej(new Error("network"));};
  s.src=url+"&format=jsonp&callback="+cb;document.head.appendChild(s);});}
async function loadState(usps){
  const r=await fetch("letter/"+usps+".json");if(!r.ok)throw new Error("data");return r.json();}
function status(msg,err){const s=$("l-status");s.textContent=msg;s.className=err?"sub err":"sub";}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}

async function findAddress(ev){
  ev.preventDefault();
  const q=$("l-addr").value.trim();if(!q)return;
  status("Looking up your address with the U.S. Census geocoder…");
  try{
    const url=GEOCODER+"?benchmark=Public_AR_Current&vintage="+encodeURIComponent(cfg.vintage||"Current_Current")+"&address="+encodeURIComponent(q);
    geo=parseGeocode(await jsonp(url),cfg.congress);
  }catch(e){status("The Census geocoder did not answer. Try again in a minute, or choose your state below.",true);return;}
  if(geo)geo.typed=q;
  if(!geo||!geo.usps){status("No match. Enter a full street address with city and state (a ZIP code alone is not enough), or choose your state below.",true);return;}
  await show(geo);
}
async function pickState(){
  const usps=$("l-state").value;if(!usps)return;
  geo={usps,fips:Object.keys(STATES).find(k=>STATES[k]===usps),county:null,house:null,houseMatches:false,upper:null,lower:null,address:null};
  await show(geo);
}
async function show(g){
  try{file=await loadState(g.usps);}catch(e){status("Could not load the figures for "+g.usps+".",true);return;}
  fig=figures(file,g.county&&g.county.geoid,g.county&&g.county.name);
  const rc=recipients(file,g);recs=rc.list;
  const notes=[];
  if(g.address)notes.push("Matched: "+g.address+".");
  if(fig.countyMissing)notes.push(`FARS has no county figures that match ${g.county.name}, so the letter uses statewide figures.`);
  if(g.address&&!rc.houseFound)notes.push("We could not match your U.S. House district; look up your representative at house.gov.");
  if(g.address&&rc.stateFound===false)notes.push("We could not match your state legislative districts; check your state legislature's website.");
  if(!g.address)notes.push("Without a street address we can only find your senators and statewide figures.");
  status(notes.join(" "));
  $("l-recips").innerHTML=recs.map((r,i)=>`<label class="recip"><input type="radio" name="l-to" value="${i}"${i===0?" checked":""}><span><b>${esc(r.name)}</b>${r.party?` (${esc(r.party)})`:""}<br><small>${esc(r.role)}${r.district&&r.level==="state"?", district "+esc(r.district):""}</small><br><small>${contactLinks(r)}</small></span></label>`).join("")||"<p class='sub'>No representatives found.</p>";
  document.querySelectorAll("input[name=l-to]").forEach(x=>x.onchange=draft);
  $("l-out").hidden=false;draft();
}
function contactLinks(r){
  const a=[];
  if(r.contact_form)a.push(`<a href="${esc(r.contact_form)}" target="_blank" rel="noopener">contact form</a>`);
  if(r.email)a.push(`<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>`);
  if(r.phone)a.push(esc(r.phone));
  if(!r.contact_form&&r.url)a.push(`<a href="${esc(r.url)}" target="_blank" rel="noopener">website</a>`);
  return a.join(" · ");
}
function current(){const x=document.querySelector("input[name=l-to]:checked");return x?recs[+x.value]:null;}
function draft(){
  const r=current();
  $("l-text").value=draftLetter({fig,recipient:r,halloween:hal,address:geo&&(geo.typed||geo.address)});
  const links=ASK_LINKS[r&&r.level];
  $("l-ask").innerHTML=links?"The letter asks for: "+links.map(l=>`<a href="${esc(l[1])}" target="_blank" rel="noopener">${esc(l[0])}</a>`).join(" · "):"";
  $("l-email").hidden=!(r&&r.email);$("l-form").hidden=!(r&&r.contact_form);
}
async function copy(){try{await navigator.clipboard.writeText($("l-text").value);return true;}catch(e){$("l-text").select();return document.execCommand&&document.execCommand("copy");}}
function toast(msg){const t=document.querySelector(".toast");if(t){t.textContent=msg;t.style.opacity=1;clearTimeout(toast.t);toast.t=setTimeout(()=>t.style.opacity=0,4500);}}

$("l-find").onsubmit=findAddress;
$("l-state").onchange=pickState;
$("l-copy").onclick=async()=>{if(await copy())toast("Letter copied.");};
$("l-email").onclick=()=>{const r=current();if(!r||!r.email)return;
  location.href="mailto:"+encodeURIComponent(r.email)+"?subject="+encodeURIComponent("Road safety in "+(fig.kind==="county"?fig.area:fig.stateName))+"&body="+encodeURIComponent($("l-text").value);};
$("l-form").onclick=async()=>{const r=current();if(!r||!r.contact_form)return;await copy();
  toast("Letter copied. Paste it into the contact form.");window.open(r.contact_form,"_blank","noopener");};
$("l-dl").onclick=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([$("l-text").value],{type:"text/plain"}));
  a.download="road-safety-letter.txt";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);};
$("l-state").innerHTML='<option value="">Choose your state</option>'+Object.values(STATES).sort().map(s=>`<option>${s}</option>`).join("");
})(typeof window!=="undefined"?window:globalThis);
