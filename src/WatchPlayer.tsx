import React, { useEffect, useRef, useState } from 'react';

type Video = { video_id:string; title:string; japanese_ready:boolean; korean_ready:boolean; english_ready:boolean };
type Cue = { start:number; end:number; text:string };
type Player = { getCurrentTime:()=>number; destroy:()=>void };
type YTGlobal = Window & { YT?: { Player:new (element:HTMLElement, options:unknown)=>Player }; onYouTubeIframeAPIReady?:()=>void };
let apiPromise:Promise<void>|undefined;
function loadYouTube():Promise<void> {
 const w=window as YTGlobal;
 if(w.YT?.Player) return Promise.resolve();
 if(!apiPromise) apiPromise=new Promise((resolve,reject)=>{
  const previous=w.onYouTubeIframeAPIReady;
  w.onYouTubeIframeAPIReady=()=>{previous?.();resolve()};
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.onerror=()=>{apiPromise=undefined;reject(new Error('YouTube API'))};document.head.appendChild(script);
 });
 return apiPromise;
}
export function parseSrt(srt:string):Cue[] {
 const time=(value:string)=>{const m=value.match(/^(\d+):(\d{2}):(\d{2})[,.](\d{1,3})$/);return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3])+Number(m[4].padEnd(3,'0'))/1000:NaN};
 return srt.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n[\t ]*\n/).flatMap(block=>{
  const lines=block.split('\n'), index=lines.findIndex(line=>line.includes('-->'));if(index<0)return [];
  const m=lines[index].match(/(\d+:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{1,3})/);if(!m)return [];
  const start=time(m[1]),end=time(m[2]),text=lines.slice(index+1).join('\n').replace(/<[^>]*>/g,'').trim();
  return Number.isFinite(start)&&end>start&&text?[{start,end,text}]:[];
 }).sort((a,b)=>a.start-b.start);
}
export default function WatchPlayer({video,ja,onClose}:{video:Video;ja:boolean;onClose:()=>void}){
 const mount=useRef<HTMLDivElement>(null),player=useRef<Player|null>(null);
 const [captionScale,setCaptionScale]=useState(1);
 const [expanded,setExpanded]=useState(false),[shareNotice,setShareNotice]=useState('');
 async function copyShareLink(){const url=new URL('/',window.location.origin);url.searchParams.set('video',video.video_id);if(ja)url.searchParams.set('lang','ja');try{await navigator.clipboard.writeText(url.toString());setShareNotice(ja?'リンクをコピーしました':'링크를 복사했어요')}catch{window.prompt(ja?'リンクをコピーしてください':'공유 링크를 복사해 주세요',url.toString())}}
 const [language,setLanguage]=useState<'ko'|'ja'|'en'|'off'>(video.korean_ready?'ko':video.japanese_ready?'ja':video.english_ready?'en':'off');
 const [cues,setCues]=useState<Cue[]>([]),[current,setCurrent]=useState(0),[error,setError]=useState(''),[playerError,setPlayerError]=useState(false);
 useEffect(()=>{let active=true;let instance:Player|null=null;loadYouTube().then(()=>{if(!active||!mount.current)return;const node=document.createElement('div');mount.current.appendChild(node);instance=new (window as YTGlobal).YT!.Player(node,{videoId:video.video_id,playerVars:{playsinline:1,origin:window.location.origin},events:{onError:()=>setPlayerError(true)}});player.current=instance}).catch(()=>{if(active)setPlayerError(true)});const timer=window.setInterval(()=>{try{if(player.current)setCurrent(player.current.getCurrentTime())}catch{}},200);return()=>{active=false;window.clearInterval(timer);player.current=null;instance?.destroy()}},[video.video_id]);
 useEffect(()=>{setCues([]);setError('');if(language==='off')return;const controller=new AbortController();fetch(`/api/files/${encodeURIComponent(video.video_id)}/${language}`,{signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.text()}).then(t=>{const parsed=parseSrt(t);if(!parsed.length)throw Error();setCues(parsed)}).catch(e=>{if(e.name!=='AbortError')setError(ja?'字幕を読み込めませんでした。':'자막을 불러오지 못했습니다.')});return()=>controller.abort()},[video.video_id,language,ja]);
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[onClose]);
 const subtitle=cues.filter(c=>c.start<=current&&current<c.end).map(c=>c.text).join('\n');
 return <div className="watch-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className={`watch-dialog${expanded?' watch-dialog-expanded':''}`} role="dialog" aria-modal="true" aria-labelledby="watch-title"><header className="watch-header"><div><small>WATCH WITH SUBTITLES</small><h2 id="watch-title">{video.title}</h2></div><div className="watch-header-actions"><button type="button" className="watch-expand" aria-pressed={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?(ja?'通常表示':'원래 크기'):(ja?'画面を拡大':'화면 확대')}</button><button type="button" className="watch-close" onClick={onClose} aria-label={ja?'閉じる':'닫기'}>×</button></div></header><div className="watch-video"><div ref={mount}/></div><div className="watch-caption" aria-live="off" style={{'--caption-scale':captionScale} as React.CSSProperties}>{language==='off'?(ja?'字幕オフ':'자막 꺼짐'):(error||subtitle||'\u00a0')}</div><div className="watch-options"><button type="button" onClick={copyShareLink}>{ja?'🔗 リンクをコピー':'🔗 이 영상 공유'}</button><span>{ja?'字幕':'자막'}</span><button type="button" aria-label={ja?'字幕を小さく':'자막 글씨 작게'} disabled={captionScale<=0.8} onClick={()=>setCaptionScale(v=>Math.max(0.8,Math.round((v-0.1)*10)/10))}>A−</button><button type="button" aria-label={ja?'字幕を大きく':'자막 글씨 크게'} disabled={captionScale>=1.2} onClick={()=>setCaptionScale(v=>Math.min(1.2,Math.round((v+0.1)*10)/10))}>A＋</button><button type="button" className={language==='ko'?'selected':''} disabled={!video.korean_ready} onClick={()=>setLanguage('ko')}>한국어</button><button type="button" className={language==='ja'?'selected':''} disabled={!video.japanese_ready} onClick={()=>setLanguage('ja')}>日本語</button><button type="button" className={language==='en'?'selected':''} disabled={!video.english_ready} onClick={()=>setLanguage('en')}>English</button><button type="button" className={language==='off'?'selected':''} onClick={()=>setLanguage('off')}>{ja?'オフ':'끄기'}</button><a href={`https://www.youtube.com/watch?v=${video.video_id}`} target="_blank" rel="noreferrer">YouTube ↗</a></div><p className="watch-note" role="status">{shareNotice?shareNotice:playerError?(ja?'再生できません。YouTubeで直接ご確認ください。':'재생할 수 없습니다. YouTube에서 직접 확인해 주세요.'):(ja?'字幕は映像の下に表示されます。YouTubeの全画面表示では見えません。':'자막은 영상 아래 표시됩니다. YouTube 전체화면에서는 보이지 않습니다.')}</p></section></div>;
}

