/*! Rocket Projects © 2026 Ozair Hamdani. All rights reserved. Playing is free; copying, modifying or republishing this code is not allowed. See LICENSE. */
importScripts("rules.js?v=8","companies.js?v=7","engine.js?v=8"),onmessage=function(s){var e=self.Ticker5Engine.solve(s.data.market,s.data.width||300);postMessage(e)};
