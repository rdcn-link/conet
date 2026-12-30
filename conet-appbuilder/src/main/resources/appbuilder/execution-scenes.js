(() => {
'use strict';

const terminal = new Set(['succeeded','failed','cancelled','expired','interrupted']);
const titles = {
 queue:'任务调度队列', script:'任务脚本', planning:'Union 物理规划', plan:'物理计划 DAG',
 resources:'节点资源检查', dispatch:'子任务下达', placement:'节点环境准备',
 transfer:'数据传输与结果回传', commit:'节点结果提交', saving:'成果生成', outcome:'执行结果'
};
const chapterDuration={script:3900,planning:2400,plan:5200,resources:2300,dispatch:2800,placement:3500,transfer:4300};
const element=(tag,text,css)=>{
 const node=document.createElement(tag);
 if(text)node.textContent=text;
 if(css)node.className=css;
 return node;
};
const button=(text,action)=>{
 const node=element('button',text);
 node.type='button';
 node.onclick=action;
 return node;
};

function mount(stage,background,transport,endpoint,formatBytes,onScene) {
 let snapshot,windowKind='',frame,frameStatus='',timer,enteredAt,acceptingScript=false;
 let liveStage='',chapters=[],chapterIndex=-1,playing=false,finished=false;
 let foreground='',entering,connected=true;
 const windowStack=[];
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const scriptRequest=new AbortController();
 let script;
 const headline=element('strong',null,'flow-chapter-title');
 const chapterNote=element('p',null,'flow-chapter-note');
 const caption=element('div',null,'flow-chapter-caption');
 caption.setAttribute('aria-live','polite');
 caption.append(headline,chapterNote);
 const history=button('播放过程',()=>startReplay());
 const previous=button('上一步',()=>showChapter(chapterIndex-1));
 const toggle=button('暂停',()=>togglePlayback());
 const next=button('下一步',()=>showChapter(chapterIndex+1));
 const exit=button('返回记录',()=>stopReplay());
 exit.className='flow-replay-exit';
 const record=element('a','分析详情 ↗');
 const address=/^\/apps\/([^/]+)\/api\/jobs\/([^/]+)$/.exec(endpoint);
 if(address)record.href='/analyses/'+address[1]+'/'+address[2];
 record.className='flow-chapter-record';
 const replayActions=element('div',null,'flow-replay-actions');
 replayActions.append(previous,toggle,next,record,exit);
 transport.append(history,caption,replayActions);
 transport.hidden=true;
 const monitorTitle=element('h3');
 const monitorFacts=element('p',null,'flow-monitor-facts');
 const monitorHeader=element('div',null,'flow-monitor-header');
 const monitorHeading=element('div');
 monitorHeading.append(monitorTitle,monitorFacts);
 const monitorSignal=element('span',null,'flow-window-signal');
 monitorSignal.setAttribute('aria-hidden','true');
 monitorHeader.append(monitorSignal,monitorHeading);
 background.prepend(monitorHeader);
 const stack=element('div',null,'flow-window-stack');
 stack.setAttribute('aria-label','后层窗口');
 stage.prepend(stack);
 const overlay=element('section',null,'flow-scene-overlay');
 overlay.hidden=true;
 const panel=element('div',null,'flow-scene-window');
 const windowHeader=element('header');
 const windowHeading=element('div');
 const windowTitle=element('h3');
 const windowMeta=element('small',null,'flow-scene-meta');
 const scheduler=element('div',null,'flow-scheduler-facts');
 scheduler.hidden=true;
 windowTitle.id='flow-scene-title';
 panel.setAttribute('aria-labelledby',windowTitle.id);
 const close=button('关闭窗口',()=>skipWindow());
 windowHeading.append(windowTitle,windowMeta);
 windowHeader.append(windowHeading,close);
 const body=element('div',null,'flow-scene-body');
 panel.append(windowHeader,scheduler,body);
 overlay.append(panel);
 stage.append(overlay);
 window.addEventListener('message',onMessage);

 function hasUnionPlan() {
  return snapshot?.execution_target==='union'&&Boolean(snapshot.job_id);
 }
 function renderControls() {
  const replay=chapterIndex>=0;
  transport.hidden=!finished&&!replay;
  transport.dataset.replay=String(replay);
  history.hidden=replay;
  caption.hidden=!replay;
  replayActions.hidden=!replay;
  if(!replay)return;
  const key=chapters[chapterIndex];
  headline.textContent=(chapterIndex+1)+' / '+chapters.length+' · '+titles[key];
  chapterNote.textContent=chapterDescription(key);
  previous.disabled=chapterIndex===0;
  next.disabled=chapterIndex===chapters.length-1;
  record.hidden=key!=='outcome'||!address;
  toggle.textContent=playing?'暂停':next.disabled?'重播':'继续';
 }

 function liveWindow() {
  if(finished)return 'outcome';
  if(snapshot.execution_target==='local'&&snapshot.activity==='planning')return 'placement';
  return ({
   queued:'queue',admission:'queue',parsing:'script',binding:'script',planning:'planning',
   resources:'resources',dispatching:'dispatch',preparing:'placement',
   running:'transfer',committing:'commit',results:'saving'
  })[snapshot.activity]||'placement';
 }
 function monitorDescription(key) {
  if(key==='queue')return '等待 CoNet 分配执行名额';
  if(key==='resources')return 'Union 检查参与节点的执行容量与授权';
  if(key==='dispatch')return chapterDescription('placement');
  if(key==='commit')return '正在确认节点结果';
  if(key==='saving')return '正在生成预览、成果文件和元数据';
  if(key==='placement'){
   const units=(snapshot.nodes||[]).flatMap(node=>node.units||[]);
   const runtimeNames=[...new Set(units.map(unit=>[unit.runtime_name,unit.runtime_version].filter(Boolean).join(' ')).filter(Boolean))];
   return [chapterDescription(key),units.length?units.length+' 个执行单元已上报':'',runtimeNames.join('、')].filter(Boolean).join(' · ');
  }
  if(key==='transfer'&&chapterIndex<0){
   const sampled=(snapshot.edges||[]).filter(edge=>Number.isFinite(edge.bytes));
   return sampled.length?sampled.length+' 条端口流已采样 · '+formatBytes(sampled.reduce((sum,edge)=>sum+edge.bytes,0))+' 累计载荷':'正在等待链路上报载荷';
  }
  return chapterDescription(key);
 }

 function captureWindow() {
  if(!foreground)return null;
  const preview=element('div',null,'flow-window-preview');
  preview.inert=true;
  preview.setAttribute('aria-hidden','true');
  if(windowKind==='script'){
   const source=body.querySelector('.flow-script');
   if(source){
    const excerpt=element('pre',null,'flow-script');
    const lines=source.querySelectorAll('.flow-script-line');
    excerpt.append(...Array.from(lines).slice(0,18).map(row=>row.cloneNode(true)));
    if(!lines.length)excerpt.textContent=source.textContent.split(/\r?\n/).slice(0,18).join('\n');
    preview.append(excerpt);
   }
  }else if(windowKind==='plan'){
   const diagram=frame?.contentDocument?.querySelector('#dag canvas');
   if(diagram?.width&&diagram.height){
    const image=element('canvas');
    image.width=Math.min(780,diagram.width);
    image.height=Math.max(1,Math.round(diagram.height*image.width/diagram.width));
    image.getContext('2d')?.drawImage(diagram,0,0,image.width,image.height);
    preview.append(image);
   }
  }else{
   const chart=background.querySelector('.flow-chart:not([hidden]) .topology-nodes, .flow-empty:not([hidden]) .flow-waiting-scene');
   if(chart)preview.append(chart.cloneNode(true));
  }
  return {
   key:foreground,title:(windowKind?windowTitle:monitorTitle).textContent,
   detail:(windowKind?windowMeta:monitorFacts).textContent,preview
  };
 }

 function renderStack(previous) {
  const next=windowStack.filter(item=>item.key!==foreground&&item.key!==previous?.key);
  if(previous&&previous.key!==foreground)next.push(previous);
  windowStack.splice(0,windowStack.length,...next.slice(-2));
  stage.style.setProperty('--stack-depth',windowStack.length);
  stack.replaceChildren(...windowStack.map(({key,title,detail,preview},index)=>{
   const pane=element('section',null,'flow-window-layer');
   pane.dataset.window=key;
   pane.style.setProperty('--layer-index',index);
   const chrome=element('div',null,'flow-window-layer-heading');
   const chapter=chapterIndex>=0?chapters.indexOf(key):-1;
   const tab=chapter>=0?button(title,()=>showChapter(chapter)):element('span',title);
   tab.className='flow-window-layer-title';
   if(chapter>=0)tab.setAttribute('aria-label','切换到 '+title);
   chrome.append(tab,element('small',detail));
   pane.append(chrome,preview);
   return pane;
  }));
  if(previous&&!reducedMotion.matches){
   stack.lastElementChild?.animate([
    {opacity:.54,translate:'0 10px'},{opacity:1,translate:'0 0'}
   ],{duration:390,easing:'ease-out'});
  }
 }

 function present(key,popup='',previousWindow) {
  const changed=key!==foreground||popup!==windowKind;
  const previous=changed&&foreground?(previousWindow||captureWindow()):null;
  const moving=chapterIndex>=0?playing:!finished&&connected;
  stage.dataset.busy=String(moving);
  stage.dataset.window=key;
  stage.dataset.scene=popup||'topology';
  const underneath=popup?(popup==='plan'?'planning':'queue'):key;
  background.dataset.window=underneath;
  panel.dataset.window=key;
  monitorTitle.textContent=titles[underneath];
  monitorFacts.textContent=monitorDescription(underneath)||'';
  setWindow(popup);
  if(popup==='script'){
   const action=chapterIndex>=0?'解析 Job 脚本':({
    parsing:'正在解析 Job 脚本',binding:'正在绑定输入和 Job 变量'
   })[snapshot.activity];
   windowTitle.textContent=action||titles.script;
  }
  if(!changed)return;
  foreground=key;
  renderStack(previous);
  entering?.cancel();
  if(reducedMotion.matches)return;
  const target=popup?panel:background;
  const offset=popup==='script'?-55:popup==='plan'?62:['placement','saving'].includes(key)?-32:32;
  entering=target.animate(popup?[
   {opacity:0,transform:`translate(${offset}px,50px) scale(.78)`},
   {opacity:1,transform:'translate(0,-10px) scale(1.028)',offset:.73},
   {opacity:1,transform:'none'}
  ]:[
   {opacity:.12,transform:`translate(${offset}px,28px)`,clipPath:'inset(0 7% 14% round 14px)'},
   {opacity:1,transform:'translate(0,-5px)',clipPath:'inset(0 0 0 round 14px)',offset:.78},
   {opacity:1,transform:'none',clipPath:'inset(0 0 0 round 14px)'}
  ],{duration:640,easing:'cubic-bezier(.18,.72,.23,1)'});
 }

 function chapterDescription(key) {
  const nodes=snapshot.nodes||[];
  if(key==='script')return '本次运行保存的 Job YAML';
  if(key==='planning')return '根据数据位置、传输代价和算子需求生成执行计划';
  if(key==='resources')return '检查各参与节点的执行容量';
  if(key==='plan')return 'Union 返回的步骤依赖与节点分配';
  if(key==='dispatch'||key==='placement'){
   const delivered=nodes.filter(n=>['accepted','started'].includes(n.dispatch)).length;
   const ready=nodes.filter(n=>n.prepared).length;
   return delivered+'/'+nodes.length+' 个节点已接收 · '+ready+'/'+nodes.length+' 个已就绪';
  }
  if(key==='transfer'){
   const sampled=(snapshot.edges||[]).filter(edge=>Number.isFinite(edge.bytes)&&edge.bytes>0);
   const returned=sampled.filter(edge=>edge.to==='union').length;
   const total=sampled.reduce((sum,edge)=>sum+edge.bytes,0);
   return (sampled.length-returned)+' 条跨节点端口流 · '+returned+' 条回传端口流 · '+formatBytes(total)+' 已记录 · 流动为示意';
  }
  if(snapshot.state==='succeeded'){
   const steps=nodes.flatMap(node=>node.steps||[]);
   const completed=steps.filter(step=>['succeeded','skipped'].includes(step.state)).length;
   return ['分析已完成，成果已保存',steps.length?completed+'/'+steps.length+' 步已完成':''].filter(Boolean).join(' · ');
  }
  return snapshot.error||({cancelled:'任务已取消',failed:'任务失败',expired:'执行超时',interrupted:'执行已中断'})[snapshot.state];
 }

 function yamlBlock(value) {
  const block=element('pre',null,'flow-script');
  block.tabIndex=0;
  block.setAttribute('aria-label','Job YAML');
  const lines=value.split(/\r?\n/);
  if(lines.length>600){block.textContent=value;return block;}
  const content=element('code');
  for(const line of lines){
   const row=element('span',null,'flow-script-line');
   const key=/^(\s*(?:-\s+)?)([\w.-]+)(\s*:)(.*)$/.exec(line);
   if(key){
    row.append(document.createTextNode(key[1]),element('b',key[2]),document.createTextNode(key[3]+key[4]));
   }else if(/^\s*#/.test(line))row.append(element('i',line));
   else row.textContent=line;
   content.append(row);
  }
  block.append(content);
  return block;
 }
 function showScript() {
  const loading=element('p','正在读取任务脚本…','flow-scene-message');
  body.append(loading);
  script ||= ConetAppBuilder.request(endpoint+'/script',{signal:scriptRequest.signal})
   .then(response=>typeof response.yaml==='string'?response.yaml:null).catch(()=>null);
  script.then(yaml=>{
   if(!body.contains(loading))return;
   if(yaml)windowMeta.textContent='本次提交保存的 YAML · '+yaml.trimEnd().split(/\r?\n/).length+' 行';
   loading.replaceWith(yaml?yamlBlock(yaml):element('p','本次任务脚本暂不可用','flow-scene-message'));
  });
 }
 function showPlan() {
  const message=element('p','正在绘制物理计划…','flow-scene-message flow-frame-message');
  message.setAttribute('role','status');
  frame=element('iframe');
  frame.title='物理计划 DAG';
  frame.src='/job-plan?id='+encodeURIComponent(snapshot.job_id)+'&scene=1';
  body.append(frame,message);
 }
 function setWindow(kind) {
  if(windowKind===kind)return;
  const hadFocus=overlay.contains(document.activeElement);
  windowKind=kind;
  frame=null;
  frameStatus='';
  scheduler.hidden=true;
  scheduler.replaceChildren();
  overlay.hidden=!kind;
  background.inert=Boolean(kind);
  body.replaceChildren();
  if(!kind){
   if(hadFocus)stage.focus({preventScroll:true});
   return;
  }
  overlay.dataset.kind=kind;
  windowTitle.textContent=titles[kind];
  windowMeta.textContent=kind==='script'?'Job YAML':'Union · 节点分组与步骤依赖';
  if(kind==='script')showScript();
  else showPlan();
  if(hadFocus)close.focus({preventScroll:true});
 }
 function notify() {
  onScene(chapterIndex>=0?chapters[chapterIndex]:null,playing);
 }
 function atEnd() {
  return chapterIndex>=chapters.length-1;
 }
 function showChapter(index) {
  if(index<0||index>=chapters.length)return;
  clearTimeout(timer);
  const previousWindow=captureWindow();
  chapterIndex=index;
  const key=chapters[index];
  if(atEnd())playing=false;
  renderControls();
  notify();
  present(key,key==='script'||key==='plan'?key:'',previousWindow);
  if(playing)scheduleReplay();
 }
 function scheduleReplay() {
  const key=chapters[chapterIndex];
  const delay=key==='plan'&&!frameStatus?9500:chapterDuration[key];
  timer=setTimeout(()=>showChapter(chapterIndex+1),delay);
 }
 function startReplay() {
  if(!snapshot)return;
  chapters=['script'];
  if(hasUnionPlan())chapters.push('planning','plan');
  if(snapshot.nodes?.length)chapters.push('resources','dispatch','placement');
  if(snapshot.edges?.some(edge=>edge.bytes>0))chapters.push('transfer');
  chapters.push('outcome');
  foreground='';
  windowStack.length=0;
  playing=true;
  showChapter(0);
  toggle.focus({preventScroll:true});
 }
 function togglePlayback() {
  clearTimeout(timer);
  if(atEnd()){startReplay();return;}
  playing=!playing;
  stage.dataset.busy=String(playing);
  renderControls();
  notify();
  if(playing)scheduleReplay();
 }
 function stopReplay() {
  clearTimeout(timer);
  chapterIndex=-1;
  playing=false;
  liveStage='topology';
  foreground='';
  windowStack.length=0;
  present('outcome');
  renderControls();
  notify();
  history.focus({preventScroll:true});
 }

 function showLiveTopology() {
  clearTimeout(timer);
  liveStage='topology';
  present(liveWindow());
 }
 function advanceLive() {
  if(!snapshot.job_id&&!finished){
   liveStage='awaiting_plan';
   present(liveWindow());
   return;
  }
  if(!hasUnionPlan()){showLiveTopology();return;}
  liveStage='plan';
  present('plan','plan');
  timer=setTimeout(showLiveTopology,9500);
 }
 function update(nextSnapshot) {
  snapshot=nextSnapshot;
  connected=true;
  finished=terminal.has(snapshot.state);
  if(chapterIndex>=0)return;
  renderControls();
  if(finished&&snapshot.state!=='succeeded'){
   showLiveTopology();
   return;
  }
  if(!liveStage){
   if(finished){present('outcome');return;}
   if(['queued','admission'].includes(snapshot.activity)){present('queue');return;}
   liveStage='script';
   enteredAt=performance.now();
  }
  if(liveStage==='awaiting_plan'&&!snapshot.job_id&&!finished)present(liveWindow());
  if(liveStage==='script')present('script','script');
  if(liveStage==='plan')present('plan','plan');
  if(liveStage==='topology')present(liveWindow());
  if(liveStage==='awaiting_plan'&&(snapshot.job_id||finished))advanceLive();
  if(liveStage==='script'&&!acceptingScript&&(snapshot.activity==='planning'||snapshot.job_id||finished)){
   acceptingScript=true;
   timer=setTimeout(advanceLive,Math.max(0,1800-(performance.now()-enteredAt)));
  }
 }
 function skipWindow() {
  if(chapterIndex>=0){showChapter(chapterIndex+1);return;}
  if(windowKind==='script'){clearTimeout(timer);advanceLive();return;}
  showLiveTopology();
 }
 function onMessage(event) {
  if(event.origin!==location.origin||!frame||event.source!==frame.contentWindow)return;
  if(event.data==='close-job-plan'){skipWindow();return;}
  if(event.data?.type!=='conet-plan-scene'||!['ready','error'].includes(event.data.status)||frameStatus)return;
  frameStatus=event.data.status;
  const metrics=event.data.metrics;
  if(frameStatus==='ready'&&metrics){
   const fields=[
    [metrics.costBased?'代价规划':'',''],
    ['候选方案',metrics.candidates],
    ['就近读取',metrics.localSteps,' 步'],
    ['预计跨节点',Number.isFinite(metrics.estimatedBytes)?formatBytes(metrics.estimatedBytes):null]
   ].filter(([label,value])=>label&&value!=null);
   for(const [label,value,suffix=''] of fields){
    const cell=element('span',label);
    if(value!=='')cell.append(element('strong',String(value)+suffix));
    scheduler.append(cell);
   }
   scheduler.hidden=!fields.length;
  }
  const message=body.querySelector('.flow-frame-message');
  if(message)message.hidden=true;
  if(chapterIndex>=0){
   if(playing){clearTimeout(timer);scheduleReplay();}
  }else{
   clearTimeout(timer);
   timer=setTimeout(showLiveTopology,frameStatus==='ready'?4500:3200);
  }
 }

 return {update,disconnected(){
  connected=false;
  if(chapterIndex<0)stage.dataset.busy='false';
 },close(){
  clearTimeout(timer);
  entering?.cancel();
  scriptRequest.abort();
  window.removeEventListener('message',onMessage);
 }};
}
window.ConetExecutionScenes={mount};
})();
