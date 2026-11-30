'use strict';
const $=id=>document.getElementById(id);
const HISTORY_KEY='ems-nearest-ed-history-v2', CACHE_KEY='ems-nearest-ed-directory-v3';
const MO_QUERY='https://gis.mo.gov/arcgis/rest/services/DHSS/medicalFacility/MapServer/0/query?where=ED%3D1&outFields=Facility,Address,City,State,ZIP,County,Phone,Latitude,Longitude,ED,ED_Bays,Trauma,STEMI,Stroke,Hosp_Type,Crit_Acc&returnGeometry=false&f=json&outSR=4326&resultRecordCount=2000';
const IL_API = 'https://services2.arcgis.com/I9cUOJUZvdGAJncI/ArcGIS/rest/services/Illinois_Hospitals/FeatureServer/0/query?where=1%3D1&outFields=NAME,ADDRESS,CITY,TYPE,LATITUDE,LONGITUDE&returnGeometry=false&outSR=4326&f=json&resultRecordCount=2000';
const ROUTER='https://router.project-osrm.org/table/v1/driving/';
let lastResults=[];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function status(s){$('status').textContent=s} function error(s){$('alert').textContent=s;$('alert').classList.remove('hidden')} function clearError(){$('alert').classList.add('hidden')}
function km(a,b,c,d){const r=6371,p=x=>x*Math.PI/180,x=p(c-a),y=p(d-b);return 2*r*Math.asin(Math.sqrt(Math.sin(x/2)**2+Math.cos(p(a))*Math.cos(p(c))*Math.sin(y/2)**2))}
async function fetchJSON(url,ms=18000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(url,{signal:c.signal,headers:{'Accept':'application/json'}});if(!r.ok)throw Error('Source returned HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}}
function moLabel(v,kind){if(v===null||v===undefined||v===''||Number(v)===0||Number(v)===2)return 'Not designated / not reported';const n=Number(v);return kind==='trauma'?({1:'Level I',2:'Level II',3:'Level III',4:'Level IV'}[n]||'See state record'):({1:'Level I',2:'Level II',3:'Level III',4:'Level IV'}[n]||'See state record')}
function normMO(j){return (j.features||[]).map(f=>{const a=f.attributes||{};const lat=Number(a.Latitude),lon=Number(a.Longitude);if(!a.Facility||!Number.isFinite(lat)||!Number.isFinite(lon))return null;return {id:'mo-'+a.Fac_ID,name:a.Facility,address:[a.Address,a.City,'MO',a.ZIP].filter(Boolean).join(', '),city:a.City,state:'MO',lat,lon,phone:a.Phone||'',ed:'Confirmed by Missouri DHSS hospital GIS (ED=Yes)',trauma:moLabel(a.Trauma,'trauma'),stroke:moLabel(a.Stroke),stemi:moLabel(a.STEMI),source:'Missouri DHSS hospital GIS',sourceUrl:'https://gis.mo.gov/arcgis/rest/services/DHSS/medicalFacility/MapServer/0'}}).filter(Boolean)}
function normIL(j) {
  return (Array.isArray(j.features) ? j.features : []).map((f, i) => {
    const a = f.attributes || {};
    const name = a.NAME;
    const lat = Number(a.LATITUDE);
    const lon = Number(a.LONGITUDE);

    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null;
    }

    return {
      id: 'il-' + (a.ObjectId ?? i),
      name,
      address: [a.ADDRESS, a.CITY, 'IL'].filter(Boolean).join(', '),
      city: a.CITY || '',
      state: 'IL',
      lat,
      lon,
      phone: '',
      ed: 'Illinois hospital candidate; current ED operation not verified',
      trauma: 'Not verified',
      stroke: 'Not verified',
      stemi: 'Not verified',
      source: 'Illinois hospital GIS layer (candidate only)',
      sourceUrl: 'https://services2.arcgis.com/I9cUOJUZvdGAJncI/ArcGIS/rest/services/Illinois_Hospitals/FeatureServer/0'
    };
  }).filter(Boolean);
}
async function directory(){const cached=localStorage.getItem(CACHE_KEY);if(cached){try{const x=JSON.parse(cached);if(Date.now()-x.at<7*864e5&&x.items.length)return {items:x.items,updated:new Date(x.at),cached:true}}catch{}}
 const jobs=await Promise.allSettled([fetchJSON(MO_QUERY,20000),fetchJSON(IL_API,20000)]);let items=[];if(jobs[0].status==='fulfilled')items.push(...normMO(jobs[0].value));if(jobs[1].status==='fulfilled')items.push(...normIL(jobs[1].value));if(items.length){localStorage.setItem(CACHE_KEY,JSON.stringify({at:Date.now(),items}));return {items,updated:new Date(),cached:false,mo:jobs[0].status==='fulfilled',il:jobs[1].status==='fulfilled'}}
 if(cached){const x=JSON.parse(cached);return {items:x.items,updated:new Date(x.at),cached:true,stale:true}}throw Error('Could not load either state hospital directory. Check connectivity and retry.');}
async function route(lat,lon,places){if(!places.length)return [];const pts=places.slice(0,12),coords=[`${lon},${lat}`,...pts.map(p=>`${p.lon},${p.lat}`)].join(';');const j=await fetchJSON(`${ROUTER}${coords}?sources=0&annotations=duration,distance`,12000);if(j.code!=='Ok'||!j.durations?.[0])throw Error('Road routing unavailable');return pts.map((p,i)=>({...p,seconds:j.durations[0][i+1],meters:j.distances?.[0]?.[i+1]})).filter(p=>Number.isFinite(p.seconds)).sort((a,b)=>a.seconds-b.seconds).slice(0,2)}
function maps(p,lat,lon){return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(lat+','+lon)}&destination=${encodeURIComponent(p.lat+','+p.lon)}&travelmode=driving`}
function fmt(s){const m=Math.round(s/60);return m<60?m+' min':Math.floor(m/60)+' hr '+m%60+' min'}
function render(items,lat,lon,routing){lastResults=items;$('results').innerHTML='';if(!items.length){$('results').innerHTML='<div class="empty"><h2>No directory matches found</h2><p>The available state data did not return facilities with usable coordinates near this location. Do not interpret this as absence of nearby emergency care.</p></div>';return}
 items.forEach((p,i)=>{const el=document.createElement('article');el.className='facility';const time=p.seconds!=null?fmt(p.seconds):Math.round(p.distance)+' km straight-line';el.innerHTML=`<div class="facility-top"><div><div class="rank">${i===0?'NEAREST ROUTED / CANDIDATE':'NEXT NEAREST / CANDIDATE'}</div><h2>${esc(p.name)}</h2><div class="address">${esc(p.address||'Address unavailable')}</div></div><div class="time">${esc(time)}<small>${p.seconds!=null?'EST. DRIVE':'STRAIGHT-LINE ONLY'}</small></div></div><div class="details"><div><span class="detail-label">ED status:</span> <span class="unknown">${esc(p.ed)}</span></div><div><span class="detail-label">Trauma:</span> ${esc(p.trauma)}</div><div><span class="detail-label">Stroke:</span> ${esc(p.stroke)}</div><div><span class="detail-label">STEMI:</span> ${esc(p.stemi)}</div>${p.phone?`<div><span class="detail-label">Phone:</span> ${esc(p.phone)}</div>`:''}<div><span class="detail-label">Data source:</span> <a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">${esc(p.source)}</a></div></div><a class="maps" href="${maps(p,lat,lon)}" target="_blank" rel="noopener">Open directions in Google Maps ↗</a>`;$('results').appendChild(el)});
 const note=document.createElement('p');note.className='source-note';note.textContent='IMPORTANT: Candidate ranking is not confirmation of current ED operations, acceptance, diversion status, pediatric capability or appropriate destination. Missouri ED status is from DHSS ED=Yes. Illinois directory entries are licensed-hospital candidates; ED status and specialty designations are not verified by this app. Road estimates are ordinary public-road estimates, not ambulance travel times. Confirm with medical control.';$('results').appendChild(note)}
function hist(){try{return JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]')}catch{return[]}}function save(x){const h=hist();h.unshift(x);localStorage.setItem(HISTORY_KEY,JSON.stringify(h.slice(0,40)));historyRender()}
function historyRender(){$('historyList').innerHTML=hist().length?hist().map((x,i)=>`<div class="history-item"><strong>${new Date(x.at).toLocaleString()}</strong><span>${x.lat.toFixed(5)}, ${x.lon.toFixed(5)} · ${x.results.length} candidate(s)</span><br><button data-h="${i}">View saved results</button></div>`).join(''):'<p class="status">No saved lookups.</p>';document.querySelectorAll('[data-h]').forEach(b=>b.onclick=()=>{const x=hist()[+b.dataset.h];$('coords').textContent=`${x.lat.toFixed(6)}, ${x.lon.toFixed(6)}`;render(x.results,x.lat,x.lon,false);$('history').classList.add('hidden');scrollTo(0,0)})}
async function run(loc){clearError();$('findBtn').disabled=true;$('results').innerHTML='<div class="empty"><h2>Loading state directory…</h2><p>Capturing one location fix and checking the cached state facility directory.</p></div>';try{let lat,lon,accuracy;if(loc){lat=loc.lat;lon=loc.lon;accuracy=loc.accuracy}else{const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));lat=pos.coords.latitude;lon=pos.coords.longitude;accuracy=pos.coords.accuracy}if(!Number.isFinite(lat)||!Number.isFinite(lon))throw Error('Invalid coordinates received.');$('coords').textContent=`${lat.toFixed(6)}, ${lon.toFixed(6)}`;status(`GPS captured once · accuracy ${accuracy?Math.round(accuracy)+' m':'not supplied'}`);const d=await directory();const candidates=d.items.map(p=>({...p,distance:km(lat,lon,p.lat,p.lon)})).filter(p=>p.distance<=250).sort((a,b)=>a.distance-b.distance).slice(0,12);if(!candidates.length)throw Error('No facilities in the loaded state directory were within 250 km. Directory coverage or coordinate data may be incomplete.');let routed=[];try{routed=await route(lat,lon,candidates)}catch(e){status('Directory loaded; road routing unavailable. Showing straight-line candidates and Google Maps links.')}let result=routed.length?routed:candidates.slice(0,2);render(result,lat,lon,routed.length>0);save({at:new Date().toISOString(),lat,lon,results:result});status(`${result.length} nearby candidates · directory ${d.cached?'cached':'refreshed'}${d.stale?' (stale cache)':''} · ${routed.length?'road estimates available':'routing unavailable'}`)}catch(e){let m=e.message||'Lookup failed';if(e.code===1)m='Location permission denied. Allow location access for this site.';if(e.code===2||e.code===3)m='Could not obtain a reliable GPS fix. Retry outdoors.';error(m);status('Lookup incomplete. Do not use as sole destination source.')}finally{$('findBtn').disabled=false;$('findBtn').textContent='Find emergency departments'}}
$('findBtn').onclick=()=>run();$('historyToggle').onclick=()=>{$('history').classList.toggle('hidden');historyRender()};$('clearHistory').onclick=()=>{if(confirm('Delete lookup history from this iPhone?')){localStorage.removeItem(HISTORY_KEY);historyRender()}};historyRender();const q=new URLSearchParams(location.search);if(q.get('auto')==='1'){const lat=Number(q.get('lat')),lon=Number(q.get('lon'));if(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180)setTimeout(()=>run({lat,lon}),150)}
