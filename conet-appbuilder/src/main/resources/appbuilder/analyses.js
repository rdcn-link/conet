(()=>{'use strict';
const A=ConetAppBuilder,$=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const date=v=>v?new Date(v).toLocaleString('zh-CN'):'—',states={queued:'排队中',running:'执行中',succeeded:'已完成',failed:'失败',cancelled:'已取消',expired:'已超时',interrupted:'已中断'};
const path=location.pathname.split('/').filter(Boolean),app=path[1],runId=path[2],recordUrl=(a,r)=>'/analyses/'+encodeURIComponent(a)+'/'+encodeURIComponent(r);
if(app&&runId&&new URLSearchParams(location.search).get('view')==='execution'){
 const endpoint='/apps/'+encodeURIComponent(app)+'/api/jobs/'+encodeURIComponent(runId);
 ConetExecutionFlow.open(endpoint,'执行拓扑',()=>location.replace(recordUrl(app,runId)));
 return;
}
let records=[],shown=20,generation=0;const publisher=ConetProductPublishing.attach({onPublished:()=>load()});
function error(e){$('record-error').textContent=e.message;$('record-error').hidden=false}
function link(text,href){const a=el('a',text);a.href=href;return a}
function badge(state){return el('span',states[state]||state,'analysis-state state-'+state)}
function fact(host,name,value){const box=el('div',undefined,'record-fact');box.append(el('small',name));const text=el('div');if(value instanceof Node)text.append(value);else if(value&&typeof value==='object'){const details=el('details',undefined,'record-object');details.append(el('summary',value.type?'查看 '+value.type+' 范围':Array.isArray(value)?'查看 '+value.length+' 项取值':'查看详细取值'),el('pre',JSON.stringify(value,null,2)));text.append(details)}else text.textContent=value==null||value===''?'—':String(value);box.append(text);host.append(box)}
function publicationCard(meta,href){
 const card=el('div',undefined,'record-published');
 card.append(el('strong','已发布为 DACP 数据集'),el('p','发布时间：'+date(meta.published_at)),
  el('code',meta.dataset_uri),link('浏览数据集与分析产品 →',href));
 return card;
}
function renderRun(r){
 const card=el('article',undefined,'record-card'),info=el('div'),actions=el('div',undefined,'record-actions');
 const heading=el('h3');
 heading.append(link(date(r.created_at),recordUrl(r.app_id,r.id)));
 info.append(heading,el('p','分析编号 '+r.id));
 if(r.error)info.append(el('p',r.error,'record-failure'));
 actions.append(badge(r.state),link('查看记录 →',recordUrl(r.app_id,r.id)));
 const publications=r.publications||[];
 if(!publications.length&&r.state==='succeeded'){
  const publish=el('button','发布为 DACP 数据集','primary');
  publish.onclick=()=>publisher.open(r,'/apps/'+encodeURIComponent(r.app_id)).catch(error);
  actions.append(publish);
 }
 card.append(info,actions);
 if(publications.length){
  const panel=el('div',undefined,'record-publications');
  panel.append(...publications.map(meta=>publicationCard(meta,meta.url)));
  card.append(panel);
 }
 return card;
}
function renderList(){
 const host=$('record-cards');
 host.replaceChildren();
 const appFilter=$('filter-app').value,state=$('filter-state').value,publication=$('filter-publication').value;
 const filtered=records.filter(r=>(!appFilter||r.app_id===appFilter)&&(!state||r.state===state)&&
  (!publication||Boolean(r.publications?.length)===(publication==='published')));
 $('record-count').textContent='共 '+filtered.length+' 条记录';
 if(!filtered.length)host.append(el('div','暂无符合条件的分析记录。','record-empty'));
 const groups=new Map(),counts=new Map();
 for(const [index,run] of filtered.entries()){
  counts.set(run.app_id,(counts.get(run.app_id)||0)+1);
  if(index<shown){
   if(!groups.has(run.app_id))groups.set(run.app_id,[]);
   groups.get(run.app_id).push(run);
  }
 }
 for(const [appId,runs] of groups){
  const first=runs[0],group=el('details',undefined,'record-group'),title=el('summary'),context=el('p',undefined,'record-context');
  group.open=true;
  title.append(el('strong',first.app_title||appId),el('small',counts.get(appId)+' 条记录'));
  if(first.app_description)context.append(first.app_description+' · ');
  context.append(link('打开应用 →',first.app_url||'/apps/'+encodeURIComponent(appId)+'/'));
  group.append(title,context,...runs.map(renderRun));
  host.append(group);
 }
 if(shown<filtered.length){
  const more=el('button','加载更多');
  more.onclick=()=>{shown+=20;renderList()};
  host.append(more);
 }
}
async function load(){const g=++generation;$('refresh-records').disabled=true;$('record-error').hidden=true;try{
 if(!app||!runId){records=await A.request('/api/analyses');if(g!==generation)return;const selected=$('filter-app').value||new URLSearchParams(location.search).get('app')||'';const select=$('filter-app');select.replaceChildren(new Option('全部应用',''));for(const [id,title]of new Map(records.map(r=>[r.app_id,r.app_title||r.app_id])))select.add(new Option(title,id));if(selected&&!Array.from(select.options).some(o=>o.value===selected))select.add(new Option(selected,selected));select.value=selected;renderList();return}
 $('record-list').hidden=true;$('record-detail').hidden=true;$('all-records').hidden=false;const base='/apps/'+encodeURIComponent(app),endpoint=base+'/api/jobs/'+encodeURIComponent(runId);
 const run=await A.request(endpoint);if(g!==generation)return;const definition=run.definition||{},title=definition.title||app,robotWorkflow=/^robot-[a-f0-9]{32}$/.test(app);
 $('page-title').textContent=title+' · 分析记录';document.title='CoNet · '+title+' · 分析记录';$('page-description').textContent='保存的分析条件、执行过程与结果';$('run-state').replaceWith(Object.assign(badge(run.state),{id:'run-state'}));
 const facts=$('run-facts');facts.replaceChildren();fact(facts,'分析 App',link(title,base+'/'));fact(facts,'分析编号',run.id);fact(facts,'提交时间',date(run.created_at));fact(facts,'开始时间',date(run.started_at));fact(facts,'结束时间',date(run.finished_at));fact(facts,'Union Job',run.job_id);
 $('run-error').hidden=!run.error;$('run-error').textContent=run.error?'失败原因：'+run.error:'';
 const actions=$('run-actions');actions.replaceChildren(link('打开应用',base+'/'));const topology=el('button','查看执行拓扑','execution-flow-link');topology.type='button';topology.onclick=()=>location.assign(recordUrl(app,runId)+'?view=execution');actions.append(topology);if(['queued','running'].includes(run.state)){const cancel=el('button','取消分析');cancel.onclick=async()=>{cancel.disabled=true;try{await A.request(endpoint+'/cancel',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});await load()}catch(e){error(e);cancel.disabled=false}};actions.append(cancel)}
 const inputs=$('run-inputs');inputs.replaceChildren();for(const field of definition.inputs||[]){const v=run[field.name];fact(inputs,field.label||field.name,v&&typeof v==='object'&&v.uri?v.uri:v)}if(!definition.inputs?.length)fact(inputs,'实际变量',run.variables||{});
 const retention=$('run-retention');retention.replaceChildren();if(!robotWorkflow)ConetInputHistory.render(retention,{...run,app_id:app},{base,onRerun:r=>location.href=recordUrl(app,r.id),onChanged:load,onError:error});
 A.clearViews($('run-views'));$('run-downloads').replaceChildren();$('run-results').hidden=run.state!=='succeeded';if(run.state==='succeeded'){A.renderViews($('run-views'),{result:definition.result||{views:[]}},run.result||{});for(const [id,url]of Object.entries(run.artifacts||{})){const a=link((definition.result?.artifacts||[]).find(f=>f.id===id)?.label||({metadata:'成果元数据',report:'分析说明',analysis:'分析结果',variables:'输入变量'})[id]||id,url);a.download='';$('run-downloads').append(a)}}
 const pub=$('publication-list');pub.replaceChildren();$('publish-run').hidden=true;try{const products=await A.request('/api/products');if(g!==generation)return;const published=products.filter(p=>p.application?.id===app&&p.run_id===runId);for(const p of published)pub.append(publicationCard(p,'/products/'+encodeURIComponent(p.product_id)+'/'));if(!published.length)pub.append(el('p',run.state==='succeeded'?'尚未发布为数据产品。':'尚无可发布的成功分析结果。'));if(run.state==='succeeded'&&!robotWorkflow){$('publish-run').hidden=false;$('publish-run').onclick=()=>publisher.open(run,base).catch(error)}}catch(e){pub.append(el('p','发布信息暂不可用：'+e.message))}
 $('record-detail').hidden=false;ConetAnalysisProcess.render($('run-process'),{appId:app,runId,executionNodes:Object.values(run.usage?.node_events||{})}).catch(error);
 }catch(e){error(e)}finally{if(g===generation)$('refresh-records').disabled=false}}
for(const id of ['filter-app','filter-state','filter-publication'])$(id).onchange=()=>{shown=20;renderList()};$('refresh-records').onclick=load;load();
})();
