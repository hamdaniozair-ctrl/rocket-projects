/*
 * Runs the computer player in the background so the page stays responsive
 * while Hard is thinking. Receives { id, kind: 'order' | 'move', view, level }
 * and replies with { id, result } (or { id, error }).
 */
importScripts('engine.js?v=2', 'ai.js?v=1', 'opening-book.js?v=1');

self.onmessage = function (e) {
  const { id, kind, view, level } = e.data;
  try {
    const AI = self.Janggi5AI;
    const result = kind === 'order' ? AI.chooseArrangement(view, level) : AI.chooseMove(view, level);
    self.postMessage({ id: id, result: result });
  } catch (err) {
    self.postMessage({ id: id, error: String(err && err.stack ? err.stack : err) });
  }
};
