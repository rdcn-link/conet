(() => {
'use strict';

function element(tag, className, text) {
 const node=document.createElement(tag);
 if(className)node.className=className;
 if(text!=null)node.textContent=text;
 return node;
}
const colors={dispatch:'#82abf3',data:'#58b6ff',artifact:'#cca3f4'};
const thickness={dispatch:1.7,data:2.2,artifact:1.7};
const coordinate=(x,y)=>({x,y});

function mount(host,onSelect) {
 const scroll=element('div','topology-scroll'), plane=element('div','topology-plane');
 scroll.tabIndex=0;scroll.setAttribute('aria-label','执行节点拓扑，可水平滚动');
 const canvas=element('canvas','topology-wires');
 canvas.setAttribute('aria-hidden','true');
 const labelLayer=element('div','topology-labels');
 const sources=element('div','topology-sources');
 function source(title,description,kind) {
  const card=element('div','topology-source '+kind);
  card.append(element('strong',null,title),element('small',null,description));
  sources.append(card);
  return card;
 }
 const coordinator=source('Union','任务调度 · 结果接收','dispatch');
 const repository=source('算子仓库','执行节点的算子来源','artifact');
 const nodes=element('div','topology-nodes');
 plane.append(canvas,sources,nodes,labelLayer);
 scroll.append(plane);
 host.append(scroll);

 const cardMap=new Map(),labelMap=new Map();
 let links=[],selected='',nodeList=[],geometry=[],context,frame=0,lastAnimation=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const resize=new ResizeObserver(()=>layout());
 resize.observe(plane);

 function action(key,css) {
  const button=element('button',css);
  button.type='button';
  button.onclick=()=>onSelect(key);
  return button;
 }
 function syncCards(nextNodes) {
  const changed=nextNodes.length!==nodeList.length||nextNodes.some((n,i)=>n.id!==nodeList[i].id);
  if(changed){
   cardMap.clear();
   nodes.replaceChildren();
   for(const node of nextNodes){
    const card=action('node:'+node.id,'topology-card');
    cardMap.set(node.id,card);
    nodes.append(card);
   }
  }
  for(const [index,node] of nextNodes.entries()){
   const card=cardMap.get(node.id);
   card.setAttribute('aria-pressed',String('node:'+node.id===selected));
   const previous=changed?null:nodeList[index];
   if(previous&&previous.status.tone===node.status.tone&&previous.status.text===node.status.text&&
    previous.label===node.label&&previous.location===node.location&&previous.completed===node.completed&&previous.total===node.total&&
    previous.delivery===node.delivery&&previous.preparation===node.preparation&&previous.activeStep===node.activeStep)continue;
   card.dataset.tone=node.status.tone;
   const band=element('span','topology-node-state',node.status.text);
   const heading=element('span','topology-card-title');
   heading.append(element('strong',null,node.label),element('small',null,node.location));
   const milestones=element('span','topology-node-milestones');
   for(const [label,state,complete] of [['下达',node.delivery,node.dispatched],['准备',node.preparation,node.prepared]]){
    const item=element('span','topology-node-milestone');
    item.dataset.complete=String(complete);
    item.append(element('span',null,label),element('strong',null,state));
    milestones.append(item);
   }
   const count=element('span','topology-steps-count',node.completed+'/'+node.total+' 步已完成');
   const progress=element('progress','topology-progress');
   progress.max=Math.max(1,node.total);
   progress.value=node.completed;
   progress.setAttribute('aria-hidden','true');
   card.replaceChildren(band,heading,milestones,count,progress);
   if(node.activeStep)card.append(element('span','topology-live-step','正在执行 '+node.activeStep));
  }
  nodeList=nextNodes;
 }
 function render(nextNodes,nextLinks,nextSelected) {
  selected=nextSelected;
  links=nextLinks;
  syncCards(nextNodes);
  repository.hidden=!links.some(link=>link.kind==='artifact');
  const width=Math.max(510,nextNodes.length*220+80);
  plane.style.minWidth=width+'px';
  nodes.style.gridTemplateColumns='repeat('+Math.max(1,nextNodes.length)+',minmax(0,1fr))';
  const dataLinks=links.filter(link=>link.kind==='data').length;
  plane.style.setProperty('--upper-space',Math.max(124,nextNodes.length*10+52)+'px');
  plane.style.setProperty('--lower-space',(dataLinks?38+dataLinks*27:40)+'px');
  layout();
 }
 function rect(target,base) {
  const r=target.getBoundingClientRect();
  return {x:r.left-base.left+r.width/2,left:r.left-base.left,width:r.width,
   top:r.top-base.top,bottom:r.bottom-base.top};
 }
 function layout() {
  cancelAnimationFrame(frame);
  if(!links.length||!plane.clientWidth){
   geometry=[];labelMap.clear();labelLayer.replaceChildren();clear();return;
  }
  const scale=Math.min(2,devicePixelRatio||1);
  const width=plane.clientWidth,height=plane.clientHeight;
  if(canvas.width!==Math.round(width*scale)||canvas.height!==Math.round(height*scale)){
   canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  }
  context=canvas.getContext('2d');
  if(!context)return;
  context.setTransform(scale,0,0,scale,0,0);
  const base=plane.getBoundingClientRect();
  const origin=rect(coordinator,base);
  const origins={dispatch:origin,artifact:rect(repository,base)};
  const cards=new Map([...cardMap].map(([id,node])=>[id,rect(node,base)]));
  const flowLinks=links.filter(link=>link.kind==='data');
  const firstNodeTop=Math.min(...[...cards.values()].map(r=>r.top));
  const lastNodeBottom=Math.max(...[...cards.values()].map(r=>r.bottom));
  const ports=new Map();
  for(const link of flowLinks){
   for(const id of [link.from,link.to]){
    if(!cards.has(id))continue;
    if(!ports.has(id))ports.set(id,[]);
    ports.get(id).push(link.id);
   }
  }
  const port=(id,link)=>{
   const card=cards.get(id),values=ports.get(id);
   return card.left+card.width*(.15+.7*(values.indexOf(link.id)+1)/(values.length+1));
  };
  geometry=links.flatMap(link=>{
   if(link.kind!=='data'){
    const source=origins[link.kind],card=cards.get(link.to);
    if(!card)return [];
    const dispatch=link.kind==='dispatch';
    const index=nodeList.findIndex(n=>n.id===link.to);
    const offset=index-(nodeList.length-1)/2;
    const start=source.x+offset*Math.min(12,source.width/(nodeList.length+1));
    const end=card.x+card.width*(dispatch?-.21:.21);
    const lane=source.bottom+(firstNodeTop-source.bottom)*(dispatch?.28:.57)+offset*4;
    return [{link,badge:coordinate(end,card.top-19),points:[coordinate(start,source.bottom),
     coordinate(start,lane),coordinate(end,lane),coordinate(end,card.top)]}];
   }
   const from=cards.get(link.from),to=cards.get(link.to);
   if(!from||(!to&&link.to!=='union'))return [];
   const start=port(link.from,link);
   const end=to?port(link.to,link):19;
   const lane=lastNodeBottom+20+flowLinks.indexOf(link)*27;
   const points=[coordinate(start,from.bottom),coordinate(start,lane),coordinate(end,lane)];
   if(to)points.push(coordinate(end,to.bottom));
   else{
    const entrance=(origin.top+origin.bottom)/2;
    points.push(coordinate(end,entrance),coordinate(origin.left,entrance));
   }
   return [{link,badge:coordinate((start+end)/2,lane),points}];
  });
  const currentIds=new Set(geometry.map(({link})=>link.id));
  for(const [id,badge] of labelMap){
   if(!currentIds.has(id)){badge.remove();labelMap.delete(id);}
  }
  for(const {link,badge:position} of geometry){
   let badge=labelMap.get(link.id);
   if(!badge){
    badge=action(link.id,'topology-wire-label '+link.kind);
    labelMap.set(link.id,badge);
    labelLayer.append(badge);
   }
   if(badge.textContent!==link.label)badge.textContent=link.label;
   badge.setAttribute('aria-label',link.title+' · '+link.label);
   badge.setAttribute('aria-pressed',String(link.id===selected));
   badge.dataset.active=String(Boolean(link.active||link.replaying));
   badge.dataset.status=link.status||'';
   badge.style.left=position.x+'px';
   badge.style.top=position.y+'px';
  }
  draw(performance.now());
 }
 function clear() {
  if(!context)return;
  context.clearRect(0,0,plane.clientWidth,plane.clientHeight);
 }
 function draw(time) {
  if(!geometry.length||!context){clear();return;}
  const pending=geometry.some(g=>g.link.active||g.link.replaying)&&!reduced.matches;
  if(pending)frame=requestAnimationFrame(draw);
  if(pending&&time-lastAnimation<24)return;
  lastAnimation=time;
  clear();
  for(const {link,points} of geometry){
   const color=colors[link.kind];
   const ctx=context;
   const width=thickness[link.kind]+(link.id===selected?1:0);
   ctx.globalAlpha=link.dim ? .48 : .88;
   ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=width;
   ctx.lineJoin='round';ctx.lineCap='round';ctx.setLineDash(link.kind==='data'?[]:link.kind==='artifact'?[2,4]:[5,5]);
   ctx.beginPath();
   ctx.moveTo(points[0].x,points[0].y);
   for(const point of points.slice(1))ctx.lineTo(point.x,point.y);
   ctx.stroke();
   ctx.setLineDash([]);
   const end=points.at(-1),before=points.at(-2);
   const angle=Math.atan2(end.y-before.y,end.x-before.x);
   ctx.beginPath();ctx.moveTo(end.x,end.y);
   ctx.lineTo(end.x-8*Math.cos(angle-.45),end.y-8*Math.sin(angle-.45));
   ctx.lineTo(end.x-8*Math.cos(angle+.45),end.y-8*Math.sin(angle+.45));ctx.fill();
   if(link.active||link.replaying){
    const point=pointAlong(points,reduced.matches ? 0.58 : (time%1450)/1450);
    ctx.globalAlpha=1;
    ctx.beginPath();ctx.arc(point.x,point.y,3.5,0,2*Math.PI);ctx.fill();
   }
  }
  context.globalAlpha=1;
 }
 function pointAlong(points,fraction) {
  const segments=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y));
  let position=segments.reduce((a,b)=>a+b,0)*fraction;
  for(let i=0;i<segments.length;i++){
   const length=segments[i];
   if(position<=length&&length>0){
    const a=points[i],b=points[i+1],portion=position/length;
    return coordinate(a.x+(b.x-a.x)*portion,a.y+(b.y-a.y)*portion);
   }
   position-=length;
  }
  return points.at(-1);
 }
 function close() { resize.disconnect();cancelAnimationFrame(frame); }
 return {render,close};
}

window.ConetExecutionTopology={mount};
})();
