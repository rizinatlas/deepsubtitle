const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const bad=(message,status=400)=>json({error:message},status);
function videoId(value){try{const u=new URL(value);if(!['https:','http:'].includes(u.protocol))return null;let id=null;if(u.hostname==='youtu.be')id=u.pathname.split('/')[1];else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname))id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];return id&&/^[A-Za-z0-9_-]{11}$/.test(id)?id:null}catch{return null}}
// Verified from yt-dlp metadata; timestamps contain no account or cookie data.
const knownUploadTimes={'7uMblOyQg4I':'2026-11-27T10:08:01.000Z','r3af6RtGfOQ':'2026-11-25T08:00:39.000Z','J_ofBJu1sFg':'2026-10-09T11:29:26.000Z','eZ7BDqhgqyM':'2026-11-01T10:00:08.000Z'};
function normalizeUploadDate(value){const s=String(value||'').trim();if(!s)return null;const day=s.slice(0,10),calendar=new Date(day+'T00:00:00Z');if(Number.isNaN(calendar.valueOf())||calendar.toISOString().slice(0,10)!==day)return null;if(s===day)return s;if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(s))return null;const d=new Date(s);return Number.isNaN(d.valueOf())?null:d.toISOString()}
const categories=['deep','deep_fighter','rizin','rizin_fighter','japan_mma','korea_mma','other_mma'];
const legacyCategory={official:'deep',fighter:'deep_fighter',staff:'japan_mma',other:'japan_mma'};
const legacyVideoCategory={'l2ekIbYPy3o':'korea_mma','ZasZDz3gNBo':'rizin_fighter'};
function normalizeCategory(value,id){return categories.includes(value)?value:(legacyVideoCategory[id]||legacyCategory[value]||'deep')}
async function readMetadata(bucket,id){try{const o=await bucket.get('metadata/'+id+'.json');if(o){const x=await o.json();return {published_at:normalizeUploadDate(x.published_at)||knownUploadTimes[id]||null,category:normalizeCategory(x.category,id),english_key:typeof x.english_key==='string'?x.english_key:null}}}catch{}return {published_at:knownUploadTimes[id]||null,category:normalizeCategory('official',id),english_key:null}}
async function feedUploadDate(channel,id){try{const feed=await fetch('https://www.youtube.com/feeds/videos.xml?channel_id='+channel,{signal:AbortSignal.timeout(5000)});if(feed.ok){const xml=await feed.text();for(const entry of xml.split('<entry>'))if(entry.includes('<yt:videoId>'+id+'</yt:videoId>')){const m=entry.match(/<published>([^<]+)<\/published>/);if(m)return normalizeUploadDate(m[1])}}}catch{}return null}
async function publicUploadDate(id){const deep=await feedUploadDate('UCrzcqokfdjCm0JiqzYJZxeA',id);if(deep)return deep;try{const response=await fetch('https://www.youtube.com/watch?v='+id,{signal:AbortSignal.timeout(7000)});if(!response.ok)return null;const html=await response.text();const channel=html.match(/"externalChannelId"\s*:\s*"(UC[\w-]{22})"/);if(channel){const published=await feedUploadDate(channel[1],id);if(published)return published}const day=html.match(/"(?:uploadDate|publishDate)"\s*:\s*"(\d{4}-\d{2}-\d{2})"/);return day?normalizeUploadDate(day[1]):null}catch{return null}}
async function admin(req,env){if(!env.ADMIN_TOKEN||env.ADMIN_TOKEN.length<10)return false;const provided=req.headers.get('authorization')||'';const encode=new TextEncoder();const a=await crypto.subtle.digest('SHA-256',encode.encode(provided));const b=await crypto.subtle.digest('SHA-256',encode.encode('Bearer '+env.ADMIN_TOKEN));const x=new Uint8Array(a),y=new Uint8Array(b);let difference=0;for(let i=0;i<x.length;i++)difference|=x[i]^y[i];return difference===0}
async function file(value){if(!value||typeof value==='string'||!value.size)return null;if(!value.name.toLowerCase().endsWith('.srt')||value.size>2*1024*1024)throw Error('2MB 이하의 SRT 파일을 선택해 주세요.');try{new TextDecoder('utf-8',{fatal:true}).decode(await value.arrayBuffer())}catch{throw Error('자막을 UTF-8 형식으로 저장해 주세요.')}return value}
export default {async fetch(req,env){const url=new URL(req.url),path=url.pathname;if(!path.startsWith('/api/'))return env.ASSETS.fetch(req);try{
 if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return bad('잘못된 요청입니다.',403);
 if(path==='/api/requests'&&req.method==='GET'){
  const cursor=url.searchParams.get('cursor')||undefined;const listed=await env.BUCKET.list({prefix:'subtitle-requests/',limit:50,...(cursor?{cursor}:{})});
  const records=await Promise.all(listed.objects.map(async object=>{const item=await env.BUCKET.get(object.key);return item?await item.json():null}));
  return json({requests:records.filter(Boolean),cursor:listed.truncated?listed.cursor:null});
 }
 if(path==='/api/requests'&&req.method==='POST'){
  if(Number(req.headers.get('content-length')||0)>4096)return bad('요청 내용이 너무 깁니다.',413);
  const data=await req.json(),author=String(data.author||'').trim(),email=String(data.email||'').trim(),note=String(data.note||'').trim(),id=videoId(String(data.url||''));
  if(!id||author.length>50||note.length>1000||email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||typeof data.membership!=='boolean')return bad('유튜브 주소와 입력 내용을 확인해 주세요.');
  const ip=req.headers.get('CF-Connecting-IP');if(!ip||!env.ADMIN_TOKEN)return bad('요청을 저장할 수 없습니다.',403);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.ADMIN_TOKEN+':request:'+ip));
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''),now=Date.now();
  const rate=await env.DB.prepare('INSERT INTO feedback_rate (client_hash,last_at) VALUES (?,?) ON CONFLICT(client_hash) DO UPDATE SET last_at=excluded.last_at WHERE feedback_rate.last_at < ?').bind(hash,now,now-30000).run();
  if(!rate.meta.changes)return bad('잠시 후 다시 작성해 주세요.',429);
  const key=String(9999999999999-now).padStart(13,'0')+'-'+crypto.randomUUID();
  const record={id:key,author:author||'익명',email,url:'https://www.youtube.com/watch?v='+id,membership:data.membership,note,created_at:new Date(now).toISOString(),comments:[],completed:false};
  await env.BUCKET.put('subtitle-requests/'+key+'.json',JSON.stringify(record),{httpMetadata:{contentType:'application/json'}});
  return json({ok:true},201);
 }
 const reqComment=path.match(/^\/api\/requests\/(\d{13}-[a-f0-9-]{36})\/comments$/);
 if(reqComment&&req.method==='POST'){
  if(!(await admin(req,env)))return bad('관리자 비밀번호가 필요합니다.',403);
  if(Number(req.headers.get('content-length')||0)>4096)return bad('댓글이 너무 깁니다.',413);
  const data=await req.json(),message=String(data.message||'').trim();
  if(!message||message.length>1000||typeof data.completed!=='boolean')return bad('댓글 내용을 확인해 주세요.');
  const key='subtitle-requests/'+reqComment[1]+'.json',object=await env.BUCKET.get(key);if(!object)return bad('요청을 찾을 수 없습니다.',404);
  const record=await object.json();record.comments=Array.isArray(record.comments)?record.comments:[];record.comments.push({message,created_at:new Date().toISOString()});record.completed=data.completed;
  await env.BUCKET.put(key,JSON.stringify(record),{httpMetadata:{contentType:'application/json'}});return json({ok:true});
 }
 if(path==='/api/guestbook'&&req.method==='GET'){
  const cursor=url.searchParams.get('cursor')||undefined,listed=await env.BUCKET.list({prefix:'guestbook/',limit:50,...(cursor?{cursor}:{})}),isAdmin=await admin(req,env);
  const entries=await Promise.all(listed.objects.map(async obj=>{const o=await env.BUCKET.get(obj.key);if(!o)return null;const record=await o.json();return record.secret&&!isAdmin?{id:record.id,author:record.author,created_at:record.created_at,secret:true}:record}));
  return json({entries:entries.filter(Boolean),cursor:listed.truncated?listed.cursor:null});
 }
 if(path==='/api/guestbook'&&req.method==='POST'){
  if(Number(req.headers.get('content-length')||0)>4096)return bad('글이 너무 깁니다.',413);
  const data=await req.json(),author=String(data.author||'').trim(),message=String(data.message||'').trim();
  if(author.length>50||!message||message.length>1000||typeof data.secret!=='boolean')return bad('이름과 내용을 확인해 주세요.');
  const ip=req.headers.get('CF-Connecting-IP');if(!ip||!env.ADMIN_TOKEN)return bad('글을 저장할 수 없습니다.',403);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.ADMIN_TOKEN+':guestbook:'+ip)),hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''),now=Date.now();
  const rate=await env.DB.prepare('INSERT INTO feedback_rate (client_hash,last_at) VALUES (?,?) ON CONFLICT(client_hash) DO UPDATE SET last_at=excluded.last_at WHERE feedback_rate.last_at < ?').bind(hash,now,now-30000).run();if(!rate.meta.changes)return bad('잠시 후 다시 작성해 주세요.',429);
  const id=String(9999999999999-now).padStart(13,'0')+'-'+crypto.randomUUID(),record={id,author:author||'익명',message,secret:data.secret,created_at:new Date(now).toISOString()};
  await env.BUCKET.put('guestbook/'+id+'.json',JSON.stringify(record),{httpMetadata:{contentType:'application/json'}});return json({ok:true},201);
 }
 if(path==='/api/session'&&req.method==='GET')return json({admin:await admin(req,env),signedIn:true});
 if(path==='/api/videos'&&req.method==='GET'){const rows=await env.DB.prepare('SELECT video_id,title,note,japanese_key,korean_key,created_at FROM posts ORDER BY created_at DESC').all();const videos=await Promise.all(rows.results.map(async({japanese_key,korean_key,...r})=>(async()=>{const {english_key,...metadata}=await readMetadata(env.BUCKET,r.video_id);return {...r,japanese_ready:!!japanese_key,korean_ready:!!korean_key,english_ready:!!english_key,...metadata}})()));return json({videos})}
 if(path==='/api/metadata'&&req.method==='GET'){const id=videoId(url.searchParams.get('url')||'');if(!id)return bad('유튜브 영상 주소를 확인해 주세요.');const [title,published]=await Promise.all([(async()=>{try{const response=await fetch('https://www.youtube.com/oembed?format=json&url='+encodeURIComponent('https://www.youtube.com/watch?v='+id),{signal:AbortSignal.timeout(6000)});if(!response.ok)return '';const data=await response.json();return typeof data.title==='string'?data.title:''}catch{return ''}})(),publicUploadDate(id)]);return json({id,title,published_at:published||knownUploadTimes[id]||null})}
 const upload=path.match(/^\/api\/videos\/([A-Za-z0-9_-]{11})\/files$/);
 if(upload&&req.method==='POST'){
  if(!(await admin(req,env)))return bad('관리자 비밀번호가 필요합니다.',403);
  if(Number(req.headers.get('content-length')||0)>7*1024*1024)return bad('파일이 너무 큽니다.',413);
  const existing=await env.DB.prepare('SELECT video_id FROM posts WHERE video_id=?').bind(upload[1]).first();
  if(!existing)return bad('기존 게시글을 찾을 수 없습니다.',404);
  const form=await req.formData(),ja=await file(form.get('ja')),ko=await file(form.get('ko')),en=await file(form.get('en'));
  if(!ja&&!ko&&!en)return bad('업로드할 SRT 파일이 없습니다.');
  const jakey=ja?`subtitles/${upload[1]}/ja-${crypto.randomUUID()}.srt`:null;
  const kokey=ko?`subtitles/${upload[1]}/ko-${crypto.randomUUID()}.srt`:null;
  if(ja)await env.BUCKET.put(jakey,await ja.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}});
  if(ko)await env.BUCKET.put(kokey,await ko.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}});
  if(en){const previous=await readMetadata(env.BUCKET,upload[1]);const english_key=`subtitles/${upload[1]}/en-${crypto.randomUUID()}.srt`;await env.BUCKET.put(english_key,await en.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}});await env.BUCKET.put('metadata/'+upload[1]+'.json',JSON.stringify({...previous,english_key}),{httpMetadata:{contentType:'application/json'}})}
  const updated=await env.DB.prepare('UPDATE posts SET japanese_key=COALESCE(?,japanese_key),korean_key=COALESCE(?,korean_key),updated_at=? WHERE video_id=?').bind(jakey,kokey,new Date().toISOString(),upload[1]).run();
  if(!updated.meta.changes)return bad('게시글을 찾을 수 없습니다.',404);
  return json({ok:true,japanese:!!ja,korean:!!ko,english:!!en});
 }
 if(path==='/api/videos'&&req.method==='POST'){if(!(await admin(req,env)))return bad('관리자 비밀번호가 필요합니다.',403);if(Number(req.headers.get('content-length')||0)>7*1024*1024)return bad('파일이 너무 큽니다.',413);const form=await req.formData(),id=videoId(String(form.get('url')||'')),title=String(form.get('title')||'').trim(),note=String(form.get('note')||'').trim(),dateRaw=String(form.get('published_at')||'').trim(),published=dateRaw?normalizeUploadDate(dateRaw):null,rawCategory=String(form.get('category')||'official'),category=categories.includes(rawCategory)?rawCategory:legacyCategory[rawCategory];if(!category)return bad('영상 분류를 확인해 주세요.');if(!id||!title||title.length>160||note.length>1000)return bad('영상 주소와 제목을 확인해 주세요.');if(dateRaw&&!published)return bad('업로드일은 YYYY-MM-DD 또는 시간대가 포함된 ISO 날짜로 입력하세요.');const ja=await file(form.get('ja')),ko=await file(form.get('ko')),en=await file(form.get('en'));const old=await env.DB.prepare('SELECT * FROM posts WHERE video_id=?').bind(id).first();let jakey=old?.japanese_key||null,kokey=old?.korean_key||null;if(ja){jakey=`subtitles/${id}/ja-${crypto.randomUUID()}.srt`;await env.BUCKET.put(jakey,await ja.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}})}if(ko){kokey=`subtitles/${id}/ko-${crypto.randomUUID()}.srt`;await env.BUCKET.put(kokey,await ko.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}})}const now=new Date().toISOString();if(old)await env.DB.prepare('UPDATE posts SET title=?,note=?,japanese_key=?,korean_key=?,updated_at=? WHERE video_id=?').bind(title,note,jakey,kokey,now,id).run();else await env.DB.prepare('INSERT INTO posts (id,video_id,title,note,japanese_key,korean_key,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),id,title,note,jakey,kokey,now,now).run();const previous=await readMetadata(env.BUCKET,id);let english_key=previous.english_key;if(en){english_key=`subtitles/${id}/en-${crypto.randomUUID()}.srt`;await env.BUCKET.put(english_key,await en.arrayBuffer(),{httpMetadata:{contentType:'text/plain; charset=utf-8'}})}await env.BUCKET.put('metadata/'+id+'.json',JSON.stringify({published_at:published||previous.published_at,category,english_key}),{httpMetadata:{contentType:'application/json'}});return json({ok:true})}
 const match=path.match(/^\/api\/files\/([A-Za-z0-9_-]{11})\/(ja|ko|en)$/);if(match&&req.method==='GET'){const row=await env.DB.prepare('SELECT japanese_key,korean_key FROM posts WHERE video_id=?').bind(match[1]).first(),key=match[2]==='ja'?row?.japanese_key:match[2]==='ko'?row?.korean_key:row?(await readMetadata(env.BUCKET,match[1])).english_key:null;if(!key)return bad('파일이 없습니다.',404);const object=await env.BUCKET.get(key);if(!object)return bad('파일이 없습니다.',404);return new Response(object.body,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':`attachment; filename="DEEP-${match[1]}-${match[2]}.srt"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}})}
 const f=path.match(/^\/api\/feedback\/([A-Za-z0-9_-]{11})$/);if(f&&req.method==='GET'){const rows=await env.DB.prepare('SELECT f.author,f.message,f.created_at FROM feedback f JOIN posts p ON p.id=f.post_id WHERE p.video_id=? ORDER BY f.created_at DESC LIMIT 100').bind(f[1]).all();return json({feedback:rows.results})}
 if(f&&req.method==='POST'){if(!env.ADMIN_TOKEN)return bad('사이트 설정이 완료되지 않았습니다.',503);if(Number(req.headers.get('content-length')||0)>4096)return bad('의견이 너무 깁니다.',413);const data=await req.json(),author=String(data.author||'').trim(),message=String(data.message||'').trim();if(!message||message.length>1000||author.length>50)return bad('의견은 1~1000자로 입력해 주세요.');const post=await env.DB.prepare('SELECT id FROM posts WHERE video_id=?').bind(f[1]).first();if(!post)return bad('영상을 찾을 수 없습니다.',404);const ip=req.headers.get('CF-Connecting-IP');if(!ip)return bad('의견을 저장할 수 없습니다.',403);const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.ADMIN_TOKEN+':'+ip));const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join(''),now=Date.now();await env.DB.prepare('DELETE FROM feedback_rate WHERE last_at < ?').bind(now-86400000).run();const rate=await env.DB.prepare('INSERT INTO feedback_rate (client_hash,last_at) VALUES (?,?) ON CONFLICT(client_hash) DO UPDATE SET last_at=excluded.last_at WHERE feedback_rate.last_at < ?').bind(hash,now,now-30000).run();if(!rate.meta.changes)return bad('잠시 후 다시 작성해 주세요.',429);await env.DB.prepare('INSERT INTO feedback (id,post_id,author,message,created_at) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),post.id,author,message,new Date().toISOString()).run();return json({ok:true})}
 return bad('찾을 수 없습니다.',404);
 }catch(e){return bad(e instanceof Error?e.message:'처리 중 오류가 발생했습니다.',500)}}};

