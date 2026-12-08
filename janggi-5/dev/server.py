#!/usr/bin/env python3
"""
Local test server for Janggi 5 (not used by the live site).

Serves the whole rocket-projects folder at http://localhost:8027/ and accepts
test notes and finished-game records from the Janggi 5 page:

  POST /api/notes  -> appended to janggi-5/test-notes/notes.md (readable)
                      and janggi-5/test-notes/notes.jsonl (full detail)
  POST /api/games  -> appended to janggi-5/test-notes/games.jsonl

The test-notes folder is git-ignored, so notes never get published.

Run:  python3 janggi-5/dev/server.py     (from rocket-projects, or anywhere)
"""
import json
import os
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial

PORT = 8027
HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, '..', '..'))       # rocket-projects/
NOTES_DIR = os.path.abspath(os.path.join(HERE, '..', 'test-notes'))
MAX_BODY = 2_000_000


def append(name, text):
    os.makedirs(NOTES_DIR, exist_ok=True)
    with open(os.path.join(NOTES_DIR, name), 'a', encoding='utf-8') as f:
        f.write(text)


def note_markdown(note):
    ctx = note.get('context') or {}
    when = note.get('savedAt', datetime.now().isoformat())
    lines = [f"## {when} — {note.get('where', '')}", '', note.get('text', ''), '']
    if ctx.get('board'):
        lines += ['```', ctx['board'], '```']
    if ctx.get('yourOrder') is not None:
        lines.append(f"- Your order: {ctx.get('yourOrder')} (next card #{(ctx.get('yourNextIndex') or 0) + 1})")
    if ctx.get('computerOrder') is not None:
        lines.append(f"- Computer order: {ctx.get('computerOrder')} (next card #{(ctx.get('computerNextIndex') or 0) + 1})")
    if ctx.get('log'):
        lines.append('- Moves: ' + ' | '.join(ctx['log']))
    lines += ['', '---', '']
    return '\n'.join(lines)


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Always fetch fresh files while testing.
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        if self.path not in ('/api/notes', '/api/games'):
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_BODY:
            self.send_error(400, 'bad size')
            return
        try:
            data = json.loads(self.rfile.read(length).decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            self.send_error(400, 'bad json')
            return
        if self.path == '/api/notes':
            append('notes.jsonl', json.dumps(data) + '\n')
            append('notes.md', note_markdown(data))
        else:
            data['savedAt'] = datetime.now().isoformat()
            append('games.jsonl', json.dumps(data) + '\n')
        body = b'{"ok":true}'
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', PORT), partial(Handler, directory=SITE))
    print(f'Janggi 5 test server: http://localhost:{PORT}/janggi-5/  (notes -> {NOTES_DIR})', flush=True)
    server.serve_forever()
