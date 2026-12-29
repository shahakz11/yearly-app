const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');

const BACKLOG_PATH = path.join(__dirname, 'BACKLOG.md');
const CONFIG_PATH = path.join(__dirname, 'backlog-config.json');
const DEFAULT_PORT = parseInt(process.env.PORT || process.argv[2] || '3030', 10);
const LOOPBACK_HOST = '127.0.0.1';

// ── Port auto-detection ──────────────────────────────────────────────────────
function findFreePort(startPort) {
    return new Promise((resolve, reject) => {
        function tryPort(port) {
            if (port > startPort + 20) {
                reject(new Error(`No free port found between ${startPort} and ${port - 1}`));
                return;
            }
            const tester = net.createServer();
            tester.once('error', () => tryPort(port + 1));
            tester.once('listening', () => {
                tester.close(() => resolve(port));
            });
            tester.listen(port, LOOPBACK_HOST);
        }
        tryPort(startPort);
    });
}

// ── Config ───────────────────────────────────────────────────────────────────
function getConfig() {
    if (fs.existsSync(CONFIG_PATH)) {
        return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
    return {
        columns: [
            { id: 'backlog', title: '📥 BACKLOG' },
            { id: 'todo', title: '📋 TO DO' },
            { id: 'in-progress', title: '🚧 IN PROGRESS' },
            { id: 'done', title: '✅ DONE' }
        ],
        assignees: ['Fullstack Developer', 'Frontend Developer', 'Backend Developer', 'Designer', 'DevOps', 'QA', 'Product Manager', 'Data Engineer'],
        types: ['Feature', 'Bug', 'Refactor', 'Task', 'Research'],
        priorities: ['Low', 'Moderate', 'High', 'Critical'],
        epics: ['Frontend', 'Backend', 'Infrastructure', 'Design', 'Analytics', 'Authentication', 'Payments', 'Performance', 'Security', 'General']
    };
}

function saveConfig(config) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

// ── Backlog Parser ───────────────────────────────────────────────────────────
function parseBacklog() {
    const config = getConfig();
    if (!fs.existsSync(BACKLOG_PATH)) return [];

    const content = fs.readFileSync(BACKLOG_PATH, 'utf8');
    const tasks = [];
    const lines = content.split('\n');
    let currentSection = '';

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        if (line.startsWith('### ')) {
            const sectionTitle = line.trim();
            const col = config.columns.find(c =>
                sectionTitle.includes(c.title.replace(/[^\w\s]/g, '').trim()) ||
                sectionTitle.includes(c.id.toUpperCase())
            );
            if (col) currentSection = col.id;
            continue;
        }

        const taskMatch = line.match(
            /^[-*]\s+(\*\*)?\[([ x])\]\s*\[ID:\s*(.*?)\]\s*\[P:\s*(.*?)\]\s*\[A:\s*(.*?)\]\s*\[E:\s*(.*?)\]\s*\[T:\s*(.*?)\](?:\s*\[STATUS:\s*(.*?)\])?\s*(.*?)\s*(\*\*)?$/
        );

        if (taskMatch && currentSection) {
            const isDone = taskMatch[2] === 'x';
            const id = taskMatch[3];
            const priority = taskMatch[4];
            const assignee = taskMatch[5];
            const epic = taskMatch[6];
            const type = taskMatch[7];
            const status_tag = taskMatch[8] || '';
            const title = taskMatch[9].trim();

            const task = {
                id: id.startsWith('#') ? id.substring(1) : id,
                title,
                status: currentSection,
                priority,
                assignee,
                epic,
                type,
                readyStatus: status_tag,
                spec: ''
            };

            let j = i + 1;
            while (j < lines.length) {
                const nextLine = lines[j].trim();
                const isColumnHeader = nextLine.startsWith('### ') &&
                    config.columns.some(c =>
                        nextLine.includes(c.title.replace(/[^\w\s]/g, '').trim()) ||
                        nextLine.includes(c.id.toUpperCase())
                    );

                if (nextLine.match(/^[-*]\s+(\*\*)?\[([ x])\]/) || isColumnHeader || nextLine === '---') {
                    break;
                }

                if (lines[j].trim() || lines[j].startsWith('  ') || lines[j].startsWith('\t')) {
                    task.spec += lines[j] + '\n';
                }
                j++;
            }
            i = j - 1;
            tasks.push(task);
        }
    }
    return tasks;
}

// ── Backlog Writer ───────────────────────────────────────────────────────────
function saveBacklog(taskArray) {
    const config = getConfig();
    const originalContent = fs.readFileSync(BACKLOG_PATH, 'utf8');
    const styleGuideHeader = originalContent.split('## 🛠️ ACTIVE BACKLOG')[0];

    let content = styleGuideHeader + '## 🛠️ ACTIVE BACKLOG\n\n';

    config.columns.forEach(sec => {
        content += `### ${sec.title}\n`;
        const filteredTasks = taskArray.filter(t => t.status === sec.id);

        filteredTasks.forEach(t => {
            const check = t.status === 'done' ? 'x' : ' ';
            const boldStr = t.status !== 'done' ? '**' : '';

            const statusTag = t.readyStatus && t.readyStatus.trim() ? ` [STATUS: ${t.readyStatus.trim()}]` : '';
            const idStr = t.id.startsWith('#') ? t.id : `#${t.id}`;

            content += `- ${boldStr}[${check}] [ID: ${idStr}] [P: ${t.priority}] [A: ${t.assignee}] [E: ${t.epic}] [T: ${t.type}]${statusTag} ${t.title}${boldStr}\n`;

            if (t.spec && t.spec.trim()) {
                content += t.spec.endsWith('\n') ? t.spec : t.spec + '\n';
            }
        });
        content += '\n';
    });

    fs.writeFileSync(BACKLOG_PATH, content, 'utf8');
}

// ── File Uploads ─────────────────────────────────────────────────────────────
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const UPLOAD_MIME_TYPES = Object.freeze({
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.ogv': 'video/ogg'
});

const MIME_TO_UPLOAD_EXT = Object.freeze({
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'video/ogg': '.ogv'
});

const MAX_JSON_BODY_BYTES = 1 * 1024 * 1024; // 1 MiB for /api/tasks and /api/config
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB decoded upload limit
const MAX_UPLOAD_BODY_BYTES = 14 * 1024 * 1024; // ~14 MiB JSON body limit for base64-encoded 10 MiB upload

const UPLOAD_SECURITY_HEADERS = Object.freeze({
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox"
});

const MIME_TYPES = Object.freeze({
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.ogv': 'video/ogg'
});

function validateUploadPayload(payload) {
    if (!payload || typeof payload !== 'object') {
        return { ok: false, statusCode: 400, error: 'Invalid upload payload' };
    }

    const { fileName, mimeType, base64Data } = payload;
    if (typeof base64Data !== 'string' || !base64Data.trim() || typeof mimeType !== 'string' || !mimeType.trim()) {
        return { ok: false, statusCode: 400, error: 'Missing base64Data or mimeType' };
    }

    const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
    const mimeExt = Object.prototype.hasOwnProperty.call(MIME_TO_UPLOAD_EXT, normalizedMime)
        ? MIME_TO_UPLOAD_EXT[normalizedMime]
        : null;
    if (!mimeExt) {
        return { ok: false, statusCode: 415, error: 'Unsupported media type' };
    }

    const trimmedName = typeof fileName === 'string' ? fileName.trim() : '';
    const rawExt = trimmedName ? path.extname(trimmedName).toLowerCase() : '';

    let safeExt;
    if (rawExt) {
        if (!Object.prototype.hasOwnProperty.call(UPLOAD_MIME_TYPES, rawExt)) {
            return { ok: false, statusCode: 415, error: 'Unsupported file extension' };
        }
        if (UPLOAD_MIME_TYPES[rawExt] !== normalizedMime) {
            return { ok: false, statusCode: 415, error: 'File extension does not match MIME type' };
        }
        safeExt = rawExt;
    } else {
        safeExt = mimeExt;
    }

    let rawBase64 = base64Data.trim();
    if (rawBase64.startsWith('data:')) {
        const dataUriMatch = rawBase64.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s);
        if (!dataUriMatch) {
            return { ok: false, statusCode: 400, error: 'Invalid base64 data URI' };
        }
        const dataUriMime = dataUriMatch[1].trim().toLowerCase();
        if (dataUriMime !== normalizedMime) {
            return { ok: false, statusCode: 415, error: 'Data URI MIME type does not match mimeType' };
        }
        rawBase64 = dataUriMatch[2];
    }

    const cleanBase64 = rawBase64.replace(/\s+/g, '');
    if (!cleanBase64) {
        return { ok: false, statusCode: 400, error: 'Empty upload payload' };
    }

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
        return { ok: false, statusCode: 400, error: 'Invalid base64 payload' };
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
        return { ok: false, statusCode: 413, error: 'Upload exceeds maximum allowed size' };
    }

    return {
        ok: true,
        safeExt,
        normalizedMime,
        buffer,
        isVideo: normalizedMime.startsWith('video/')
    };
}

// ── Request Validation ───────────────────────────────────────────────────────
function isValidHost(hostHeader, port) {
    if (typeof hostHeader !== 'string' || !port) return false;
    const normalized = hostHeader.toLowerCase();
    return normalized === `localhost:${port}` || normalized === `127.0.0.1:${port}`;
}

function isAllowedSameOriginRequest(req, port) {
    if (!port) return false;
    const allowedOrigins = new Set([
        `http://localhost:${port}`,
        `http://127.0.0.1:${port}`
    ]);

    const origin = req.headers.origin;
    if (origin !== undefined) {
        if (typeof origin !== 'string' || !allowedOrigins.has(origin)) {
            return false;
        }
    }

    const secFetchSite = req.headers['sec-fetch-site'];
    if (secFetchSite !== undefined && secFetchSite !== 'same-origin') {
        return false;
    }

    return true;
}

// ── Request Size Limits ──────────────────────────────────────────────────────
class PayloadTooLargeError extends Error {
    constructor(maxBytes, message) {
        super(message || `Payload Too Large: request exceeds limit of ${maxBytes} bytes`);
        this.name = 'PayloadTooLargeError';
        this.statusCode = 413;
        this.code = 'PAYLOAD_TOO_LARGE';
        this.maxBytes = maxBytes;
    }
}

function readJsonBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const chunks = [];
        let receivedBytes = 0;

        function cleanup() {
            req.removeListener('data', onData);
            req.removeListener('end', onEnd);
            req.removeListener('error', onError);
        }

        function failTooLarge() {
            if (settled) return;
            settled = true;
            chunks.length = 0;
            cleanup();
            // Swallow subsequent stream errors after pausing/tearing down oversized requests
            req.on('error', () => {});
            req.pause();
            reject(new PayloadTooLargeError(maxBytes));
        }

        const contentLengthHeader = req.headers && req.headers['content-length'];
        if (contentLengthHeader !== undefined) {
            const declaredLength = Number.parseInt(String(contentLengthHeader), 10);
            if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
                failTooLarge();
                return;
            }
        }

        function onData(chunk) {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            receivedBytes += buf.length;
            if (receivedBytes > maxBytes) {
                failTooLarge();
                return;
            }
            chunks.push(buf);
        }

        function onEnd() {
            if (settled) return;
            settled = true;
            cleanup();
            try {
                const rawBody = Buffer.concat(chunks, receivedBytes).toString('utf8');
                chunks.length = 0;
                resolve(JSON.parse(rawBody));
            } catch (err) {
                chunks.length = 0;
                reject(err);
            }
        }

        function onError(err) {
            if (settled) return;
            settled = true;
            chunks.length = 0;
            cleanup();
            reject(err);
        }

        req.on('data', onData);
        req.on('end', onEnd);
        req.on('error', onError);
    });
}

function sendErrorResponse(req, res, err) {
    if (res.headersSent || res.writableEnded) return;
    if (err instanceof PayloadTooLargeError || (err && err.statusCode === 413)) {
        const message = err.message || 'Payload Too Large';
        // Discard any already in-flight TCP bytes without buffering them in memory
        // so the client reliably reads the 413 response instead of hitting EPIPE/RST,
        // and close the socket once the stream finishes or after a short grace window.
        if (req && !req.destroyed) {
            req.on('error', () => {});
            req.resume();
            const destroyTimer = setTimeout(() => {
                if (!req.destroyed) {
                    req.destroy();
                }
            }, 250);
            if (typeof destroyTimer.unref === 'function') {
                destroyTimer.unref();
            }
            const clearTimer = () => clearTimeout(destroyTimer);
            req.once('end', () => {
                clearTimer();
                if (req.socket && !req.socket.destroyed) {
                    req.socket.end();
                }
            });
            res.once('close', clearTimer);
        }
        res.writeHead(413, {
            'Content-Type': 'text/plain',
            'Content-Length': Buffer.byteLength(message)
        });
        res.end(message);
        return;
    }
    if (err instanceof SyntaxError || (err && err.statusCode === 400)) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Invalid JSON body');
        return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(err && err.message ? err.message : 'Internal Server Error');
}

// ── HTTP Server ──────────────────────────────────────────────────────────────
let activePort = DEFAULT_PORT;

const server = http.createServer((req, res) => {
    const address = server.address();
    const listeningPort = (address && typeof address === 'object' && address.port) || activePort;

    if (!isValidHost(req.headers.host, listeningPort)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    const pathname = (req.url || '/').split('?')[0];
    const isApiRequest = pathname === '/api' || pathname.startsWith('/api/');

    if (req.method === 'OPTIONS' || isApiRequest) {
        if (!isAllowedSameOriginRequest(req, listeningPort)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
        }
    }

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.url === '/api/tasks' && req.method === 'GET') {
        try {
            const tasks = parseBacklog();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(tasks));
        } catch (err) {
            res.writeHead(500);
            res.end(err.message);
        }
    } else if (req.url === '/api/tasks' && req.method === 'POST') {
        readJsonBody(req, MAX_JSON_BODY_BYTES)
            .then(tasks => {
                saveBacklog(tasks);
                res.writeHead(200);
                res.end('Saved');
            })
            .catch(err => sendErrorResponse(req, res, err));
    } else if (req.url === '/api/config' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(getConfig()));
    } else if (req.url === '/api/config' && req.method === 'POST') {
        readJsonBody(req, MAX_JSON_BODY_BYTES)
            .then(config => {
                saveConfig(config);
                res.writeHead(200);
                res.end('Config Saved');
            })
            .catch(err => sendErrorResponse(req, res, err));
    } else if (pathname === '/api/upload' && req.method === 'POST') {
        readJsonBody(req, MAX_UPLOAD_BODY_BYTES)
            .then(payload => {
                const validation = validateUploadPayload(payload);
                if (!validation.ok) {
                    res.writeHead(validation.statusCode, { 'Content-Type': 'text/plain' });
                    res.end(validation.error);
                    return;
                }

                const uniqueName = `attach-${Date.now()}-${Math.random().toString(36).substring(2, 8)}${validation.safeExt}`;
                const targetPath = path.join(UPLOADS_DIR, uniqueName);
                fs.writeFileSync(targetPath, validation.buffer);

                const fileUrl = `/uploads/${uniqueName}`;
                const displayName = typeof payload.fileName === 'string' && payload.fileName.trim()
                    ? payload.fileName.trim()
                    : uniqueName;

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ url: fileUrl, name: displayName, type: validation.isVideo ? 'video' : 'image' }));
            })
            .catch(err => sendErrorResponse(req, res, err));
    } else {
        let reqPath = pathname;
        try { reqPath = decodeURIComponent(reqPath); } catch (e) { }
        const filePath = reqPath === '/' ? '/index.html' : reqPath;
        const basePath = path.join(__dirname, 'public');
        const fullPath = path.resolve(path.join(basePath, filePath));

        if (!fullPath.startsWith(basePath + path.sep) && fullPath !== basePath) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
        }

        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
            const content = fs.readFileSync(fullPath);
            const ext = path.extname(fullPath).toLowerCase();
            const isUploadPath = fullPath.startsWith(UPLOADS_DIR + path.sep);

            if (isUploadPath) {
                const uploadMime = Object.prototype.hasOwnProperty.call(UPLOAD_MIME_TYPES, ext)
                    ? UPLOAD_MIME_TYPES[ext]
                    : null;
                const headers = {
                    'Content-Type': uploadMime || 'application/octet-stream',
                    ...UPLOAD_SECURITY_HEADERS
                };
                if (!uploadMime) {
                    headers['Content-Disposition'] = 'attachment';
                }
                res.writeHead(200, headers);
                res.end(content);
            } else {
                const contentType = Object.prototype.hasOwnProperty.call(MIME_TYPES, ext)
                    ? MIME_TYPES[ext]
                    : 'application/octet-stream';
                res.writeHead(200, { 'Content-Type': contentType });
                res.end(content);
            }
        } else {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not Found');
        }
    }
});

// ── Start ─────────────────────────────────────────────────────────────────────
if (require.main === module) {
    findFreePort(DEFAULT_PORT).then(port => {
        activePort = port;
        server.listen(port, LOOPBACK_HOST, () => {
            const projectName = path.basename(path.resolve(__dirname, '..', '..'));
            console.log(`\n🗂  Backlog Server — ${projectName}`);
            console.log(`   ➜  http://localhost:${port}\n`);
        });
    }).catch(err => {
        console.error('Could not start backlog server:', err.message);
        process.exit(1);
    });
}

module.exports = {
    parseBacklog,
    saveBacklog,
    findFreePort,
    LOOPBACK_HOST,
    isValidHost,
    isAllowedSameOriginRequest,
    MAX_JSON_BODY_BYTES,
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_BODY_BYTES,
    PayloadTooLargeError,
    readJsonBody,
    UPLOAD_MIME_TYPES,
    validateUploadPayload
};
