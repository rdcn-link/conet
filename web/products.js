(()=>{'use strict';

const $=id=>document.getElementById(id);
let products=[],apps=[];

function element(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!=null)node.textContent=text;
  return node;
}

const safeImage=value=>typeof value==='string'&&(
  /^\/assets\/[a-zA-Z0-9_.-]+$/.test(value)||/^\/appbuilder\/media\/[a-f0-9]+\.(png|jpg)$/.test(value)
)?value:'/assets/app-cover.svg';

function productRow(product,app){
  const row=element('article','product-card');
  const cover=element('div','product-cover');
  const image=element('img');
  image.src=safeImage(app?.cover_url);
  image.alt='';
  image.loading='lazy';
  cover.append(image);

  const info=element('div','product-body');
  const title=element('h2');
  const titleLink=element('a','',product.title);
  titleLink.href='/products/'+encodeURIComponent(product.product_id)+'/';
  title.append(titleLink);
  const description=element('p','product-description',product.description||product.abstract);
  const facts=element('div','product-facts');
  facts.append(
    element('span','',(product.sources?.length||0)+' 项数据来源'),
    element('span','',(product.operators?.length||0)+' 个加工步骤')
  );
  const appName=app?.title||product.application?.id;
  if(appName&&appName!==product.title)facts.append(element('span','',appName));
  if(product.synthetic)facts.append(element('span','synthetic','合成数据 · 演示成果'));
  info.append(title,description,facts);

  const actions=element('div','product-row-actions');
  const publication=element('div','product-publication');
  publication.append(
    element('span','product-badge',product.automation?'✧ 机器人加工 · 已审批':'◈ 人工发布'),
    element('span','',new Date(product.published_at).toLocaleDateString('zh-CN')+' 发布')
  );
  const bottom=element('div','product-bottom');
  const open=element('a','','查看数据产品 →');
  open.href=titleLink.href;
  const copy=element('button','','复制 DACP URI');
  copy.type='button';
  copy.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(product.dataset_uri);
      copy.textContent='已复制';
    }catch{
      copy.textContent='复制失败，请在详情页复制';
    }
  };
  bottom.append(open,copy);
  actions.append(publication,bottom);
  row.append(cover,info,actions);
  return row;
}

function render(){
  const query=$('search').value.trim().toLowerCase();
  const kind=$('origin').value;
  const rows=products.map(product=>({product,app:apps.find(candidate=>candidate.id===product.application?.id)}));
  const found=rows.filter(({product,app})=>
    (!kind||(product.automation?'robot':'manual')===kind)&&
    (!query||[product.title,product.description,product.abstract,app?.title].join(' ').toLowerCase().includes(query))
  );
  $('count').textContent=found.length+' 项产品';
  const grid=$('products');
  if(found.length){
    grid.replaceChildren(...found.map(({product,app})=>productRow(product,app)));
  }else{
    const text=products.length?'没有匹配的数据产品。':'尚无已发布的数据产品。完成应用分析后可发布成果，也可前往产品加工机器人安排加工与审批。';
    grid.replaceChildren(element('div','product-empty',text));
  }
}

async function load(){
  $('refresh').disabled=true;
  $('status').textContent='正在加载数据产品…';
  try{
    const responses=await Promise.all([fetch('/api/products'),fetch('/api/appbuilder/apps')]);
    if(responses.some(response=>!response.ok))throw new Error('无法加载产品信息');
    [products,apps]=await Promise.all(responses.map(response=>response.json()));
    render();
    $('status').textContent='展示人工发布及机器人通过审批的成果；撤回或过期的产品不再展示。';
  }catch(error){
    $('status').textContent=error.message;
  }finally{
    $('refresh').disabled=false;
  }
}

$('search').oninput=render;
$('origin').onchange=render;
$('refresh').onclick=load;
load();
})();
