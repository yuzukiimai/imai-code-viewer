// HTML のプレビューの枠に足す、小さなスクリプト。選んだ文字を、アプリの画面へ postMessage で知らせる
// 読んでいる所（スクロールの位置）も知らせ、読み直したときに、アプリから返された所へ戻す。
// 枠の中を押したあとも、アプリのショートカット（ターミナル・検索など、決まったものだけ）が効くよう、そのキーも知らせる
// （枠はアプリとは別の相手として動くので、アプリの側からは選んだ文字を読めないため）。
// アプリの側（web/features/viewer/HtmlPreview.tsx）は、これを信用しない: 枠から来たものかを確かめ、質問の欄に文字として入れるだけ。
// HTML の文字コードが何でも崩れないよう、ASCII だけで書く
export const PICK_SCRIPT = `
<script>(function(){
var me=document.currentScript;if(me)me.remove();
if(parent===window)return;
var send=function(p){parent.postMessage({icvPick:p},"*")};
var none=function(){send(null)};
addEventListener("mouseup",function(e){setTimeout(function(){
var s=getSelection(),t=s?String(s).trim():"";
if(!t||!s.rangeCount)return none();
var r=s.getRangeAt(0),b=document.createRange();
b.setStart(document.body||document.documentElement,0);b.setEnd(r.startContainer,r.startOffset);
send({text:t.slice(0,20000),before:b.toString().slice(-2000),x:e.clientX,y:e.clientY,at:location.pathname});
},0)},true);
addEventListener("mousedown",none,true);
var spots={},timer=0,moved=false;
var name=function(el){if(el===document||el===document.documentElement||el===document.body)return "";
var p=[];for(;el&&el!==document.body&&el.parentElement;el=el.parentElement)p.unshift([].indexOf.call(el.parentElement.children,el));return p.join(".")};
var find=function(k){if(!k)return document.scrollingElement;var el=document.body;k.split(".").forEach(function(i){el=el&&el.children[i]});return el};
var tell=function(){timer=0;var all=Object.keys(spots).slice(-20).map(function(k){return spots[k]});parent.postMessage({icvScroll:all,at:location.pathname},"*")};
addEventListener("scroll",function(e){none();
var k=name(e.target),el=find(k);if(!el||k.length>=300)return;
delete spots[k];spots[k]=[k,el.scrollLeft,el.scrollTop];
if(!timer)timer=setTimeout(tell,100)},true);
["wheel","touchstart","keydown","mousedown"].forEach(function(t){addEventListener(t,function(){moved=true},{capture:true,passive:true})});
addEventListener("message",function(e){
if(e.source!==parent||!e.data||!Array.isArray(e.data.icvScrollTo))return;
var go=function(){if(moved)return;e.data.icvScrollTo.forEach(function(s){var el=find(s[0]);if(el)el.scrollTo({left:s[1],top:s[2],behavior:"instant"})})};
go();if(document.readyState!=="complete")addEventListener("load",go);setTimeout(go,300)});
parent.postMessage({icvReady:location.pathname},"*");
addEventListener("keydown",function(e){if(e.key==="Escape")none();
var t=e.target,typing=t&&t.closest&&t.closest("input,textarea,select,[contenteditable]");
var mod=(e.metaKey||e.ctrlKey)&&!e.altKey,c=e.code;
if(!(mod&&!e.shiftKey&&(c==="KeyJ"||c==="KeyP"||(!typing&&(c==="KeyB"||c==="KeyK")))||mod&&e.shiftKey&&c==="KeyF"||e.ctrlKey&&!e.metaKey&&c==="Backquote"||e.altKey&&!e.metaKey&&!e.ctrlKey&&!typing&&(c==="KeyH"||c==="KeyL")))return;
e.preventDefault();if(!e.repeat)parent.postMessage({icvKey:{key:e.key,code:c,metaKey:e.metaKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,altKey:e.altKey}},"*")},true);
})()</script>
`;
