/*! Rocket Projects © 2026 Ozair Hamdani. All rights reserved. Playing is free; copying, modifying or republishing this code is not allowed. See LICENSE. */
(function(){"use strict";const h=window.RP=window.RP||{},E=()=>window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,q=`
.rp-confetti { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 2147483000; }
dialog.rp-t10 { border: 0; padding: 0; margin: 0; background: transparent; width: 100vw; height: 100vh; max-width: none; max-height: none; color: var(--text, #e8eaf6); overflow: auto; }
dialog.rp-t10::backdrop { background: rgba(6, 8, 18, 0.5); -webkit-backdrop-filter: blur(7px); backdrop-filter: blur(7px); }
.rp-t10-wrap { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 20px 14px; box-sizing: border-box; }
.rp-t10-card { position: relative; width: min(860px, 100%); display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr); gap: 22px; align-items: center;
  background: var(--panel, #161a2e); border: 1px solid var(--line, #262b47); border-radius: 18px; padding: 24px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6); box-sizing: border-box; animation: rp-pop 0.35s ease-out; }
@keyframes rp-pop { from { transform: scale(0.94); opacity: 0; } }
.rp-t10-gm { display: grid; justify-items: center; gap: 6px; }
.rp-t10-gm svg { width: 116px; height: auto; image-rendering: pixelated; overflow: visible; }
.rp-t10-name { font: 10px/1.6 var(--pixel, monospace); color: var(--accent, #ffd23f); letter-spacing: 0.06em; text-align: center; white-space: nowrap; }
.rp-t10-main { display: grid; gap: 14px; justify-items: center; text-align: center; min-width: 0; }
.rp-t10-bubble { position: relative; margin: 0; background: var(--bg2, #10132a); border: 1px solid var(--line, #262b47); border-radius: 12px; padding: 12px 14px; font-size: 15px; line-height: 1.5; }
.rp-t10-bubble::before { content: ''; position: absolute; left: -8px; top: 22px; border: 8px solid transparent; border-left: 0; border-right-color: var(--line, #262b47); }
.rp-t10-bubble b { color: var(--accent, #ffd23f); }
.rp-t10-entry { display: grid; justify-items: center; gap: 8px; }
.rp-t10-entry > * { margin: 0; }
.rp-t10-entry .field-label, .rp-t10-entry #save-score { display: none !important; }
.rp-t10-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.rp-t10-btn { font: 11px/1.4 var(--pixel, monospace); border-radius: 10px; padding: 12px 16px; cursor: pointer; border: 1px solid var(--line, #262b47); background: var(--bg2, #10132a); color: var(--text, #e8eaf6); }
.rp-t10-btn.primary { background: var(--accent, #ffd23f); border-color: var(--accent, #ffd23f); color: #1a1a1a; box-shadow: 0 4px 0 rgba(0, 0, 0, 0.35); }
.rp-t10-btn:disabled { opacity: 0.45; cursor: default; }
.rp-t10-btn:focus-visible { outline: 2px solid var(--accent2, #3ee0cf); outline-offset: 2px; }
.rp-t10-done { margin: 0; font-size: 15px; line-height: 1.5; }
.rp-t10-done b { color: var(--accent, #ffd23f); }
.rp-t10-board { align-self: stretch; background: var(--bg2, #10132a); border: 1px solid var(--line, #262b47); border-radius: 12px; padding: 12px; min-width: 0; max-height: min(420px, 70vh); overflow: auto; text-align: left; }
.rp-t10-board h3 { margin: 0 0 8px; font: 11px/1.6 var(--pixel, monospace); color: var(--accent, #ffd23f); letter-spacing: 0.06em; text-transform: uppercase; }
.rp-t10-board .board h3 { font: 600 11px var(--sans, sans-serif); color: var(--muted, #8a90b2); }
.rp-t10-board .boards { display: block; }
/* Game Master O dances: arms and legs swap pose on a beat, like an old arcade sprite. */
.gm-armL { transform-origin: 9.5px 19px; animation: gm-armL 0.8s infinite; }
.gm-armR { transform-origin: 22.5px 19px; animation: gm-armR 0.8s infinite; }
.gm-legL { transform-origin: 14px 37px; animation: gm-legL 0.8s infinite; }
.gm-legR { transform-origin: 18px 37px; animation: gm-legR 0.8s infinite; }
.gm-head { transform-origin: 16px 16px; animation: gm-head 0.8s infinite; }
.gm-body { animation: gm-bob 0.4s infinite; }
.gm-spark { animation: gm-spark 0.8s infinite; }
.gm-spark.b { animation-delay: 0.4s; }
@keyframes gm-armL { 0%, 49.9% { transform: rotate(155deg); } 50%, 100% { transform: rotate(25deg); } }
@keyframes gm-armR { 0%, 49.9% { transform: rotate(-25deg); } 50%, 100% { transform: rotate(-155deg); } }
@keyframes gm-legL { 0%, 49.9% { transform: rotate(14deg); } 50%, 100% { transform: rotate(0deg); } }
@keyframes gm-legR { 0%, 49.9% { transform: rotate(0deg); } 50%, 100% { transform: rotate(-14deg); } }
@keyframes gm-head { 0%, 49.9% { transform: rotate(-7deg); } 50%, 100% { transform: rotate(7deg); } }
@keyframes gm-bob { 0%, 49.9% { transform: translateY(0); } 50%, 100% { transform: translateY(-1px); } }
@keyframes gm-spark { 0%, 49.9% { opacity: 1; } 50%, 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .gm-armL, .gm-armR, .gm-legL, .gm-legR, .gm-head, .gm-body, .gm-spark, .rp-t10-card { animation: none; } }
@media (max-width: 720px) {
  .rp-t10-card { grid-template-columns: auto minmax(0, 1fr); gap: 14px; padding: 16px; }
  .rp-t10-gm svg { width: 78px; }
  .rp-t10-name { font-size: 8px; }
  .rp-t10-board { grid-column: 1 / -1; max-height: 38vh; }
  .rp-t10-bubble { font-size: 14px; padding: 10px 12px; }
}
`,y=document.createElement("style");y.textContent=q,document.head.appendChild(y);let d=null;const w=["#ffd23f","#3ee0cf","#ff5d73","#a78bfa","#4ade80","#ffffff"];h.confetti=function(t){if(E())return;const n=t&&t.count||170;if(!d){const i=document.createElement("canvas");i.className="rp-confetti",i.setAttribute("aria-hidden","true"),(O()||document.body).appendChild(i),d={cv:i,parts:[],raf:0,last:performance.now()};const o=i.getContext("2d"),f=()=>{const s=window.devicePixelRatio||1;i.width=innerWidth*s,i.height=innerHeight*s,o.setTransform(s,0,0,s,0,0)};f();const g=s=>{const c=d;if(!c)return;const m=Math.min(.05,(s-c.last)/1e3);c.last=s,i.width!==Math.round(innerWidth*(window.devicePixelRatio||1))&&f(),o.clearRect(0,0,innerWidth,innerHeight),c.parts=c.parts.filter(a=>a.y<innerHeight+30&&a.life>0),c.parts.forEach(a=>{a.vy+=520*m,a.vx*=.99,a.vy=Math.min(a.vy,420),a.x+=(a.vx+Math.sin(a.t*3)*30)*m,a.y+=a.vy*m,a.t+=m,a.rot+=a.spin*m,a.life-=m,o.save(),o.translate(a.x,a.y),o.rotate(a.rot),o.scale(1,Math.cos(a.t*8)),o.globalAlpha=Math.min(1,a.life*2),o.fillStyle=a.c,o.fillRect(-a.w/2,-a.h/2,a.w,a.h),o.restore()}),c.parts.length?c.raf=requestAnimationFrame(g):(i.remove(),d=null)};d.raf=requestAnimationFrame(g)}const l=innerWidth;for(let i=0;i<n;i++){const o=i%2===0;d.parts.push({x:o?-10:l+10,y:innerHeight*(.35+Math.random()*.4),vx:(o?1:-1)*(180+Math.random()*520),vy:-(420+Math.random()*520),w:6+Math.random()*6,h:8+Math.random()*8,c:w[i%w.length],rot:Math.random()*6,spin:(Math.random()-.5)*12,t:Math.random()*6,life:3.2+Math.random()*1.6})}};const p="#c98f65",u="#2a1f1a",v="#3ee0cf",$="#2b3566",k="#f2f2f2",r=(t,n,l,i,o)=>`<rect x="${t}" y="${n}" width="${l}" height="${i}" fill="${o}"/>`,M=`<svg viewBox="-4 -6 40 70" shape-rendering="crispEdges" role="img" aria-label="Game Master O, a tall man in glasses, dancing">
  <g class="gm-spark">${r(-2,4,2,2,"#ffd23f")}${r(32,24,2,2,"#ff5d73")}${r(1,44,2,2,"#a78bfa")}</g>
  <g class="gm-spark b">${r(31,6,2,2,"#3ee0cf")}${r(-3,28,2,2,"#4ade80")}${r(30,46,2,2,"#ffd23f")}</g>
  <g class="gm-body">
    <g class="gm-legL">${r(12,37,4,21,$)}${r(10,58,6,2,k)}</g>
    <g class="gm-legR">${r(16,37,4,21,$)}${r(16,58,6,2,k)}</g>
    ${r(11,18,10,18,v)}${r(14,18,4,2,p)}${r(11,36,10,1,"#1b2140")}${r(15,24,2,2,"#ffd23f")}
    <g class="gm-armL">${r(8,18,3,6,v)}${r(8,24,3,12,p)}${r(8,36,3,2,p)}</g>
    <g class="gm-armR">${r(21,18,3,6,v)}${r(21,24,3,12,p)}${r(21,36,3,2,p)}</g>
    ${r(14,15,4,3,p)}
    <g class="gm-head">
      ${r(11,4,10,12,p)}${r(10,9,1,3,p)}${r(21,9,1,3,p)}
      ${r(11,1,10,4,u)}${r(10,3,2,5,u)}${r(20,3,2,4,u)}${r(13,0,7,1,u)}
      ${r(11,8,4,4,"#111")}${r(12,9,2,2,"#bfe9ff")}${r(17,8,4,4,"#111")}${r(18,9,2,2,"#bfe9ff")}${r(15,9,2,1,"#111")}
      ${r(13,13,6,1,"#7a3b2a")}${r(12,12,1,1,"#7a3b2a")}${r(19,12,1,1,"#7a3b2a")}
    </g>
  </g>
</svg>`;h.gameMasterSvg=M;let e=null;function O(){return e&&e.dlg.open?e.dlg:null}function T(){const t=document.createElement("dialog");t.className="rp-t10",t.setAttribute("aria-labelledby","rp-t10-say"),t.innerHTML=`<div class="rp-t10-wrap"><div class="rp-t10-card">
      <div class="rp-t10-gm">${M}<p class="rp-t10-name">GAME MASTER O</p></div>
      <div class="rp-t10-main">
        <p class="rp-t10-bubble" id="rp-t10-say"></p>
        <div class="rp-t10-entry"></div>
        <div class="rp-t10-actions">
          <button type="button" class="rp-t10-btn rp-skip">Skip</button>
          <button type="button" class="rp-t10-btn primary rp-add" disabled>Add initials</button>
        </div>
        <p class="rp-t10-done" hidden></p>
        <button type="button" class="rp-t10-btn primary rp-continue" hidden>Continue</button>
      </div>
      <div class="rp-t10-board"><h3 class="rp-t10-title">Top 10</h3><div class="rp-t10-list"></div></div>
    </div></div>`,document.body.appendChild(t);const n=l=>t.querySelector(l);return{dlg:t,say:n(".rp-t10-bubble"),slot:n(".rp-t10-entry"),actions:n(".rp-t10-actions"),skip:n(".rp-skip"),add:n(".rp-add"),done:n(".rp-t10-done"),cont:n(".rp-continue"),title:n(".rp-t10-title"),list:n(".rp-t10-list"),entry:null,home:null,state:"idle",obs:[]}}function x(){if(!e||!e.entry)return;const t=e.entry,n=document.querySelector(t.dataset.top10Board||"#leaderboard");if(n&&!e.dlg.contains(n)){const i=n.cloneNode(!0);i.removeAttribute("id"),i.querySelectorAll("[id]").forEach(o=>o.removeAttribute("id")),e.list.replaceChildren(i)}const l=t.dataset.top10Title&&document.querySelector(t.dataset.top10Title);e.title.textContent=l?l.textContent.trim():"Top 10"}function b(){const t=e&&e.entry&&e.entry.querySelector("#save-score");t&&(e.add.disabled=t.disabled,e.add.textContent=t.dataset.busy?"Saving\u2026":"Add initials")}const H=t=>[...t.querySelectorAll(".initial")].map(n=>n.value).join("");function N(t){if(e||(e=T()),e.state==="open")return;e.entry=t,e.state="open",e.home=document.createComment("top10 entry"),t.parentNode.insertBefore(e.home,t);const n=t.querySelector(".field-label"),l=n?n.textContent.replace(/\s*Enter your initials\.?$/i,"").trim():"";e.say.innerHTML=`<b>${R(l||"You made the top 10!")}</b><br>Add your initials to the board.`,e.slot.replaceChildren(t),e.actions.hidden=!1,e.slot.hidden=!1,e.done.hidden=!0,e.cont.hidden=!0,x(),b();const i=new MutationObserver(s=>{s.some(c=>!e.dlg.contains(c.target))&&requestAnimationFrame(x)});i.observe(document.body,{childList:!0,subtree:!0,characterData:!0});const o=t.querySelector("#save-score"),f=new MutationObserver(b);o&&f.observe(o,{attributes:!0,childList:!0}),t.addEventListener("input",b),e.obs=[i,f],e.dlg.open||(e.dlg.showModal?e.dlg.showModal():e.dlg.setAttribute("open","")),d?e.dlg.appendChild(d.cv):h.confetti({count:120});const g=[...t.querySelectorAll(".initial")];(g.find(s=>!s.value)||g[0]||e.add).focus({preventScroll:!0})}function S(){e.home&&e.home.parentNode&&(e.home.parentNode.insertBefore(e.entry,e.home),e.home.remove()),e.home=null}function L(){e.obs.forEach(t=>t.disconnect()),e.obs=[],e.entry&&e.entry.removeEventListener("input",b)}function z(){const t=H(e.entry);e.state="saved",S(),e.actions.hidden=!0,e.slot.hidden=!0,e.say.innerHTML="<b>You\u2019re on the board!</b><br>Nice playing.",e.done.innerHTML=/^[A-Z]{3}$/.test(t)?`Saved as <b>${R(t)}</b>.`:"Saved.",e.done.hidden=!1,e.cont.hidden=!1,e.cont.focus({preventScroll:!0}),setTimeout(()=>{x(),L()},1500)}function A(){if(!e||e.state==="idle")return;const t=e.state==="open";e.state="idle",L(),t&&(S(),e.entry.hidden=!0),e.entry=null,e.dlg.open&&(e.dlg.close?e.dlg.close():e.dlg.removeAttribute("open")),d&&document.body.appendChild(d.cv)}function R(t){return String(t).replace(/[&<>"]/g,n=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[n])}function B(t){new MutationObserver(()=>{!t.hidden&&(!e||e.state==="idle")?N(t):t.hidden&&e&&e.state==="open"&&e.entry===t&&z()}).observe(t,{attributes:!0,attributeFilter:["hidden"]})}function C(){document.querySelectorAll("[data-top10-entry]").forEach(B),document.addEventListener("click",t=>{if(e)if(t.target===e.add){const n=e.entry&&e.entry.querySelector("#save-score");n&&!n.disabled&&n.click()}else(t.target===e.skip||t.target===e.cont)&&A()}),document.addEventListener("cancel",t=>{e&&t.target===e.dlg&&(t.preventDefault(),A())},!0)}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",C):C()})();
