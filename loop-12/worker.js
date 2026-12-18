/*! Rocket Projects © 2026 Ozair Hamdani. All rights reserved. Playing is free; copying, modifying or republishing this code is not allowed. See LICENSE. */
importScripts(`loop.js${self.location.search}`),self.onmessage=({data:s})=>{const{id:e,n:o,clueFraction:r,seed:t}=s;try{postMessage({id:e,puzzle:self.Loop.generatePuzzle(o,r,t)})}catch(a){postMessage({id:e,error:String(a)})}};
