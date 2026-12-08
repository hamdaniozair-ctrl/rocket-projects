/* Builds puzzles in the background so the page never freezes on bigger grids. */
importScripts(`loop.js${self.location.search}`); // same ?v= as this file

self.onmessage = ({ data }) => {
  const { id, n, clueFraction, seed } = data;
  try {
    postMessage({ id, puzzle: self.Loop.generatePuzzle(n, clueFraction, seed) });
  } catch (err) {
    postMessage({ id, error: String(err) });
  }
};
