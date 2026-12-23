// HTML のプレビューの枠に足す、小さなスクリプト。選んだ文字を、アプリの画面へ postMessage で知らせる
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
addEventListener("scroll",none,true);
addEventListener("keydown",function(e){if(e.key==="Escape")none()},true);
})()</script>
`;
