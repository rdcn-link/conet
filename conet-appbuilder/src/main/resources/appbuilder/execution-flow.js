(() => {
'use strict';

const labels = {
 queued:'排队中', waiting_resources:'等待资源', not_dispatched:'待下发', preparing:'准备中',
 prepared:'准备完成', waiting:'等待执行', skipped:'复用或跳过', running:'执行中', ready_to_commit:'等待提交', committing:'提交中',
 succeeded:'已完成', cancelled:'已取消', failed:'失败', expired:'超时', interrupted:'已中断', unknown:'未上报'
};
const terminal = new Set(['succeeded','failed','cancelled','expired','interrupted']);
const stages = [
 ['queued','等待调度'], ['parsing','解析脚本'], ['binding','绑定输入'], ['planning','生成物理计划'],
 ['resources','检查节点资源'], ['dispatching','下达子任务'], ['preparing','准备环境'],
 ['running','执行与传输'], ['results','保存成果']
];
const activities = {
 queued:['等待调度','任务已进入 CoNet 分析队列'],
 admission:['正在检查执行条件','CoNet 正在检查本次运行所需的存储空间'],
 parsing:['正在解析 Job 脚本','CoNet 正在读取 Job YAML，并校验流程定义'],
 binding:['正在绑定输入和 Job 变量','解析数据来源，填充本次运行的参数并校验任务'],
 planning:['正在请求生成物理计划','等待 Union 完成节点分配和物理规划'],
 resources:['正在检查节点资源','物理计划已生成，等待参与节点满足执行条件'],
 dispatching:['正在下达子任务','节点收到子任务后即可开始准备，各节点的进度见下方拓扑'],
 preparing:['正在准备执行环境','各节点正在准备算子及其运行环境'],
 running:['正在执行与传输','节点执行步骤，图中动态显示有新增载荷的跨节点链路'],
 committing:['正在提交节点结果','Union 正在确认本次执行的结果提交状态'],
 results:['正在保存分析成果','CoNet 正在生成预览、可下载文件和成果元数据']
};
const replayActivities={
 script:['parsing','解析 Job 脚本'],planning:['planning','生成物理计划'],
 plan:['planning','查看物理计划 DAG'],resources:['resources','检查节点资源'],
 dispatch:['dispatching','下达子任务'],placement:['preparing','准备节点环境'],
 transfer:['running','执行与传输数据']
};
const el = (tag, text, css) => {
 const node = document.createElement(tag);
 if (text != null) node.textContent = text;
 if (css) node.className = css;
 return node;
};
const button = (text, onClick, css) => {
 const node = el('button', text, css);
 node.type = 'button';
 node.onclick = onClick;
 return node;
};
const display = (state) => labels[state] || state || '未上报';
const duration = (ms) => Number.isFinite(ms) && ms >= 0 ? (ms / 1000).toFixed(1) + ' 秒' : '';
function bytes(value) {
 if (!Number.isFinite(value)) return '未采样';
 const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
 let n = value, i = 0;
 while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
 return (i === 0 ? String(n) : n.toFixed(1)) + ' ' + units[i];
}
let dialog, generation = 0, timer;

function open(endpoint, title, onClose = () => {}) {
 if (dialog?.open) dialog.close();
 const version = ++generation;
 const opened = el('dialog', null, 'execution-flow');
 dialog = opened;
 opened.setAttribute('aria-labelledby','execution-flow-title');
 const heading = el('h2', title || '执行拓扑');
 heading.id = 'execution-flow-title';
 const bar = el('header', null, 'flow-header');
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let closing=false,dialogMotion;
 const close = button('关闭', closeDialog);
 function closeDialog(){
  if(closing||!opened.open)return;
  closing=true;
  if(reducedMotion.matches){opened.close();return;}
  dialogMotion?.cancel();
  opened.dataset.closing='true';
  dialogMotion=opened.animate([
   {opacity:1,transform:'translateY(0) scale(1)'},
   {opacity:0,transform:'translateY(20px) scale(.96)'}
  ],{duration:260,easing:'cubic-bezier(.55,.06,.68,.53)',fill:'forwards'});
  dialogMotion.onfinish=()=>{if(opened.open)opened.close();};
 }
 opened.addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
 const plan = el('a','物理计划 ↗');
 plan.hidden = true;
 plan.target = '_blank';
 plan.rel = 'noopener';
 const controls = el('div',null,'flow-controls');
 controls.append(plan,close);
 bar.append(heading,controls);
 const headline = el('div',null,'flow-headline');
 headline.setAttribute('role','status');
 const indicator = el('span',null,'flow-indicator');
 indicator.setAttribute('aria-hidden','true');
 const activityText = el('div',null,'flow-activity');
 const activityLabel = el('span','当前进度','flow-activity-label');
 const activityTitle = el('strong','正在读取任务状态…','flow-activity-title');
 const note = el('p',null,'flow-note');
 activityText.append(activityLabel,activityTitle,note);
 headline.append(indicator,activityText);
 const runInfo = el('div',null,'flow-run-info');
 const elapsed = el('span',null,'flow-elapsed');
 const retry = el('span',null,'flow-retry');
 runInfo.append(elapsed,retry);
 const phases = el('ol', null, 'flow-phases');
 phases.setAttribute('aria-label','任务阶段');
 const overview = el('div', null, 'flow-summary');
 overview.hidden=true;
 const chartHost = el('div', null, 'flow-chart');
 chartHost.hidden=true;
 const empty = el('div',null,'flow-empty');
 empty.hidden=true;
 const scene=el('div',null,'flow-waiting-scene');
 const origin=el('div',null,'flow-waiting-point');
 origin.append(el('strong','CoNet'),el('span','任务与输入'));
 const connector=el('span',null,'flow-waiting-connector');
 connector.setAttribute('aria-hidden','true');
 const target=el('div',null,'flow-waiting-point');
 const targetName=el('strong'),targetRole=el('span');
 target.append(targetName,targetRole);
 scene.append(origin,connector,target);
 const waitingMessage=el('p',null,'flow-waiting-message');
 const unplaced=el('div',null,'flow-unplaced');
 empty.append(scene,waitingMessage,unplaced);
 const legend = el('div',null,'flow-legend');
 legend.hidden=true;
 for (const [kind,label] of [['dispatch','任务下达'],['artifact','算子分发路径'],['data','数据与结果流']]) {
  const item=el('span');item.append(el('i',null,kind),document.createTextNode(label));legend.append(item);
 }
 legend.append(el('small','点击节点或连线标签查看明细'));
 const detail = el('div',null,'flow-detail');
 detail.hidden=true;
 const board = el('section',null,'flow-board');
 board.setAttribute('aria-label','执行节点与链路');
 const status = el('div',null,'flow-status');
 status.append(headline,runInfo);
 const transport=el('div',null,'flow-playback');
 const stage=el('div',null,'flow-stage');
 stage.tabIndex=-1;
 const background=el('div',null,'flow-stage-background');
 background.append(chartHost,empty);
 stage.append(background);
 board.append(status,phases,transport,overview,stage,legend);
 opened.append(bar,board,detail);
 opened.addEventListener('close',() => {
  dialogMotion?.cancel();
  if (version === generation) { generation++; clearTimeout(timer); dialog = undefined; }
  scenes.close();
  topology.close();
  opened.remove();
  onClose();
 },{once:true});
 document.body.append(opened);
 opened.showModal();
 if(!reducedMotion.matches)dialogMotion=opened.animate([
  {opacity:0,transform:'translateY(24px)'},
  {opacity:1,transform:'translateY(0)'}
 ],{duration:350,easing:'cubic-bezier(.18,.72,.23,1)'});

 let selected, current, attempt, replayChapter, replayPlaying, summarySignature, stale = false;
 const samples = new Map();
 const dispatchReceipts=new Map();
 const topology = ConetExecutionTopology.mount(chartHost,key => {selected=key;renderGraph()});
 const scenes=ConetExecutionScenes.mount(stage,background,transport,endpoint,bytes,(chapter,playing)=>{
  replayChapter=chapter;
  replayPlaying=playing;
  if(current)renderStages(current);
  renderGraph();
 });
 function setText(element,value) {
  if(element.textContent!==value)element.textContent=value;
 }
 function renderStages(p) {
  const completed=p.state==='succeeded';
  const ended=terminal.has(p.state);
  const local=p.execution_target==='local';
  const activity=p.activity;
  const participating=(p.nodes||[]).filter(needsPreparation);
  const ready=activity==='preparing'&&participating.length&&participating.every(node=>node.prepared&&!node.stale);
  const replay=replayActivities[replayChapter];
  const [title,description]=ready?
   ['节点准备完成','所有参与节点已就绪，等待 Union 发出执行指令']:
   local&&activity==='planning'?
   ['正在准备本地执行','本地引擎正在检查算子与输入数据']:
   activities[activity]||[display(p.state),''];
  headline.dataset.state=replay?(replayPlaying?'active':'waiting'):stale?'stale':ended?p.state:activity==='queued'?'waiting':'active';
  setText(activityLabel,replayChapter?'历史回放':ended?'执行结果':'当前进度');
  setText(activityTitle,replay?replay[1]:completed?'分析已完成':ended?display(p.state):title);
  setText(note,replay?'本次运行记录 · '+(replayPlaying?'播放中':'已暂停'):stale?'状态连接暂时中断，显示最近一次收到的状态。':
   p.error||(completed?'分析成果已保存':ended?'最后记录阶段 · '+title:description));

  const start=Date.parse(p.created_at);
  const finish=Date.parse(p.finished_at);
  const total=Number.isFinite(start)&&(!ended||Number.isFinite(finish))?
   duration((ended?finish:Date.now())-start):'';
  setText(elapsed,total?'耗时 '+total:'');
  elapsed.hidden=!total;
  setText(retry,p.retry_count>0?'第 '+(p.retry_count+1)+' 次尝试':'');
  retry.hidden=!(p.retry_count>0);
  runInfo.hidden=elapsed.hidden&&retry.hidden;

  const difference=(from,to)=>{
   const a=Date.parse(from),b=Date.parse(to);
   return Number.isFinite(a)&&Number.isFinite(b)?duration(b-a):'';
  };
  const metrics={
   queued:difference(p.created_at,p.admitted_at),
   parsing:difference(p.script_parsing_at,p.input_binding_at),
   binding:difference(p.input_binding_at,p.submission_started_at),
   planning:difference(p.submission_started_at,p.started_at),
   preparing:duration(p.preparation_duration_ms),
   running:duration(p.execution_duration_ms),
   results:difference(p.result_processing_at,p.finished_at)
  };
  const visibleStages=local?stages.filter(([key])=>!['resources','dispatching','preparing'].includes(key)):stages;
  const activeKey=replay?.[0]||({admission:'queued',committing:'running'})[activity]||activity;
  const index=visibleStages.findIndex(([key])=>key===activeKey);
  phases.style.setProperty('--phase-count',visibleStages.length);
  phases.replaceChildren(...visibleStages.map(([key,label],i)=>{
   const item=el('li');
   item.append(el('span','', 'flow-phase-mark'),el('span',local&&key==='planning'?'准备本地执行':label));
   item.firstChild.setAttribute('aria-hidden','true');
   if(i<index||completed&&!replay)item.dataset.state='done';
   if(i===index&&(!completed||replay)){
    item.dataset.state=replay?'active':ended?'failed':stale?'stale':'active';
    item.setAttribute('aria-current','step');
   }
   if(metrics[key]&&(i<=index||completed)){
    item.append(el('small',metrics[key]));
   }
   return item;
  }));
  plan.hidden=!p.job_id||!p.nodes?.length||local;
  if(!plan.hidden)plan.href='/job-plan?id='+encodeURIComponent(p.job_id);
 }
 function updateSamples(p) {
  const runAttempt = p.attempt_id || p.job_id;
  if (attempt!==runAttempt) { samples.clear(); dispatchReceipts.clear(); attempt=runAttempt; }
  const at = Date.parse(p.updated_at) || Date.now();
  for(const node of p.nodes||[]){
   if(!node.stale&&['accepted','started'].includes(node.dispatch)&&!dispatchReceipts.has(node.id)){
    dispatchReceipts.set(node.id,Date.now());
   }
  }
  for (const edge of p.edges || []) {
   const last = samples.get(edge.id);
   if (!Number.isFinite(edge.bytes)) continue;
   if (!last || edge.bytes < last.count) {
    const age=at-edge.last_activity_ms;
    const changedAt=!edge.stale&&edge.bytes>0&&age>=0&&age<2500 ? Date.now()-age : 0;
    samples.set(edge.id,{count:edge.bytes,at,rate:null,changedAt});
   } else if (at > last.at) {
    const delta=edge.bytes-last.count;
    samples.set(edge.id,{count:edge.bytes,at,rate:delta>0?delta*1000/(at-last.at):null,
     changedAt:delta>0?Date.now():last.changedAt});
   }
  }
 }
 function nodeLabel(id) {
  if (id==='union') return 'Union · 结果接收';
  const node = current.nodes?.find(n => n.id===id);
  return node?.label || node?.address || id;
 }
 function flowState(edge) {
  if (edge.completed) return {text:'传输已结束',active:false,rate:null};
  if (stale || edge.stale) return {text:'采样暂不可用',active:false,rate:null};
  const sample=samples.get(edge.id);
  const active=!terminal.has(current.state) && current.phase==='execution' &&
   sample && Date.now()-sample.changedAt<2800;
  if(active)return {text:'传输中',active:true,rate:sample.rate};
  if(!Number.isFinite(edge.bytes))return {text:'尚未采样',active:false,rate:null};
  return {text:terminal.has(current.state)?display(current.state):'暂无新增数据',active:false,rate:null};
 }
 function memberTitle(node) { return node.label||node.address||node.id; }
 function wasDispatched(node) {return ['accepted','started'].includes(node.dispatch);}
 function needsPreparation(node){
  return wasDispatched(node)||node.prepared||!node.steps?.length||node.steps.some(step=>step.state!=='skipped');
 }
 function dispatchCaption(node) {
  return ({started:'已启动',accepted:'已接收',pending:'待下发',unknown:'未上报'})[node.dispatch]||'未上报';
 }
 function prepCaption(node) {
  if(node.prepared)return '已就绪';
  if(node.state==='failed')return '准备失败';
  if(node.state==='preparing')return terminal.has(current.state)?'末次准备中':'准备中';
  return node.dispatch==='pending'?'待准备':'准备未确认';
 }
 function runCaption(node) {
  if(node.stale)return '状态待刷新';
  if(terminal.has(current.state)&&!terminal.has(node.state)&&node.state!=='unknown')return '末次 '+display(node.state);
  if(node.state==='not_dispatched'||node.state==='preparing'||node.state==='prepared')return '待执行';
  return display(node.state);
 }
 function primaryState(node) {
  if(stale||node.stale)return {text:'状态待刷新',tone:'neutral'};
  if(terminal.has(node.state))return {text:runCaption(node),tone:node.state==='succeeded'?'done':'warning'};
  if(terminal.has(current.state))return {text:runCaption(node),tone:'neutral'};
  if(['running','ready_to_commit','committing'].includes(node.state))return {text:runCaption(node),tone:'running'};
  if(node.prepared)return {text:'已就绪',tone:'ready'};
  if(node.state==='preparing')return {text:'准备中',tone:'preparing'};
  return {text:node.dispatch==='pending'?'待下达':prepCaption(node),tone:'neutral'};
 }
 function nodeCards(nodes) {
  return nodes.map(node=>{
   const steps=node.steps||[];
   const completed=steps.filter(step=>['succeeded','skipped'].includes(step.state)).length;
   const expected=needsPreparation(node),dispatched=wasDispatched(node);
   const activeSteps=terminal.has(current.state)||stale||node.stale?[]:steps.filter(step=>step.state==='running');
   const activeStep=activeSteps[0]?(activeSteps[0].title||activeSteps[0].id):'';
   const delivery=dispatched?'已接收':!expected?'跳过':node.dispatch==='pending'?'待下达':'未确认';
   const preparation=!expected?'跳过':prepCaption(node);
   return {id:node.id,label:memberTitle(node),location:node.location||node.address,
    status:primaryState(node),completed,total:steps.length,
    delivery,preparation,dispatched,prepared:Boolean(node.prepared),
    activeStep:activeStep+(activeSteps.length>1?' 等 '+activeSteps.length+' 步':'')};
  });
 }
 function drawFact(name,value) {
  const row=el('div');
  row.append(el('dt',name),el('dd',value));
  return row;
 }
 const time = value => Number.isFinite(value)&&value>0?new Date(value).toLocaleTimeString('zh-CN',{hour12:false}):'—';
 function renderDetails(information) {
  detail.replaceChildren();
  detail.hidden=!information;
  if(!information)return;
  const info=el('dl');
  info.append(...information.facts.map(([label,value])=>drawFact(label,value)));
  detail.append(el('h3',information.title),info);
  if(information.items?.length){
   const list=el('ul',null,'flow-detail-items');
   for(const [label,status] of information.items){
    const row=el('li');
    row.append(el('span',label),el('strong',status));
    list.append(row);
   }
   detail.append(list);
  }
 }
 function runtimes(node) {
  return [...new Set((node.units||[]).map(unit=>
   [unit.runtime_name||unit.runtime_executor,unit.runtime_version].filter(Boolean).join(' ')
  ).filter(Boolean))].join('、')||'未上报';
 }
 function nodeDetails(node){
  const caption=memberTitle(node);
  return {title:caption,facts:[['位置',node.location||node.address||'未上报'],['节点状态',primaryState(node).text],
   ['准备耗时',duration(node.preparation_duration_ms)||'—'],['执行单元',(node.units||[]).length+' 个已上报'],
   ['接收时间',time(node.accepted_at_ms)],['就绪时间',time(node.prepared_at_ms)],
   ['开始执行',time(node.execution_started_at_ms)],['运行环境',runtimes(node)]],
   items:(node.steps||[]).map(s=>[s.title||s.id,display(s.state)])};
 }
 function groupData(edges) {
  const groups=new Map();
  for(const edge of edges){
   const key=edge.from+'>'+edge.to;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(edge);
  }
  return [...groups].map(([key,members])=>{
   const first=members[0],from=nodeLabel(first.from),to=nodeLabel(first.to);
   const signals=members.map(flowState);
   const active=signals.some(s=>s.active);
   const rates=signals.filter(s=>Number.isFinite(s.rate));
   const counters=members.filter(e=>Number.isFinite(e.bytes));
   const total=counters.length ? counters.reduce((sum,e)=>sum+e.bytes,0) : null;
   const value=bytes(total)+(counters.length>0&&counters.length!==members.length?'（部分）':'');
   const waiting=!terminal.has(current.state)&&['queued','planning','preparation'].includes(current.phase)&&!counters.length;
   const progress=active?'传输中':members.every(e=>e.completed)?'传输已结束':
    terminal.has(current.state)?display(current.state):waiting?'待传输':counters.length?'暂无新增数据':'尚未采样';
   return {kind:'data',id:'data:'+key,from:first.from,to:first.to,active,recordedPayload:total>0,
    dim:stale||!counters.length||members.every(e=>e.stale),
    label:waiting?'待传输':value,title:from+' → '+to,
    facts:[['链路状态',progress],['累计载荷',value],['近期速率',rates.length?bytes(rates.reduce((sum,s)=>sum+s.rate,0))+'/s':'—'],['端口流',members.length+' 条']],
    items:members.map((e,i)=>[e.source_title+':'+e.source_port+' → '+e.target_title+':'+e.target_port,
     bytes(e.bytes)+' · '+signals[i].text])};
  });
 }
 function dispatchLinks(nodes) {
  return nodes.map(node=>({
   kind:'dispatch',id:'dispatch:'+node.id,from:'union',to:node.id,dim:stale||node.stale||['pending','unknown'].includes(node.dispatch),
   acknowledged:wasDispatched(node),
   active:!stale&&!node.stale&&!terminal.has(current.state)&&current.phase==='preparation'&&
    Date.now()-dispatchReceipts.get(node.id)<2400,
   label:dispatchCaption(node),title:'Union → '+memberTitle(node),
   facts:[['下发状态',dispatchCaption(node)],['环境准备',prepCaption(node)],
    ['节点接收时间',time(node.accepted_at_ms)],['执行开始时间',time(node.execution_started_at_ms)]],
   items:(node.steps||[]).map(s=>[s.title||s.id,display(s.state)])
  }));
 }
 function artifactLinks(nodes) {
  return nodes.flatMap(node=>{
   const steps=(node.steps||[]).filter(s=>s.artifact);
   if (!steps.length) return [];
   const names=[...new Set(steps.map(s=>s.operator))];
   const preparing=primaryState(node).tone==='preparing';
   const status=preparing?'preparing':node.prepared?'ready':'';
   return [{kind:'artifact',id:'artifact:'+node.id,from:'repository',to:node.id,status,
    dim:!preparing,label:names.length+' 个算子',
    title:'算子仓库 → '+memberTitle(node),
    facts:[['节点准备',prepCaption(node)],['准备耗时',duration(node.preparation_duration_ms)||'—'],
     ['运行环境',runtimes(node)],['下载／缓存明细','未上报']],
    items:names.map(name=>[name,'已分配'])}];
  });
 }
 function renderSummary(nodes,activeLinks){
  const participants=nodes.filter(needsPreparation);
  const count=participants.length;
  const observedStale=stale||participants.some(node=>node.stale);
  const ended=terminal.has(current.state);
  const specs=[
   ['子任务下达',participants.filter(wasDispatched).length,'dispatching'],
   ['节点准备',participants.filter(node=>node.prepared).length,'preparing']
  ];
  const signature=JSON.stringify([count,observedStale,ended,current.activity,activeLinks,specs]);
  if(summarySignature===signature)return;
  summarySignature=signature;
  const cards=specs.map(([label,confirmed,key])=>{
   const complete=count>0&&confirmed===count;
   const active=!ended&&!observedStale&&!complete&&(current.activity===key||confirmed>0);
   const tile=el('div',null,'flow-milestone');
   tile.dataset.state=complete?'complete':active?'active':ended&&count?'unconfirmed':'pending';
   const mark=el('span',complete?'✓':active?'◉':'○','flow-milestone-mark');
   mark.setAttribute('aria-hidden','true');
   const status=complete?'完成':!count?'无需执行':ended?(current.state==='succeeded'?'未确认':'未完成'):active?'进行中':'等待中';
   const name=el('strong',label+status,'flow-milestone-title');
   const caption=el('small',observedStale?'显示上次确认的数据':key==='dispatching'?'节点已接收 / 应接收':'节点已就绪 / 应就绪');
   const copy=el('div',null,'flow-milestone-copy');
   copy.append(name,caption);
   const number=el('span',confirmed+' / '+count,'flow-milestone-count');
   const meter=el('progress',null,'flow-milestone-meter');
   meter.max=Math.max(1,count);
   meter.value=confirmed;
   meter.setAttribute('aria-label',label+'已确认节点数');
   tile.append(mark,copy,number,meter);
   return tile;
  });
  const traffic=el('span',activeLinks+' 条链路传输中','flow-summary-traffic');
  overview.replaceChildren(...cards,traffic);
 }
 function renderGraph(){
  if(!current)return;
  const nodes=current.nodes||[];
  const data=groupData(current.edges||[]);
  renderSummary(nodes,data.filter(record=>record.active).length);
  const links=[...dispatchLinks(nodes),...artifactLinks(nodes),...data];
  const focusKind=({dispatch:'dispatch',placement:'artifact',transfer:'data'})[replayChapter];
  if(focusKind){
   for(const link of links){
    const focused=link.kind===focusKind && (focusKind!=='data'||link.recordedPayload);
    link.dim=!focused;
    link.replaying=focused&&replayPlaying&&(link.recordedPayload||link.acknowledged);
   }
  }
  const showingGraph=nodes.length>0&&replayChapter!=='planning';
  empty.hidden=showingGraph;
  chartHost.hidden=!showingGraph;
  legend.hidden=!showingGraph;
  overview.hidden=!showingGraph;
  if(!showingGraph)renderWaitingScene();
  const selectedNode=nodes.find(n=>'node:'+n.id===selected);
  const selectedLink=links.find(l=>l.id===selected);
  renderDetails(selectedLink||(selectedNode?nodeDetails(selectedNode):null));
  topology.render(nodeCards(nodes),links,selected);
 }
 function renderWaitingScene() {
  const local=current.execution_target==='local';
  const ended=terminal.has(current.state);
  const action=current.activity;
  const beforeSubmit=['queued','admission','parsing','binding'].includes(action);
  const reviewingPlan=replayChapter==='planning';
  const transmitting=reviewingPlan?replayPlaying:action==='planning'&&!local&&!ended&&!stale;
  connector.dataset.active=String(transmitting);
  setText(targetName,local?'本地引擎':'Union');
  setText(targetRole,local?'本地执行':'物理规划与调度');
  origin.dataset.active=String(!ended&&!stale&&beforeSubmit);
  target.dataset.active=String(reviewingPlan||!ended&&!stale&&!beforeSubmit);
  const message=reviewingPlan?'本次运行记录的规划请求方向':ended?'本次分析没有可显示的节点拓扑':
   local?'此任务由本地引擎执行':beforeSubmit?'节点将在物理计划生成后显示':'正在等待节点布局上报';
  setText(waitingMessage,message);
  unplaced.replaceChildren(...(current.unplaced_steps||[]).map(step=>el('p',step.id+' · '+display(step.state))));
 }
 async function read() {
  try {
   const p=await ConetAppBuilder.request(endpoint+'/progress');
   if (version!==generation || !opened.open) return;
   stale=false;
   current=p;
   updateSamples(p);
   renderStages(p);
   renderGraph();
   scenes.update(p);
   if (!terminal.has(p.state)) timer=setTimeout(read,1100);
  } catch(error) {
   if (version!==generation || !opened.open) return;
   stale=true;
   scenes.disconnected();
   if (current) { renderStages(current); renderGraph(); }
   else{
    headline.dataset.state='stale';
    setText(activityTitle,'任务状态暂不可用');
    setText(note,error.message);
   }
   if (![400,401,403,404,410].includes(error.status)) timer=setTimeout(read,2600);
  }
 }
 read();
}
window.ConetExecutionFlow={open};
})();
