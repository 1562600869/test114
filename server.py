#!/usr/bin/env python3
import json
import random
import string
import time
import sqlite3
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from threading import Lock, Event


def generate_session_id():
    return ''.join(random.choices(string.ascii_uppercase + string.digits, k=6))


def init_db():
    conn = sqlite3.connect('sessions.db', check_same_thread=False)
    c = conn.cursor()
    c.execute('''CREATE TABLE IF NOT EXISTS operations
                 (session_id TEXT, op_index INTEGER, op_type TEXT, 
                  pos INTEGER, text TEXT, length INTEGER, 
                  user_id TEXT, timestamp REAL,
                  PRIMARY KEY (session_id, op_index))''')
    c.execute('''CREATE TABLE IF NOT EXISTS sessions
                 (session_id TEXT PRIMARY KEY, created_at REAL)''')
    conn.commit()
    return conn


class OTEngine:
    @staticmethod
    def transform(op1, op2, userId1=None, userId2=None):
        if op1['type'] == 'insert' and op2['type'] == 'insert':
            if op1['pos'] < op2['pos']:
                return {'type': 'insert', 'pos': op2['pos'] + len(op1['text']), 'text': op2['text']}
            elif op1['pos'] == op2['pos'] and userId1 and userId2:
                if userId2 < userId1:
                    return op2
                else:
                    return {'type': 'insert', 'pos': op2['pos'] + len(op1['text']), 'text': op2['text']}
            elif op1['pos'] <= op2['pos']:
                return {'type': 'insert', 'pos': op2['pos'] + len(op1['text']), 'text': op2['text']}
            else:
                return op2
        elif op1['type'] == 'insert' and op2['type'] == 'delete':
            if op1['pos'] <= op2['pos']:
                return {'type': 'delete', 'pos': op2['pos'] + len(op1['text']), 'length': op2['length']}
            elif op1['pos'] >= op2['pos'] + op2['length']:
                return op2
            else:
                return {'type': 'delete', 'pos': op2['pos'], 'length': op2['length'] + len(op1['text'])}
        elif op1['type'] == 'delete' and op2['type'] == 'insert':
            if op1['pos'] >= op2['pos']:
                return op2
            else:
                return {'type': 'insert', 'pos': max(0, op2['pos'] - op1['length']), 'text': op2['text']}
        elif op1['type'] == 'delete' and op2['type'] == 'delete':
            if op1['pos'] >= op2['pos'] + op2['length']:
                return {'type': 'delete', 'pos': op2['pos'], 'length': op2['length']}
            elif op1['pos'] + op1['length'] <= op2['pos']:
                return {'type': 'delete', 'pos': op2['pos'] - op1['length'], 'length': op2['length']}
            else:
                overlap_start = max(op1['pos'], op2['pos'])
                overlap_end = min(op1['pos'] + op1['length'], op2['pos'] + op2['length'])
                overlap = overlap_end - overlap_start
                if op2['pos'] <= op1['pos']:
                    return {'type': 'delete', 'pos': op2['pos'], 'length': max(0, op2['length'] - overlap)}
                else:
                    return {'type': 'delete', 'pos': op1['pos'], 'length': max(0, op2['length'] - overlap)}
        return op2

    @staticmethod
    def apply(doc, op):
        if op['type'] == 'insert':
            return doc[:op['pos']] + op['text'] + doc[op['pos']:]
        elif op['type'] == 'delete':
            return doc[:op['pos']] + doc[op['pos'] + op['length']:]
        return doc


class SessionManager:
    def __init__(self, db_conn):
        self.db = db_conn
        self.sessions = {}
        self.lock = Lock()

    def create_session(self):
        session_id = generate_session_id()
        with self.lock:
            c = self.db.cursor()
            c.execute('INSERT OR IGNORE INTO sessions VALUES (?, ?)', (session_id, time.time()))
            self.db.commit()
            if session_id not in self.sessions:
                self.sessions[session_id] = {
                    'operations': [],
                    'users': {},
                    'document': '',
                    'event': Event()
                }
        return session_id

    def get_session(self, session_id):
        with self.lock:
            if session_id not in self.sessions:
                c = self.db.cursor()
                c.execute('SELECT 1 FROM sessions WHERE session_id = ?', (session_id,))
                if not c.fetchone():
                    return None
                self.sessions[session_id] = {
                    'operations': [],
                    'users': {},
                    'document': '',
                    'event': Event()
                }
                c.execute('SELECT op_index, op_type, pos, text, length, user_id, timestamp FROM operations WHERE session_id = ? ORDER BY op_index', (session_id,))
                for row in c.fetchall():
                    op = {
                        'index': row[0],
                        'type': row[1],
                        'pos': row[2],
                        'text': row[3],
                        'length': row[4],
                        'userId': row[5],
                        'timestamp': row[6]
                    }
                    self.sessions[session_id]['operations'].append(op)
                    self.sessions[session_id]['document'] = OTEngine.apply(self.sessions[session_id]['document'], op)
            return self.sessions[session_id]

    def add_user(self, session_id, user_id, nickname):
        session = self.get_session(session_id)
        if not session:
            return False
        with self.lock:
            session['users'][user_id] = {
                'nickname': nickname,
                'last_heartbeat': time.time()
            }
        return True

    def heartbeat(self, session_id, user_id):
        session = self.get_session(session_id)
        if not session or user_id not in session['users']:
            return False
        with self.lock:
            session['users'][user_id]['last_heartbeat'] = time.time()
        return True

    def get_online_users(self, session_id):
        session = self.get_session(session_id)
        if not session:
            return []
        now = time.time()
        users = []
        with self.lock:
            for user_id, user_data in session['users'].items():
                if now - user_data['last_heartbeat'] < 30:
                    users.append({'id': user_id, 'nickname': user_data['nickname']})
        return users

    def get_operations(self, session_id, since=0, wait=True):
        session = self.get_session(session_id)
        if not session:
            return []
        
        with self.lock:
            ops = [op for op in session['operations'] if op['index'] >= since]
        
        if wait and len(ops) == 0:
            session['event'].wait(timeout=20)
            with self.lock:
                ops = [op for op in session['operations'] if op['index'] >= since]
        
        return ops

    def add_operation(self, session_id, op, user_id):
        session = self.get_session(session_id)
        if not session:
            return None
        with self.lock:
            while len(session['operations']) > op['baseVersion']:
                server_op = session['operations'][op['baseVersion']]
                op['op'] = OTEngine.transform(server_op, op['op'], server_op['userId'], user_id)
                op['baseVersion'] += 1
            op_index = len(session['operations'])
            op_data = {
                'index': op_index,
                'type': op['op']['type'],
                'pos': op['op']['pos'],
                'text': op['op'].get('text', ''),
                'length': op['op'].get('length', 0),
                'userId': user_id,
                'timestamp': time.time()
            }
            session['operations'].append(op_data)
            session['document'] = OTEngine.apply(session['document'], op_data)
            c = self.db.cursor()
            c.execute('INSERT INTO operations VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                      (session_id, op_index, op_data['type'], op_data['pos'],
                       op_data['text'], op_data['length'], user_id, op_data['timestamp']))
            self.db.commit()
            session['event'].set()
            session['event'].clear()
        return op_data

    def replay_history(self, session_id, target_version):
        session = self.get_session(session_id)
        if not session:
            return None
        with self.lock:
            doc = ''
            for i in range(min(target_version, len(session['operations']))):
                doc = OTEngine.apply(doc, session['operations'][i])
            return {'document': doc, 'version': min(target_version, len(session['operations']))}


class RequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)
        
        if path == '/':
            self.serve_file('index.html', 'text/html')
        elif path == '/editor.html':
            self.serve_file('editor.html', 'text/html')
        elif path == '/style.css':
            self.serve_file('style.css', 'text/css')
        elif path == '/app.js':
            self.serve_file('app.js', 'application/javascript')
        elif path.startswith('/api/session/') and path.endswith('/ops'):
            self.handle_get_ops(path, query)
        elif path.startswith('/api/session/') and path.endswith('/users'):
            self.handle_get_users(path)
        elif path.startswith('/api/session/') and '/replay/' in path:
            self.handle_replay(path)
        else:
            self.send_error(404)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        
        if path == '/api/session':
            self.handle_create_session()
        elif path.startswith('/api/session/') and path.endswith('/join'):
            self.handle_join_session(path)
        elif path.startswith('/api/session/') and path.endswith('/heartbeat'):
            self.handle_heartbeat(path)
        elif path.startswith('/api/session/') and path.endswith('/op'):
            self.handle_add_op(path)
        else:
            self.send_error(404)

    def serve_file(self, filename, content_type):
        try:
            with open(filename, 'r', encoding='utf-8') as f:
                content = f.read()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', len(content.encode('utf-8')))
            self.end_headers()
            self.wfile.write(content.encode('utf-8'))
        except FileNotFoundError:
            self.send_error(404)

    def handle_create_session(self):
        session_id = session_manager.create_session()
        self.send_json({'sessionId': session_id})

    def handle_join_session(self, path):
        session_id = path.split('/')[3]
        data = self.read_json()
        user_id = data.get('userId')
        nickname = data.get('nickname')
        if not user_id or not nickname:
            self.send_error(400)
            return
        success = session_manager.add_user(session_id, user_id, nickname)
        if not success:
            self.send_error(404)
            return
        session = session_manager.get_session(session_id)
        self.send_json({
            'document': session['document'],
            'version': len(session['operations'])
        })

    def handle_heartbeat(self, path):
        session_id = path.split('/')[3]
        data = self.read_json()
        user_id = data.get('userId')
        if not user_id:
            self.send_error(400)
            return
        success = session_manager.heartbeat(session_id, user_id)
        self.send_json({'success': success})

    def handle_get_ops(self, path, query):
        session_id = path.split('/')[3]
        since = int(query.get('since', [0])[0])
        ops = session_manager.get_operations(session_id, since)
        self.send_json({'operations': ops, 'version': since + len(ops)})

    def handle_get_users(self, path):
        session_id = path.split('/')[3]
        users = session_manager.get_online_users(session_id)
        self.send_json({'users': users})

    def handle_add_op(self, path):
        session_id = path.split('/')[3]
        data = self.read_json()
        op = data.get('op')
        user_id = data.get('userId')
        base_version = data.get('baseVersion')
        if not op or not user_id or base_version is None:
            self.send_error(400)
            return
        result = session_manager.add_operation(session_id, {'op': op, 'baseVersion': base_version}, user_id)
        if not result:
            self.send_error(404)
            return
        self.send_json({'op': result, 'newVersion': result['index'] + 1})

    def handle_replay(self, path):
        parts = path.split('/')
        session_id = parts[3]
        target_version = int(parts[5])
        result = session_manager.replay_history(session_id, target_version)
        if not result:
            self.send_error(404)
            return
        self.send_json(result)

    def read_json(self):
        content_length = int(self.headers.get('Content-Length', 0))
        return json.loads(self.rfile.read(content_length).decode('utf-8'))

    def send_json(self, data):
        content = json.dumps(data).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', len(content))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(content)

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def log_message(self, format, *args):
        pass


if __name__ == '__main__':
    db = init_db()
    session_manager = SessionManager(db)
    server = HTTPServer(('localhost', 8080), RequestHandler)
    print('Server running at http://localhost:8080')
    server.serve_forever()
