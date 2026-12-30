(()=>{'use strict';
const presets=[
 {theme:'coast',name:'数据青',label:'数据与流动',accent:'#087b6f',deep:'#172a36',soft:'#edf3f1',bg:'#f5f8f7',border:'#dce5e4',background:'/assets/background-coast.svg',cover:'/assets/app-cover.svg',terms:['数据','文件','csv','json','表格','data','file','table']},
 {theme:'forest',name:'山林绿',label:'地形与自然',accent:'#326e51',deep:'#274a3a',soft:'#e9f3ec',bg:'#f4f8f5',border:'#d6e5dc',background:'/assets/background-forest.svg',cover:'/assets/check-dams-cover.svg',terms:['淤地坝','沟道','地形','高程','生态','流域','terrain','forest','dam','ecology']},
 {theme:'indigo',name:'星夜青',label:'天文与观测',accent:'#216c6b',deep:'#24484b',soft:'#e7f2f1',bg:'#f4f8f7',border:'#d6e5e3',background:'/assets/background-indigo.svg',cover:'/assets/observatory-cover.svg',terms:['天文','星表','天区','波段','星系','astronomy','observatory','star','galaxy']},
 {theme:'amber',name:'深海青',label:'灾情与研判',accent:'#136657',deep:'#1f4943',soft:'#e8f3ef',bg:'#f3f8f6',border:'#d6e7e0',background:'/assets/background-amber.svg',cover:'/assets/emergency-cover.svg',terms:['灾情','地震','泥石流','应急','风险','灾害','emergency','disaster','earthquake','risk']},
 {theme:'rose',name:'浅湖青',label:'人群与生活',accent:'#27766c',deep:'#27534d',soft:'#e7f3f0',bg:'#f3f8f7',border:'#d6e7e3',background:'/assets/background-rose.svg',cover:'/assets/app-cover.svg',terms:['健康','人群','人口','医疗','生活','health','population','medical','social']}
];
function recommend(app){const text=[app.title,app.description,...(app.presentation?.tags||[])].join(' ').toLowerCase();const ranked=presets.map((p,i)=>{const matched=p.terms.filter(k=>text.includes(k));let score=matched.length*3;if(app.inputs?.some(f=>f.widget==='cone')&&p.theme==='indigo')score+=4;return{...p,matched,score,index:i}}).sort((a,b)=>b.score-a.score||a.index-b.index);const chosen=ranked[0];return{...chosen,reason:chosen.matched.length?'根据“'+chosen.matched.slice(0,3).join('、')+'”推荐':chosen.score?'根据天区输入组件推荐':'通用数据分析配色与背景'};}
function applyBackground(body,presentation={}){const background=Object.hasOwn(presentation,'background')?presentation.background:presets.find(p=>p.theme===(presentation.theme||'coast'))?.background;if(background){body.style.setProperty('--app-background-image',`url(${JSON.stringify(background)})`);body.dataset.background='true'}else{body.style.removeProperty('--app-background-image');delete body.dataset.background}}
function themeColor(value){
 if(!/^#[0-9a-f]{6}$/i.test(value||''))return '';
 const [red,green,blue]=value.slice(1).match(/../g).map(channel=>parseInt(channel,16)/255);
 const low=Math.min(red,green,blue),high=Math.max(red,green,blue);
 if(high===low)return value;
 // Keep colors already in the teal-to-green range and retain perceived lightness when changing hue.
 const hue=high===blue?240+60*(red-green)/(high-low):high===green?120+60*(blue-red)/(high-low):60*(green-blue)/(high-low);
 if(hue>=148&&hue<=193)return value;
 const relative=`oklch(from ${value} l min(c, 0.14) 177)`;
 if(CSS.supports('color',relative))return relative;
 const lightness=(high+low)/2;
 const saturation=(high-low)/(1-Math.abs(2*lightness-1));
 return `hsl(169 ${saturation*100}% ${lightness*100}%)`;
}
function applyPage(body,presentation={}){
 const preset=presets.find(p=>p.theme===body.dataset.theme)||presets[0];
 for(const key of ['accent','deep','soft','bg','border'])body.style.setProperty('--app-'+key,preset[key]);
 const p=presentation.page||{};
 for(const key of ['layout','hero','surface','density']){
  const attribute='page'+key[0].toUpperCase()+key.slice(1);
  if(p[key])body.dataset[attribute]=p[key];else delete body.dataset[attribute];
 }
 const accent=themeColor(p.accent);
 if(accent)body.style.setProperty('--app-accent',accent);
 if(p.heading&&document.getElementById('hero-title'))document.getElementById('hero-title').textContent=p.heading;
 if(p.intro&&document.getElementById('description'))document.getElementById('description').textContent=p.intro;
 if(p.composition)ConetPageComposition.mount(body,p);
}
window.ConetPresentation={presets,recommend,applyBackground,applyPage,themeColor};
})();
