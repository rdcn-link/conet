const $=id=>document.getElementById(id),screen=document.body.classList.contains('screen');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const states={queued:'排队中',running:'执行中',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断',waiting_resources:'等待资源',expired:'已超时'};
const bytes=n=>n==null?'—':n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?(n/1e3).toFixed(1)+' kB':n+' B';
let config,last={};
async function api(url){const r=await fetch(url);if(!r.ok)throw Error('服务暂不可用');const data=await r.json();return url==='/api/appbuilder/apps'?data.filter(a=>a.status==='online'):data}
function executionTime(value){
 if(!value)return '<span>最近执行 · 尚未执行</span>';
 const date=new Date(value);
 if(Number.isNaN(date.getTime()))return '<span>最近执行 · 时间未知</span>';
 return `<span>最近执行 · <time datetime="${esc(value)}">${esc(date.toLocaleString('zh-CN',{hour12:false}))}</time></span>`;
}
function cards(apps){if(!$('case-cards'))return;$('case-cards').innerHTML=apps.map(c=>`<article class="case-card" data-app-id="${esc(c.id)}"><a class="case-card-link" href="${esc(c.url)}"><div class="case-art"><img src="${esc(c.cover_url)}" alt="${esc(c.title)}" loading="lazy"></div><div class="case-body"><div class="tags">${(c.tags||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div><h3>${esc(c.title)}</h3><p>${esc(c.description||'打开应用，设置分析条件并查看结果。')}</p><div class="case-bottom"><div class="case-run-meta"><span>${c.submissions??0} 次分析</span>${executionTime(c.last_execution_at)}</div><b>打开应用 →</b></div></div></a></article>`).join('');$('case-cards').querySelectorAll('[data-app-id]').forEach(card=>ConetRatings.mount(card,'app',card.dataset.appId));$('case-cards').querySelectorAll('img').forEach(image=>image.onerror=()=>{image.onerror=null;image.src='/assets/app-cover.svg'})}
function memberFor(s,index){const values=s.overview?.members||s.topology?.members||[];return values.find(m=>m.center_id===config.centers[index].id)}
function health(m,s){if(!m||!s.available)return['未连接',false];if(m.observed_at_ms&&s.at_ms-m.observed_at_ms>(s.topology?.stale_after_ms||15000))return['状态已过期',false];return m.state==='approved'?['已获准',true]:[({unknown:'未知',unavailable:'不可用',rejected:'已拒绝'})[m.state]||'待确认',false]}
function resources(m){const r=m?.status?.resources||m?.resources||{};const cpu=r.process_cpu_load??r.cpu_load;const used=r.heap_used_bytes??r.heap_used,max=r.heap_max_bytes??r.heap_max;return `CPU ${cpu!=null?(cpu*100).toFixed(0)+'%':'—'}<span>堆内存 ${bytes(used)}${max?' / '+bytes(max):''}</span>`}
function centers(s){$('centers').innerHTML=[...config.centers,...(config.shared_center?[{...config.shared_center,shared:true,datasets:[{title:'文件输入与分析产品'}]}]:[])].map((c,i)=>{const m=c.shared?(s.overview?.members||[]).find(m=>m.url===c.url):memberFor(s,i),[label,good]=health(m,s);return `<article class="center-card"><div class="center-head"><h3>▱ ${esc(c.title)}</h3><span class="health ${good?'good':''}">${good?'●':'○'} ${label}</span></div><div class="center-items">${c.datasets.map(d=>`<div class="dataset">▤ ${esc(d.title)}</div>`).join('')}</div><div class="center-volume">数据量 <strong>${bytes(s.center_volumes?.[c.id]?.data_bytes)}</strong></div><div class="resource"><span>${resources(m)}</span></div></article>`}).join('')}
async function update(){try{const s=await api('/api/snapshot');const stale=!s.at_ms||Date.now()-s.at_ms>15000;if(stale)s.available=false;$('status').textContent=s.available?'Union 已连接 · '+(s.overview?.members?.length??0)+' 个节点':'Union 未连接';$('updated').textContent=s.available?'节点运行状态':'等待节点状态';centers(s);}catch(e){$('status').textContent='连接暂时中断'}setTimeout(update,3000)}
async function overview(){
 const results=await Promise.allSettled([api('/api/snapshot'),api('/api/catalog'),api('/api/appbuilder/apps'),api('/api/appbuilder/statistics')]);
 const [snapshot,catalog,apps,stats]=results.map(r=>r.status==='fulfilled'?r.value:null);
 const fresh=snapshot?.available&&snapshot.at_ms&&Date.now()-snapshot.at_ms<=15000;
 if(fresh){const members=snapshot.overview?.members||snapshot.topology?.members||[];$('stat-nodes').textContent=members.filter(m=>m.state==='approved'&&(!m.observed_at_ms||snapshot.at_ms-m.observed_at_ms<=(snapshot.topology?.stale_after_ms||15000))).length}
 if(catalog)$('stat-datasets').textContent=(catalog.complete?'':'≥ ')+catalog.datasets.length;
 if(apps){$('stat-apps').textContent=apps.length;cards([...apps].sort((a,b)=>(b.submissions||0)-(a.submissions||0)||a.id.localeCompare(b.id)).slice(0,3));if(!apps.length)$('case-cards').textContent='暂无已发布的应用'}else $('case-cards').textContent='应用暂时无法加载，请稍后访问应用服务。';
 if(stats)$('stat-runs').textContent=stats.submissions??'—';
 $('overview-status').textContent=results.some(r=>r.status==='rejected')||!fresh||catalog?.complete===false?'部分服务暂不可用，缺失统计以 — 标示；不完整目录显示已获取数量。':'当前网络概况 · 统计来自已连接服务';
 const products=(catalog?.datasets||[]).filter(d=>d.product).sort((a,b)=>String(b.metadata?.published_at||'').localeCompare(String(a.metadata?.published_at||''))).slice(0,3);
 const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?'':d.toLocaleString('zh-CN',{hour12:false})};
 $('recent-products').innerHTML=products.length?products.map(d=>`<a class="update-row" href="/catalog/?dataset=${encodeURIComponent(d.id)}"><span class="update-icon">◇</span><div><strong>${esc(d.title)}</strong><p>${esc(d.description||'打开数据目录查看成果')}</p>${d.metadata?.published_at?`<small>发布于 ${esc(date(d.metadata.published_at))}</small>`:''}</div><span>↗</span></a>`).join(''):`<p class="muted">${catalog?'暂无已发布的数据成果。完成分析后，可将结果发布为共享数据集。':'数据成果暂时无法加载。'}</p>`;
 const events=[...(apps||[]).filter(a=>a.last_analysis_at).map(a=>({title:a.title,label:'提交分析',at:a.last_analysis_at,url:a.url})),...products.filter(d=>d.metadata?.published_at).map(d=>({title:d.title,label:'成果发布',at:d.metadata.published_at,url:'/catalog/?dataset='+encodeURIComponent(d.id)}))].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,4);
 $('recent-activity').innerHTML=events.length?events.map(e=>`<a class="update-row" href="${esc(e.url)}"><span class="activity-dot"></span><div><small>${esc(e.label)} · ${esc(date(e.at))}</small><strong>${esc(e.title)}</strong></div><span>↗</span></a>`).join(''):`<p class="muted">${apps?'暂无协作记录，选择一个应用开始分析。':'协作动态暂时无法加载。'}</p>`;
}
if($('fullscreen'))$('fullscreen').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()};
(async()=>{if($('overview-status')){await overview();return}if($('apps-status')){try{const apps=await api('/api/appbuilder/apps');cards(apps);$('apps-status').textContent=apps.length?'共 '+apps.length+' 个应用':'暂无已发布的应用'}catch(e){$('apps-status').textContent='应用加载失败，请刷新重试'}return}try{config=await api('/api/config');await update()}catch(e){$('status').textContent='配置加载失败'}})();
