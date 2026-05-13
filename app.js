function generateUserId() {
    return 'user_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

class OTEngine {
    static transform(op1, op2, userId1, userId2) {
        if (op1.type === 'insert' && op2.type === 'insert') {
            if (op1.pos < op2.pos) {
                return { type: 'insert', pos: op2.pos + op1.text.length, text: op2.text };
            } else if (op1.pos === op2.pos && userId1 && userId2) {
                if (userId2 < userId1) {
                    return op2;
                } else {
                    return { type: 'insert', pos: op2.pos + op1.text.length, text: op2.text };
                }
            } else if (op1.pos <= op2.pos) {
                return { type: 'insert', pos: op2.pos + op1.text.length, text: op2.text };
            }
            return op2;
        } else if (op1.type === 'insert' && op2.type === 'delete') {
            if (op1.pos <= op2.pos) {
                return { type: 'delete', pos: op2.pos + op1.text.length, length: op2.length };
            } else if (op1.pos >= op2.pos + op2.length) {
                return op2;
            }
            return { type: 'delete', pos: op2.pos, length: op2.length + op1.text.length };
        } else if (op1.type === 'delete' && op2.type === 'insert') {
            if (op1.pos >= op2.pos) {
                return op2;
            }
            return { type: 'insert', pos: Math.max(0, op2.pos - op1.length), text: op2.text };
        } else if (op1.type === 'delete' && op2.type === 'delete') {
            if (op1.pos >= op2.pos + op2.length) {
                return { type: 'delete', pos: op2.pos, length: op2.length };
            } else if (op1.pos + op1.length <= op2.pos) {
                return { type: 'delete', pos: op2.pos - op1.length, length: op2.length };
            }
            const overlapStart = Math.max(op1.pos, op2.pos);
            const overlapEnd = Math.min(op1.pos + op1.length, op2.pos + op2.length);
            const overlap = overlapEnd - overlapStart;
            if (op2.pos <= op1.pos) {
                return { type: 'delete', pos: op2.pos, length: Math.max(0, op2.length - overlap) };
            }
            return { type: 'delete', pos: op1.pos, length: Math.max(0, op2.length - overlap) };
        }
        return op2;
    }

    static apply(doc, op) {
        if (op.type === 'insert') {
            return doc.slice(0, op.pos) + op.text + doc.slice(op.pos);
        } else if (op.type === 'delete') {
            return doc.slice(0, op.pos) + doc.slice(op.pos + op.length);
        }
        return doc;
    }
}

function computeDiff(oldText, newText, cursorPos) {
    if (oldText === newText) return null;
    
    let start = 0;
    while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) {
        start++;
    }
    
    let oldEnd = oldText.length - 1;
    let newEnd = newText.length - 1;
    while (oldEnd > start && newEnd > start && oldText[oldEnd] === newText[newEnd]) {
        oldEnd--;
        newEnd--;
    }
    
    const deleteLength = oldEnd - start + 1;
    const insertText = newText.slice(start, newEnd + 1);
    
    const ops = [];
    
    if (deleteLength > 0) {
        ops.push({ type: 'delete', pos: start, length: deleteLength });
    }
    
    if (insertText.length > 0) {
        ops.push({ type: 'insert', pos: start, text: insertText });
    }
    
    return ops;
}

class CodeHighlighter {
    static highlight(code, language) {
        let highlighted = this.escapeHtml(code);
        
        if (language === 'javascript') {
            highlighted = this.highlightJavaScript(highlighted);
        } else if (language === 'python') {
            highlighted = this.highlightPython(highlighted);
        }
        
        return highlighted;
    }
    
    static escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    static highlightJavaScript(code) {
        const keywords = /\b(?:const|let|var|function|return|if|else|for|while|class|new|this|async|await|import|export|default|try|catch|finally|throw|typeof|instanceof)\b/g;
        code = code.replace(keywords, '<span class="keyword">$&</span>');
        
        const strings = /(["'`])(?:(?!\1)[^\\]|\\.)*\1/g;
        code = code.replace(strings, '<span class="string">$&</span>');
        
        const comments = /(\/\/.*$)|(\/\*[\s\S]*?\*\/)/gm;
        code = code.replace(comments, '<span class="comment">$&</span>');
        
        const numbers = /\b\d+\.?\d*\b/g;
        code = code.replace(numbers, '<span class="number">$&</span>');
        
        const functions = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
        code = code.replace(functions, '<span class="function">$1</span>(');
        
        return code;
    }
    
    static highlightPython(code) {
        const keywords = /\b(?:def|class|return|if|else|elif|for|while|import|from|as|try|except|finally|raise|with|lambda|yield|global|nonlocal|assert|pass|break|continue)\b/g;
        code = code.replace(keywords, '<span class="keyword">$&</span>');
        
        const builtins = /\b(?:print|len|range|str|int|float|list|dict|set|tuple|bool|type|isinstance|abs|sum|min|max|sorted|map|filter|zip|enumerate|input|open|ord|chr|hex|bin|oct|round|pow)\b/g;
        code = code.replace(builtins, '<span class="builtin">$&</span>');
        
        const strings = /(["'])(?:(?!\1)[^\\]|\\.)*\1|""".*?"""|'''.*?'''/gs;
        code = code.replace(strings, '<span class="string">$&</span>');
        
        const comments = /(#.*$)/gm;
        code = code.replace(comments, '<span class="comment">$&</span>');
        
        const numbers = /\b\d+\.?\d*\b/g;
        code = code.replace(numbers, '<span class="number">$&</span>');
        
        const functions = /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g;
        code = code.replace(functions, '<span class="function">$1</span>(');
        
        return code;
    }
}

class CollaborationClient {
    constructor(sessionId, userId, nickname) {
        this.sessionId = sessionId;
        this.userId = userId;
        this.nickname = nickname;
        this.document = '';
        this.version = 0;
        this.pendingOps = [];
        this.pollingInterval = null;
        this.heartbeatInterval = null;
        this.editor = document.getElementById('editor');
        this.highlightDiv = document.getElementById('code-highlight');
        this.userList = document.getElementById('user-list');
        this.historySlider = document.getElementById('history-slider');
        this.currentVersionEl = document.getElementById('current-version');
        this.historyList = document.getElementById('history-list');
        this.languageSelect = document.getElementById('language-select');
        this.isReplayMode = false;
        
        this.lastText = '';
        this.setupEventListeners();
    }
    
    async initialize() {
        try {
            const response = await fetch(`/api/session/${this.sessionId}/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    userId: this.userId,
                    nickname: this.nickname
                })
            });
            
            const data = await response.json();
            this.document = data.document;
            this.version = data.version;
            this.editor.value = this.document;
            this.lastText = this.document;
            
            this.updateHighlight();
            this.syncScroll();
            this.startPolling();
            this.startHeartbeat();
            
            document.getElementById('current-session-id').textContent = this.sessionId;
            
        } catch (error) {
            console.error('Failed to join session:', error);
            alert('无法加入会话，请检查会话ID是否正确');
            window.location.href = '/';
        }
    }
    
    setupEventListeners() {
        this.editor.addEventListener('input', () => this.handleInput());
        this.editor.addEventListener('scroll', () => this.syncScroll());
        this.languageSelect.addEventListener('change', () => this.updateHighlight());
        
        document.getElementById('leave-btn').addEventListener('click', () => {
            this.stop();
            window.location.href = '/';
        });
        
        this.historySlider.addEventListener('input', (e) => {
            this.currentVersionEl.textContent = e.target.value;
        });
        
        document.getElementById('replay-btn').addEventListener('click', () => {
            this.replayToVersion(parseInt(this.historySlider.value));
        });
    }
    
    handleInput() {
        if (this.isReplayMode) return;
        
        const currentText = this.editor.value;
        const ops = computeDiff(this.lastText, currentText, this.editor.selectionStart);
        
        if (ops && ops.length > 0) {
            for (const op of ops) {
                this.sendOp(op);
            }
        }
        
        this.lastText = currentText;
        this.updateHighlight();
    }
    
    async sendOp(op) {
        const localOp = {
            op: op,
            baseVersion: this.version,
            userId: this.userId
        };
        
        this.document = OTEngine.apply(this.document, op);
        
        try {
            const response = await fetch(`/api/session/${this.sessionId}/op`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(localOp)
            });
            
            const data = await response.json();
            this.version = data.newVersion;
            
        } catch (error) {
            console.error('Failed to send operation:', error);
        }
    }
    
    startPolling() {
        this.polling = true;
        this.poll();
    }
    
    async poll() {
        if (!this.polling) return;
        
        try {
            const response = await fetch(`/api/session/${this.sessionId}/ops?since=${this.version}`);
            const data = await response.json();
            
            if (data.operations && data.operations.length > 0) {
                for (const op of data.operations) {
                    if (op.userId !== this.userId) {
                        const serverOp = {
                            type: op.type,
                            pos: op.pos,
                            text: op.text,
                            length: op.length
                        };
                        this.document = OTEngine.apply(this.document, serverOp);
                    }
                }
                
                this.version = data.version;
                this.lastText = this.document;
                this.editor.value = this.document;
                this.updateHighlight();
                this.syncScroll();
                this.updateHistoryUI(data.operations);
            }
            
            this.fetchUsers();
            
        } catch (error) {
            console.error('Polling error:', error);
        }
        
        setTimeout(() => this.poll(), 0);
    }
    
    async fetchUsers() {
        try {
            const response = await fetch(`/api/session/${this.sessionId}/users`);
            const data = await response.json();
            this.updateUserList(data.users);
        } catch (error) {
            console.error('Failed to fetch users:', error);
        }
    }
    
    updateUserList(users) {
        this.userList.innerHTML = users.map(user => `
            <div class="user-item">
                <div class="user-avatar">${user.nickname.charAt(0).toUpperCase()}</div>
                <span class="user-name">${user.nickname}${user.id === this.userId ? ' (你)' : ''}</span>
            </div>
        `).join('');
    }
    
    updateHistoryUI(ops) {
        this.historySlider.max = this.version;
        this.historySlider.value = this.version;
        this.currentVersionEl.textContent = this.version;
        
        const recentOps = ops.slice(-10);
        const historyHtml = recentOps.map(op => `
            <div class="history-item">
                #${op.index}: ${op.type === 'insert' ? '插入' : '删除'} ${op.type === 'insert' ? `"${op.text.slice(0, 20)}..."` : `长度 ${op.length}`}
            </div>
        `).reverse().join('');
        
        this.historyList.innerHTML = historyHtml;
    }
    
    async replayToVersion(targetVersion) {
        try {
            const response = await fetch(`/api/session/${this.sessionId}/replay/${targetVersion}`);
            const data = await response.json();
            
            this.isReplayMode = true;
            this.editor.value = data.document;
            this.lastText = data.document;
            this.updateHighlight();
            
            setTimeout(() => {
                this.isReplayMode = false;
                this.document = data.document;
                this.version = data.version;
            }, 100);
            
        } catch (error) {
            console.error('Failed to replay history:', error);
        }
    }
    
    startHeartbeat() {
        this.heartbeatInterval = setInterval(() => this.sendHeartbeat(), 10000);
        this.sendHeartbeat();
    }
    
    async sendHeartbeat() {
        try {
            await fetch(`/api/session/${this.sessionId}/heartbeat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: this.userId })
            });
        } catch (error) {
            console.error('Heartbeat error:', error);
        }
    }
    
    updateHighlight() {
        const language = this.languageSelect.value;
        const code = this.editor.value;
        this.highlightDiv.innerHTML = CodeHighlighter.highlight(code, language);
        this.syncScroll();
    }
    
    syncScroll() {
        this.highlightDiv.scrollTop = this.editor.scrollTop;
        this.highlightDiv.scrollLeft = this.editor.scrollLeft;
    }
    
    stop() {
        this.polling = false;
        if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    }
}

let client = null;

async function createSession(nickname) {
    try {
        const response = await fetch('/api/session', { method: 'POST' });
        const data = await response.json();
        const sessionId = data.sessionId;
        const userId = generateUserId();
        
        localStorage.setItem('collab_session_id', sessionId);
        localStorage.setItem('collab_user_id', userId);
        localStorage.setItem('collab_nickname', nickname);
        
        window.location.href = `/editor.html?session=${sessionId}`;
    } catch (error) {
        console.error('Failed to create session:', error);
        alert('创建会话失败，请重试');
    }
}

async function joinSession(sessionId, nickname) {
    const userId = generateUserId();
    
    localStorage.setItem('collab_session_id', sessionId);
    localStorage.setItem('collab_user_id', userId);
    localStorage.setItem('collab_nickname', nickname);
    
    window.location.href = `/editor.html?session=${sessionId}`;
}

function initHomePage() {
    const createBtn = document.getElementById('create-btn');
    const joinBtn = document.getElementById('join-btn');
    
    createBtn.addEventListener('click', () => {
        const nickname = document.getElementById('nickname-create').value.trim();
        if (!nickname) {
            alert('请输入昵称');
            return;
        }
        createSession(nickname);
    });
    
    joinBtn.addEventListener('click', () => {
        const nickname = document.getElementById('nickname-join').value.trim();
        const sessionId = document.getElementById('session-id').value.trim().toUpperCase();
        
        if (!nickname) {
            alert('请输入昵称');
            return;
        }
        if (!sessionId || sessionId.length !== 6) {
            alert('请输入有效的6位会话ID');
            return;
        }
        joinSession(sessionId, nickname);
    });
    
    document.getElementById('nickname-create').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') createBtn.click();
    });
    
    document.getElementById('session-id').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') joinBtn.click();
    });
}

function initEditorPage() {
    const urlParams = new URLSearchParams(window.location.search);
    const sessionId = urlParams.get('session') || localStorage.getItem('collab_session_id');
    const userId = localStorage.getItem('collab_user_id');
    const nickname = localStorage.getItem('collab_nickname');
    
    if (!sessionId || !userId || !nickname) {
        window.location.href = '/';
        return;
    }
    
    client = new CollaborationClient(sessionId, userId, nickname);
    client.initialize();
}

document.addEventListener('DOMContentLoaded', () => {
    if (document.body.classList.contains('home-page')) {
        initHomePage();
    } else if (document.body.classList.contains('editor-page')) {
        initEditorPage();
    }
});

window.addEventListener('beforeunload', () => {
    if (client) {
        client.stop();
    }
});
