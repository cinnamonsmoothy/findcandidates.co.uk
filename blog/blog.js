import DOMPurify from './purify.es.mjs';
const main=document.getElementById('main');
const slug=new URL(location.href).searchParams.get('article');
let config;
const clean=html=>DOMPurify.sanitize(html,{ALLOWED_TAGS:['p','h2','h3','h4','strong','em','s','ul','ol','li','blockquote','a','br','hr','img','code','pre'],ALLOWED_ATTR:['href','src','alt','title','rel'],ALLOW_DATA_ATTR:false});
const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=value;if(cls)el.className=cls;return el;};
const safeImage=url=>{try{const u=new URL(url);return u.protocol==='https:'?u.href:'';}catch{return'';}};
const fields=obj=>Object.fromEntries(Object.entries(obj||{}).map(([key,value])=>[key,value.stringValue??value.integerValue??'']));
function date(value){const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});}
function error(message){const box=text('div','', 'empty-state');box.append(text('h3',message),text('p','Please try again shortly.'));if(slug){main.replaceChildren(box);box.style.margin='160px 24px 80px';}else document.getElementById('articles').replaceChildren(box);}
async function api(path,options={}){const url='https://firestore.googleapis.com/v1/projects/'+config.projectId+'/databases/(default)/documents/'+path+'?key='+encodeURIComponent(config.apiKey);const res=await fetch(url,{...options,signal:AbortSignal.timeout(10000)});if(!res.ok)throw new Error(res.status===404?'not-found':'unavailable');return res.json();}
const readingMinutes=html=>{const doc=new DOMParser().parseFromString(clean(html||''),'text/html');return Math.max(1,Math.ceil((doc.body.textContent.trim().match(/\S+/g)||[]).length/200));};
function card(post){
  const article=text('article','','article-card');
  const link=text('a','');link.href='./?article='+encodeURIComponent(post.slug);
  const media=text('div','','card-media');
  const fallback=text('span','findcandidates.','card-image-fallback');fallback.setAttribute('aria-hidden','true');media.append(fallback);
  const src=safeImage(post.cover);
  if(src){const image=document.createElement('img');image.src=src;image.alt=post.coverAlt||'';image.className='card-cover';image.loading='lazy';image.decoding='async';image.width=720;image.height=450;image.addEventListener('error',()=>image.remove(),{once:true});media.append(image);}
  const content=text('div','','card-content');
  content.append(text('h2',post.title));
  if(post.excerpt?.trim())content.append(text('p',post.excerpt));
  link.append(media,content);
  const published=text('time',date(post.publishedAt),'article-date');published.dateTime=post.publishedAt;
  const meta=text('div','','card-meta');meta.append(published,text('span',readingMinutes(post.html)+' mins read','reading-time'));content.append(meta);
  article.append(link);return article;
}
async function listing(){
  const result=await api('published/'+config.siteId+':runQuery',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({structuredQuery:{from:[{collectionId:'posts'}],orderBy:[{field:{fieldPath:'publishedAt'},direction:'DESCENDING'}],limit:100}})});
  const posts=result.filter(row=>row.document).map(row=>fields(row.document.fields));
  const grid=document.getElementById('articles');grid.replaceChildren();
  if(!posts.length){const empty=text('div','','empty-state');empty.append(text('h3','No articles published yet.'),text('p','Check back soon.'));grid.append(empty);return;}
  let displayed=0;const button=document.getElementById('load-more');function more(){posts.slice(displayed,displayed+9).forEach(p=>grid.append(card(p)));displayed+=9;button.hidden=displayed>=posts.length;}button.addEventListener('click',more);more();
}
async function detail(){
  if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)||slug.length>100)throw new Error('not-found');
  const post=fields((await api('published/'+config.siteId+'/posts/'+encodeURIComponent(slug))).fields);
  document.title=(post.seoTitle||post.title)+' | Find Candidates';
  document.querySelector('meta[name=description]').content=post.seoDescription||post.excerpt;
  document.querySelector('link[rel=canonical]').href='https://findcandidates.co.uk/blog/?article='+encodeURIComponent(post.slug);
  const article=document.createElement('article');article.className='article-page';const back=text('a','← All insights','back-link');back.href='./';article.append(back,text('h1',post.title));
  const meta=text('div','','article-meta');meta.append(text('time',date(post.publishedAt)));if(post.author)meta.append(text('span',post.author));article.append(meta);
  const src=safeImage(post.cover);if(src){const img=document.createElement('img');img.src=src;img.alt=post.coverAlt||'';img.className='article-cover';article.append(img);}
  const body=document.createElement('div');body.className='article-body';body.innerHTML=clean(post.html);body.querySelectorAll('a').forEach(a=>{a.rel='noopener noreferrer';});body.querySelectorAll('img').forEach(img=>{if(!safeImage(img.src))img.remove();else img.loading='lazy';});article.append(body);
  const end=text('div','','article-end');end.append(text('span','A fresh perspective, from Find Candidates.'));const all=text('a','More recruitment insights ↗');all.href='./';end.append(all);article.append(end);main.replaceChildren(article);
  const schema=document.createElement('script');schema.type='application/ld+json';schema.textContent=JSON.stringify({'@context':'https://schema.org','@type':'BlogPosting',headline:post.title,datePublished:post.publishedAt,dateModified:post.updatedAt,author:{'@type':'Person',name:post.author||'Find Candidates'},publisher:{'@type':'Organization',name:'Find Candidates'},...(src?{image:src}:{}),mainEntityOfPage:location.href});document.head.append(schema);
}
try{const res=await fetch('./sitehoney.json',{signal:AbortSignal.timeout(8000)});if(!res.ok)throw new Error('configuration');config=await res.json();if(slug)await detail();else await listing();}catch(err){error(err.message==='not-found'?'This article is no longer available.':'Our journal is taking a short break.');}
