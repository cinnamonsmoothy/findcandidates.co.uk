import { readFile, writeFile, mkdir, cp, rm, realpath } from 'node:fs/promises';
import { resolve, dirname, relative, sep, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import sanitizeHtml from 'sanitize-html';

export const VERSION = '1.0.0';
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const httpsImage = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
export const clean = html => sanitizeHtml(html, {
  allowedTags: ['p','h2','h3','h4','strong','em','s','ul','ol','li','blockquote','a','br','hr','img','code','pre'],
  allowedAttributes: {a:['href','title','rel'],img:['src','alt','title','loading']},
  allowedSchemes: ['https','http','mailto','tel'], allowProtocolRelative: false,
  transformTags: {a: (tag, attrs) => ({tagName:tag,attribs:{...attrs,rel:'noopener noreferrer'}}),img:(tag,attrs)=>({tagName:tag,attribs:{...attrs,src:httpsImage(attrs.src),loading:'lazy'}})},
  exclusiveFilter: frame => frame.tag === 'img' && !httpsImage(frame.attribs.src),
});
const scriptJson = value => JSON.stringify(value).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
const rawTokens = new Set(['articleHtml','cards','structuredData','coverImage','cardImage']);
export function render(template, values) {
  return template.replace(/\{\{([A-Za-z]+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error('Unknown template token: '+key);
    return rawTokens.has(key) ? values[key] : escape(values[key]);
  });
}
export function validateConfig(c) {
  if (c.version !== 1 || !/^[a-z][a-z0-9-]{4,62}$/.test(c.projectId) || !/^[a-z0-9-]{1,100}$/.test(c.siteId) || !c.apiKey || c.apiKey === 'COPY_FROM_PORTAL') throw new Error('Copy valid connection settings from the portal.');
  const origin=new URL(c.origin);
  if(origin.protocol!=='https:' || origin.origin !== c.origin || origin.username || origin.password) throw new Error('origin must be an HTTPS origin without a trailing slash or path.');
  if(!/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(c.blogPath)) throw new Error('blogPath must be a clean path such as /blog.');
  if(typeof c.siteName !== 'string' || !c.siteName.trim()) throw new Error('siteName is required.');
  return c;
}
const unpack = doc => Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,v.stringValue??v.integerValue??'']));
export async function fetchPosts(c, fetcher=fetch) {
  const posts=[];let last;
  for(let page=0;page<100;page++) {
    const structuredQuery={from:[{collectionId:'posts'}],orderBy:[{field:{fieldPath:'publishedAt'},direction:'DESCENDING'},{field:{fieldPath:'__name__'},direction:'DESCENDING'}],limit:100};
    if(last) structuredQuery.startAt={values:[{stringValue:last.fields.publishedAt.stringValue},{referenceValue:last.name}],before:false};
    let response;
    for(let attempt=0;attempt<3;attempt++) {
      response=await fetcher(`https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/published/${c.siteId}:runQuery?key=${encodeURIComponent(c.apiKey)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({structuredQuery}),signal:AbortSignal.timeout(20000)});
      if(response.ok || (response.status!==429 && response.status<500)) break;
      if(attempt<2) await new Promise(r=>setTimeout(r,1000*(attempt+1)));
    }
    if(!response.ok) throw new Error(`Published content fetch failed (${response.status}). Deployment stopped; previous live site is preserved.`);
    const docs=(await response.json()).filter(row=>row.document).map(row=>row.document);
    posts.push(...docs.map(unpack));
    if(docs.length<100) return posts;
    last=docs.at(-1);
  }
  throw new Error('More than 10,000 articles: extend pagination before deploying.');
}
function validPosts(posts) {
  const seen=new Set();
  for(const p of posts) {
    if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug) || p.slug.length>100 || seen.has(p.slug) || p.status!=='published' || !p.title || !Number.isFinite(Date.parse(p.publishedAt)) || !Number.isFinite(Date.parse(p.updatedAt))) throw new Error('Invalid or duplicate published article. Deployment stopped.');
    seen.add(p.slug);
  }
  return posts.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||b.slug.localeCompare(a.slug));
}
function inside(parent, child) { const rel=relative(parent,child);return rel!==''&&!rel.startsWith('..'+sep)&&rel!=='..'&&!rel.startsWith(sep)&&!resolve(child).startsWith('\\\\'); }
async function assemble(siteDir,outDir,packageDir) {
  if(!inside(process.cwd(),outDir) || inside(outDir,siteDir) || outDir===siteDir) throw new Error('Output must be a separate directory inside the working directory.');
  await rm(outDir,{recursive:true,force:true});await mkdir(outDir,{recursive:true});
  const root=resolve(process.cwd());
  if(siteDir===root) {
    const tracked=execFileSync('git',['-c','safe.directory='+root,'ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
    const packageRel=relative(root,packageDir).split(sep).join('/');
    for(const name of tracked) {
      if(name.startsWith('.')&&!name.startsWith('.well-known/'))continue;
      if(name===packageRel || name.startsWith(packageRel+'/') || name.startsWith('node_modules/') || name.startsWith('blog/') || name.startsWith(relative(root,outDir).split(sep).join('/')+'/'))continue;
      const source=resolve(root,name);
      if(!inside(root,source) || !inside(root,await realpath(source))) throw new Error('Unsafe source file: '+name);
      const target=resolve(outDir,name);await mkdir(dirname(target),{recursive:true});await cp(source,target);
    }
  } else {
    if(!inside(root,siteDir) || !inside(root,await realpath(siteDir)))throw new Error('Site directory must be inside the repository.');
    await cp(siteDir,outDir,{recursive:true,dereference:false});
  }
}
export async function build({config,posts,outDir,packageDir}) {
  const c=validateConfig(config);posts=validPosts(posts);
  const template=await readFile(join(packageDir,'templates','article.html'),'utf8');
  const listing=await readFile(join(packageDir,'templates','listing.html'),'utf8');
  const card=await readFile(join(packageDir,'templates','card.html'),'utf8');
  const blogDir=join(outDir,...c.blogPath.split('/').filter(Boolean));
  // Own only this website's configured blog directory, never the rest of its output.
  if(!inside(outDir,blogDir))throw new Error('Invalid blog output path.');
  await rm(blogDir,{recursive:true,force:true});await mkdir(blogDir,{recursive:true});
  await cp(join(packageDir,'templates','blog.css'),join(blogDir,'blog.css'));
  const common={siteName:c.siteName,origin:c.origin,blogUrl:c.origin+c.blogPath+'/',cssUrl:c.blogPath+'/blog.css',blogDescription:c.description||'News and articles'};
  let cards='';const urls=[];
  for(const p of posts) {
    const url=c.origin+c.blogPath+'/'+p.slug+'/';
    const cover=httpsImage(p.cover);
    const schema={'@context':'https://schema.org','@type':'BlogPosting',headline:p.title,description:p.seoDescription||p.excerpt,datePublished:p.publishedAt,dateModified:p.updatedAt,mainEntityOfPage:url,author:{'@type':'Person',name:p.author||c.siteName},publisher:{'@type':'Organization',name:c.siteName},...(cover?{image:[cover]}:{})};
    const readingText=clean(p.html||'').replace(/<[^>]*>/g,' ').replace(/&[a-zA-Z0-9#]+;/g,' ');
    const readingMinutes=Math.max(1,Math.ceil((readingText.trim().match(/\S+/g)||[]).length/200));
    const cardImage=cover?`<img class="card-cover" src="${escape(cover)}" alt="${escape(p.coverAlt)}" width="720" height="450" loading="lazy" decoding="async">`:'';
    const values={...common,cardImage,readingMinutes,title:p.title,seoTitle:p.seoTitle||p.title,description:p.seoDescription||p.excerpt,excerpt:p.excerpt,canonical:url,articleUrl:url,author:p.author||c.siteName,publishedAt:p.publishedAt,date:new Date(p.publishedAt).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}),articleHtml:clean(p.html),structuredData:scriptJson(schema),coverImage:cover?`<img class="article-cover" src="${escape(cover)}" alt="${escape(p.coverAlt)}" width="1200" height="720">`:'',cover};
    const directory=join(blogDir,p.slug);await mkdir(directory,{recursive:true});await writeFile(join(directory,'index.html'),render(template,values));
    cards+=render(card,values);urls.push({url,lastmod:p.updatedAt});
  }
  await writeFile(join(blogDir,'index.html'),render(listing,{...common,cards:cards||'<div class="empty-state"><h3>No articles published yet</h3><p>Fresh articles will appear here soon</p></div>',canonical:common.blogUrl}));
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+[{url:common.blogUrl},...urls].map(x=>`<url><loc>${escape(x.url)}</loc>${x.lastmod?'<lastmod>'+escape(x.lastmod)+'</lastmod>':''}</url>`).join('')+'</urlset>\n';
  await writeFile(join(blogDir,'sitemap.xml'),xml);
  const versions=posts.map(p=>({id:p.id,slug:p.slug,version:String(p.version),updatedAt:p.updatedAt})).sort((a,b)=>a.slug<b.slug?-1:a.slug>b.slug?1:0);
  await writeFile(join(blogDir,'sitehoney-status.json'),JSON.stringify({integrationVersion:VERSION,siteId:c.siteId,generatedAt:new Date().toISOString(),requestId:process.env.SITEHONEY_REQUEST_ID||'',count:posts.length,digest:createHash('sha256').update(JSON.stringify(versions)).digest('hex')}));
  const robotsPath=join(outDir,'robots.txt');let robots='';try{robots=await readFile(robotsPath,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
  const sitemapLine='Sitemap: '+common.blogUrl+'sitemap.xml';
  if(!robots.includes(sitemapLine))await writeFile(robotsPath,robots.trimEnd()+'\n'+sitemapLine+'\n');
  // GitHub Pages supplies HTTP 404 for missing paths; preserve any existing custom page.
  try{await readFile(join(outDir,'404.html'));}catch(e){if(e.code!=='ENOENT')throw e;await writeFile(join(outDir,'404.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Page not found</title><h1>Page not found</h1><a href="'+escape(c.blogPath)+'/">Browse articles</a></html>');}
  await writeFile(join(outDir,'.nojekyll'),'');
  return {count:posts.length,urls};
}
async function main() {
  const packageDir=dirname(fileURLToPath(import.meta.url));
  const args=process.argv.slice(2);const option=(name,fallback)=>{const index=args.indexOf(name);return index<0?fallback:args[index+1];};
  const outDir=resolve(option('--out','_site')),siteDir=resolve(option('--site','.'));
  const config=validateConfig(JSON.parse(await readFile(join(packageDir,'sitehoney.json'),'utf8')));
  // Fetch everything before touching output. A partial fetch must never delete live articles.
  const posts=await fetchPosts(config);
  await assemble(siteDir,outDir,packageDir);
  const result=await build({config,posts,outDir,packageDir});
  console.log(`SiteHoney ${VERSION}: generated ${result.count} SEO-ready articles in ${config.blogPath}/`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{console.error(error.message);process.exitCode=1;});
