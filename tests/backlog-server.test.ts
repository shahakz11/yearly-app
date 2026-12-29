import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import http from 'http';
import path from 'path';

const BACKLOG_DIR = path.resolve(__dirname, '..', 'private', 'backlog-manager');
const SERVER_PATH = path.join(BACKLOG_DIR, 'server.cjs');
const BACKLOG_PATH = path.join(BACKLOG_DIR, 'BACKLOG.md');
const CONFIG_PATH = path.join(BACKLOG_DIR, 'backlog-config.json');
const UPLOADS_DIR = path.join(BACKLOG_DIR, 'public', 'uploads');

const hasBacklogServer =
  fs.existsSync(SERVER_PATH) && fs.existsSync(BACKLOG_PATH) && fs.existsSync(CONFIG_PATH);

type BacklogServerModule = {
  LOOPBACK_HOST: string;
  MAX_JSON_BODY_BYTES: number;
  MAX_UPLOAD_BYTES: number;
  MAX_UPLOAD_BODY_BYTES: number;
  PayloadTooLargeError: new (
    maxBytes: number,
    message?: string
  ) => Error & {
    statusCode: number;
    code: string;
    maxBytes: number;
  };
  readJsonBody: (req: unknown, maxBytes: number) => Promise<unknown>;
  findFreePort: (startPort: number) => Promise<number>;
  isValidHost: (hostHeader: string | undefined, port: number) => boolean;
  isAllowedSameOriginRequest: (
    req: { headers: Record<string, string | undefined> },
    port: number
  ) => boolean;
  UPLOAD_MIME_TYPES: Record<string, string>;
  validateUploadPayload: (
    payload: unknown
  ) =>
    | { ok: true; safeExt: string; normalizedMime: string; buffer: Buffer; isVideo: boolean }
    | { ok: false; statusCode: number; error: string };
};

const backlogServer: BacklogServerModule | null = hasBacklogServer
  ? (require(SERVER_PATH) as BacklogServerModule)
  : null;

interface HttpResponse {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function httpRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
  body?: string
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let resolved = false;
    let responseStarted = false;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        responseStarted = true;
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolved = true;
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: data,
          });
        });
      }
    );

    let writeError: NodeJS.ErrnoException | null = null;
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (resolved) return;
      // When the server rejects an oversized request early with 413 + Connection: close,
      // the client write side may emit EPIPE/ECONNRESET before the 'response' event fires.
      if (err.code === 'EPIPE' || err.code === 'ECONNRESET') {
        writeError = err;
        return;
      }
      reject(err);
    });
    req.on('close', () => {
      if (!resolved && !responseStarted && writeError) {
        reject(writeError);
      }
    });
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function httpChunkedRequest(
  port: number,
  method: string,
  reqPath: string,
  headers: Record<string, string>,
  chunks: Buffer[]
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let resolved = false;
    let responseStarted = false;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          ...headers,
          'Transfer-Encoding': 'chunked',
        },
      },
      (res) => {
        responseStarted = true;
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolved = true;
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: data,
          });
        });
      }
    );

    let writeError: NodeJS.ErrnoException | null = null;
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (resolved) return;
      if (err.code === 'EPIPE' || err.code === 'ECONNRESET') {
        writeError = err;
        return;
      }
      reject(err);
    });
    req.on('close', () => {
      if (!resolved && !responseStarted && writeError) {
        reject(writeError);
      }
    });

    for (const chunk of chunks) {
      if (req.destroyed || req.writableEnded) break;
      req.write(chunk);
    }
    if (!req.destroyed && !req.writableEnded) {
      req.end();
    }
  });
}

function startBacklogServer(startPort: number): Promise<{ child: ChildProcess; port: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_PATH], {
      cwd: BACKLOG_DIR,
      env: { ...process.env, PORT: String(startPort) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(
          new Error(`Timed out starting backlog server.\nstdout: ${stdout}\nstderr: ${stderr}`)
        );
      }
    }, 10000);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const match = stdout.match(/http:\/\/localhost:(\d+)/);
      if (match && !settled) {
        settled = true;
        clearTimeout(timeout);
        resolve({ child, port: Number.parseInt(match[1], 10) });
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(
          new Error(`Backlog server exited prematurely with code ${code}.\nstderr: ${stderr}`)
        );
      }
    });
  });
}

const describeBacklog = hasBacklogServer ? describe : describe.skip;

describeBacklog('Backlog server loopback & same-origin hardening', () => {
  let child: ChildProcess | null = null;
  let port = 0;
  let originalBacklog = '';
  let originalConfig = '';
  const createdUploads: string[] = [];

  beforeAll(async () => {
    originalBacklog = fs.readFileSync(BACKLOG_PATH, 'utf8');
    originalConfig = fs.readFileSync(CONFIG_PATH, 'utf8');
    const started = await startBacklogServer(39100);
    child = started.child;
    port = started.port;
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      await new Promise<void>((resolve) => {
        child?.once('exit', () => resolve());
        child?.kill('SIGTERM');
      });
    }
    for (const filePath of createdUploads) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    fs.writeFileSync(BACKLOG_PATH, originalBacklog, 'utf8');
    fs.writeFileSync(CONFIG_PATH, originalConfig, 'utf8');
  });

  describe('validation helpers', () => {
    it('binds to IPv4 loopback only', () => {
      expect(backlogServer!.LOOPBACK_HOST).toBe('127.0.0.1');
    });

    it('validates Host header strictly against localhost:<port> and 127.0.0.1:<port>', () => {
      expect(backlogServer!.isValidHost('localhost:3030', 3030)).toBe(true);
      expect(backlogServer!.isValidHost('LOCALHOST:3030', 3030)).toBe(true);
      expect(backlogServer!.isValidHost('127.0.0.1:3030', 3030)).toBe(true);
      expect(backlogServer!.isValidHost('localhost:3031', 3030)).toBe(false);
      expect(backlogServer!.isValidHost('evil.example:3030', 3030)).toBe(false);
      expect(backlogServer!.isValidHost('localhost.evil.example:3030', 3030)).toBe(false);
      expect(backlogServer!.isValidHost(undefined, 3030)).toBe(false);
    });

    it('validates Origin and Sec-Fetch-Site headers strictly', () => {
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { origin: 'http://localhost:3030', 'sec-fetch-site': 'same-origin' } },
          3030
        )
      ).toBe(true);
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { origin: 'http://127.0.0.1:3030' } },
          3030
        )
      ).toBe(true);
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { origin: 'https://localhost:3030' } },
          3030
        )
      ).toBe(false);
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { origin: 'https://untrusted.example' } },
          3030
        )
      ).toBe(false);
      expect(backlogServer!.isAllowedSameOriginRequest({ headers: { origin: 'null' } }, 3030)).toBe(
        false
      );
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { 'sec-fetch-site': 'cross-site' } },
          3030
        )
      ).toBe(false);
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { 'sec-fetch-site': 'same-site' } },
          3030
        )
      ).toBe(false);
    });
  });

  describe('cross-origin and DNS rebinding rejection', () => {
    it('rejects cross-origin OPTIONS, GET, and POST requests with 403 and no CORS headers', async () => {
      const parsedConfig = JSON.parse(originalConfig);

      const optRes = await httpRequest(port, 'OPTIONS', '/api/tasks', {
        Host: `localhost:${port}`,
        Origin: 'https://untrusted.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      });
      expect(optRes.statusCode).toBe(403);
      expect(optRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(optRes.headers['access-control-allow-methods']).toBeUndefined();
      expect(optRes.headers['access-control-allow-headers']).toBeUndefined();

      const getRes = await httpRequest(port, 'GET', '/api/tasks', {
        Host: `localhost:${port}`,
        Origin: 'https://untrusted.example',
      });
      expect(getRes.statusCode).toBe(403);
      expect(getRes.headers['access-control-allow-origin']).toBeUndefined();

      const postConfigRes = await httpRequest(
        port,
        'POST',
        '/api/config',
        {
          Host: `localhost:${port}`,
          Origin: 'https://untrusted.example',
          'Content-Type': 'application/json',
        },
        JSON.stringify({ ...parsedConfig, verificationMarker: 'inert-cors-verify-marker' })
      );
      expect(postConfigRes.statusCode).toBe(403);
      expect(postConfigRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(fs.readFileSync(CONFIG_PATH, 'utf8')).toBe(originalConfig);

      const postTasksRes = await httpRequest(
        port,
        'POST',
        '/api/tasks',
        {
          Host: `localhost:${port}`,
          Origin: 'https://untrusted.example',
          'Content-Type': 'application/json',
        },
        JSON.stringify([])
      );
      expect(postTasksRes.statusCode).toBe(403);
      expect(fs.readFileSync(BACKLOG_PATH, 'utf8')).toBe(originalBacklog);

      const uploadsBefore = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      const postUploadRes = await httpRequest(
        port,
        'POST',
        '/api/upload',
        {
          Host: `localhost:${port}`,
          Origin: 'https://untrusted.example',
          'Content-Type': 'application/json',
        },
        JSON.stringify({
          fileName: 'evil.png',
          mimeType: 'image/png',
          base64Data: 'iVBORw0KGgo=',
        })
      );
      expect(postUploadRes.statusCode).toBe(403);
      const uploadsAfter = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      expect(uploadsAfter).toEqual(uploadsBefore);
    });

    it('rejects /api/* and OPTIONS requests when Sec-Fetch-Site is present and not same-origin', async () => {
      const crossSiteGet = await httpRequest(port, 'GET', '/api/tasks', {
        Host: `localhost:${port}`,
        'Sec-Fetch-Site': 'cross-site',
      });
      expect(crossSiteGet.statusCode).toBe(403);

      const sameSitePost = await httpRequest(
        port,
        'POST',
        '/api/config',
        {
          Host: `localhost:${port}`,
          'Sec-Fetch-Site': 'same-site',
          'Content-Type': 'application/json',
        },
        originalConfig
      );
      expect(sameSitePost.statusCode).toBe(403);

      const noneOptions = await httpRequest(port, 'OPTIONS', '/api/tasks', {
        Host: `localhost:${port}`,
        'Sec-Fetch-Site': 'none',
      });
      expect(noneOptions.statusCode).toBe(403);
    });

    it('rejects DNS rebinding Host headers on both static and API routes', async () => {
      const rootRes = await httpRequest(port, 'GET', '/', {
        Host: `attacker.example:${port}`,
      });
      expect(rootRes.statusCode).toBe(403);

      const apiRes = await httpRequest(port, 'GET', '/api/tasks', {
        Host: `localhost.attacker.example:${port}`,
      });
      expect(apiRes.statusCode).toBe(403);
    });
  });

  describe('same-origin local UI functionality', () => {
    it('serves index.html on top-level navigation with Sec-Fetch-Site: none and valid Host', async () => {
      const res = await httpRequest(port, 'GET', '/', {
        Host: `localhost:${port}`,
        'Sec-Fetch-Site': 'none',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.body).toContain('<!DOCTYPE html>');
    });

    it('allows same-origin GET/POST on /api/tasks, /api/config, and /api/upload from localhost and 127.0.0.1', async () => {
      const getTasksRes = await httpRequest(port, 'GET', '/api/tasks', {
        Host: `localhost:${port}`,
        Origin: `http://localhost:${port}`,
        'Sec-Fetch-Site': 'same-origin',
      });
      expect(getTasksRes.statusCode).toBe(200);
      expect(getTasksRes.headers['access-control-allow-origin']).toBeUndefined();
      const tasks = JSON.parse(getTasksRes.body);
      expect(Array.isArray(tasks)).toBe(true);

      const postTasksRes = await httpRequest(
        port,
        'POST',
        '/api/tasks',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        JSON.stringify(tasks)
      );
      expect(postTasksRes.statusCode).toBe(200);

      const getConfigRes = await httpRequest(port, 'GET', '/api/config', {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        'Sec-Fetch-Site': 'same-origin',
      });
      expect(getConfigRes.statusCode).toBe(200);
      const config = JSON.parse(getConfigRes.body);
      expect(Array.isArray(config.columns)).toBe(true);

      const postConfigRes = await httpRequest(
        port,
        'POST',
        '/api/config',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        JSON.stringify(config)
      );
      expect(postConfigRes.statusCode).toBe(200);

      const postUploadRes = await httpRequest(
        port,
        'POST',
        '/api/upload',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        JSON.stringify({
          fileName: 'verify-pixel.png',
          mimeType: 'image/png',
          base64Data:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        })
      );
      expect(postUploadRes.statusCode).toBe(200);
      const uploaded = JSON.parse(postUploadRes.body) as {
        url: string;
        name: string;
        type: string;
      };
      expect(uploaded.url).toMatch(/^\/uploads\/attach-.*\.png$/);
      const uploadedFilePath = path.join(BACKLOG_DIR, 'public', uploaded.url.replace(/^\//, ''));
      createdUploads.push(uploadedFilePath);
      expect(fs.existsSync(uploadedFilePath)).toBe(true);
    });
  });

  describe('request body and upload size limits', () => {
    it('exports expected size limit constants and enforces them in readJsonBody', async () => {
      expect(backlogServer!.MAX_JSON_BODY_BYTES).toBe(1 * 1024 * 1024);
      expect(backlogServer!.MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
      expect(backlogServer!.MAX_UPLOAD_BODY_BYTES).toBe(14 * 1024 * 1024);

      // Rejects immediately when Content-Length exceeds maxBytes
      const oversizedHeaderReq = Object.assign(new EventEmitter(), {
        headers: { 'content-length': '2048' },
        pause: jest.fn(),
      });
      await expect(backlogServer!.readJsonBody(oversizedHeaderReq, 1024)).rejects.toMatchObject({
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(oversizedHeaderReq.pause).toHaveBeenCalledTimes(1);
      // Emitting an error after pause/teardown must not throw an unhandled error
      expect(() => oversizedHeaderReq.emit('error', new Error('aborted'))).not.toThrow();

      // Rejects chunked streams without Content-Length when received bytes exceed maxBytes
      const chunkedReq = Object.assign(new EventEmitter(), {
        headers: {},
        pause: jest.fn(),
      });
      const promise = backlogServer!.readJsonBody(chunkedReq, 16);
      chunkedReq.emit('data', Buffer.from('{"a":"1234567890'));
      chunkedReq.emit('data', Buffer.from('1234567890"}'));
      await expect(promise).rejects.toMatchObject({
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(chunkedReq.pause).toHaveBeenCalledTimes(1);
      expect(() => chunkedReq.emit('error', new Error('reset'))).not.toThrow();
    });

    it('rejects oversized POST /api/tasks requests with 413 (Content-Length and chunked) without modifying BACKLOG.md', async () => {
      const backlogBefore = fs.readFileSync(BACKLOG_PATH, 'utf8');
      const fiveMiBPayload = JSON.stringify([
        { id: '999', title: 'A'.repeat(5 * 1024 * 1024), status: 'backlog' },
      ]);

      const clRes = await httpRequest(
        port,
        'POST',
        '/api/tasks',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(fiveMiBPayload)),
        },
        fiveMiBPayload
      );
      expect(clRes.statusCode).toBe(413);
      expect(fs.readFileSync(BACKLOG_PATH, 'utf8')).toBe(backlogBefore);

      // Chunked transfer encoding without Content-Length (> 1 MiB)
      const chunk = Buffer.alloc(256 * 1024, 'x');
      const chunkedRes = await httpChunkedRequest(
        port,
        'POST',
        '/api/tasks',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        [Buffer.from('["'), chunk, chunk, chunk, chunk, chunk, Buffer.from('"]')]
      );
      expect(chunkedRes.statusCode).toBe(413);
      expect(fs.readFileSync(BACKLOG_PATH, 'utf8')).toBe(backlogBefore);
    });

    it('rejects oversized POST /api/config requests with 413 (Content-Length and chunked) without modifying backlog-config.json', async () => {
      const configBefore = fs.readFileSync(CONFIG_PATH, 'utf8');
      const fiveMiBPayload = JSON.stringify({
        padding: 'B'.repeat(5 * 1024 * 1024),
      });

      const clRes = await httpRequest(
        port,
        'POST',
        '/api/config',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(fiveMiBPayload)),
        },
        fiveMiBPayload
      );
      expect(clRes.statusCode).toBe(413);
      expect(fs.readFileSync(CONFIG_PATH, 'utf8')).toBe(configBefore);

      const chunk = Buffer.alloc(256 * 1024, 'y');
      const chunkedRes = await httpChunkedRequest(
        port,
        'POST',
        '/api/config',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        [Buffer.from('{"p":"'), chunk, chunk, chunk, chunk, chunk, Buffer.from('"}')]
      );
      expect(chunkedRes.statusCode).toBe(413);
      expect(fs.readFileSync(CONFIG_PATH, 'utf8')).toBe(configBefore);
    });

    it('rejects 12 MiB POST /api/upload payload with 413 and writes 0 files to public/uploads/', async () => {
      const uploadsBefore = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      const uploadBase64 = Buffer.alloc(12 * 1024 * 1024, 'A').toString('base64');
      const uploadPayload = JSON.stringify({
        fileName: 'canary.txt',
        mimeType: 'text/plain',
        base64Data: uploadBase64,
      });

      const res = await httpRequest(
        port,
        'POST',
        '/api/upload',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(uploadPayload)),
        },
        uploadPayload
      );
      expect(res.statusCode).toBe(413);

      const uploadsAfter = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      expect(uploadsAfter).toEqual(uploadsBefore);
    });

    it('rejects POST /api/upload when JSON body is under 14 MiB but decoded buffer exceeds 10 MiB', async () => {
      const uploadsBefore = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      // 10.1 MiB raw -> ~13.47 MiB base64 (under 14 MiB JSON cap, over 10 MiB decoded cap)
      const decodedBytes = Math.floor(10.1 * 1024 * 1024);
      const uploadBase64 = Buffer.alloc(decodedBytes, 'B').toString('base64');
      const uploadPayload = JSON.stringify({
        fileName: 'over-decoded-limit.png',
        mimeType: 'image/png',
        base64Data: uploadBase64,
      });
      expect(Buffer.byteLength(uploadPayload)).toBeLessThan(backlogServer!.MAX_UPLOAD_BODY_BYTES);

      const res = await httpRequest(
        port,
        'POST',
        '/api/upload',
        {
          Host: `localhost:${port}`,
          Origin: `http://localhost:${port}`,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(uploadPayload)),
        },
        uploadPayload
      );
      expect(res.statusCode).toBe(413);

      const uploadsAfter = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : [];
      expect(uploadsAfter).toEqual(uploadsBefore);
    });

    it('continues serving valid requests cleanly after rejecting oversized payloads', async () => {
      const res = await httpRequest(port, 'GET', '/api/config', {
        Host: `localhost:${port}`,
        Origin: `http://localhost:${port}`,
        'Sec-Fetch-Site': 'same-origin',
      });
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(JSON.parse(res.body).columns)).toBe(true);
    });
  });

  describe('upload allowlist and /uploads/ header hardening', () => {
    const validPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validMp4Base64 = Buffer.from('00000018667479706d703432', 'hex').toString('base64');

    function sameOriginUploadHeaders(): Record<string, string> {
      return {
        Host: `localhost:${port}`,
        Origin: `http://localhost:${port}`,
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json',
      };
    }

    it('restricts UPLOAD_MIME_TYPES strictly to safe raster images and videos', () => {
      expect(Object.keys(backlogServer!.UPLOAD_MIME_TYPES).sort()).toEqual([
        '.gif',
        '.jpeg',
        '.jpg',
        '.mov',
        '.mp4',
        '.ogv',
        '.png',
        '.webm',
        '.webp',
      ]);
      expect(backlogServer!.UPLOAD_MIME_TYPES['.html']).toBeUndefined();
      expect(backlogServer!.UPLOAD_MIME_TYPES['.svg']).toBeUndefined();
      expect(backlogServer!.UPLOAD_MIME_TYPES['.js']).toBeUndefined();
      expect(backlogServer!.MAX_UPLOAD_BYTES).toBeGreaterThan(0);
    });

    it('rejects active web content uploads (.html, .svg, .js, uppercase, double extensions, missing fileName) with 415', async () => {
      const marker = '<div data-canary="1" >Canary</div>';
      const htmlBase64 = Buffer.from(marker, 'utf8').toString('base64');
      const svgBase64 = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        'utf8'
      ).toString('base64');
      const jsBase64 = Buffer.from('console.log("canary");', 'utf8').toString('base64');

      const rejectedPayloads = [
        { fileName: 'canary.html', mimeType: 'text/html', base64Data: htmlBase64 },
        { fileName: 'CANARY.HTML', mimeType: 'text/html', base64Data: htmlBase64 },
        { fileName: 'image.png.html', mimeType: 'text/html', base64Data: htmlBase64 },
        { fileName: 'image.png.html', mimeType: 'image/png', base64Data: validPngBase64 },
        { fileName: 'vector.svg', mimeType: 'image/svg+xml', base64Data: svgBase64 },
        { fileName: 'VECTOR.SVG', mimeType: 'image/svg+xml', base64Data: svgBase64 },
        { fileName: 'script.js', mimeType: 'text/javascript', base64Data: jsBase64 },
        { fileName: 'script.js', mimeType: 'application/javascript', base64Data: jsBase64 },
        { mimeType: 'text/html', base64Data: htmlBase64 },
        { mimeType: 'image/svg+xml', base64Data: svgBase64 },
        { fileName: 'spoof.png', mimeType: 'text/html', base64Data: htmlBase64 },
        {
          fileName: 'spoof.png',
          mimeType: 'image/png',
          base64Data: `data:text/html;base64,${htmlBase64}`,
        },
      ];

      const uploadsBefore = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR).sort() : [];

      for (const payload of rejectedPayloads) {
        const res = await httpRequest(
          port,
          'POST',
          '/api/upload',
          sameOriginUploadHeaders(),
          JSON.stringify(payload)
        );
        expect(res.statusCode).toBe(415);
      }

      const uploadsAfter = fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR).sort() : [];
      expect(uploadsAfter).toEqual(uploadsBefore);
    });

    it('rejects malformed or oversized upload payloads with 400 or 413', async () => {
      const invalidJsonRes = await httpRequest(
        port,
        'POST',
        '/api/upload',
        sameOriginUploadHeaders(),
        '{not-valid-json'
      );
      expect(invalidJsonRes.statusCode).toBe(400);

      const missingFieldsRes = await httpRequest(
        port,
        'POST',
        '/api/upload',
        sameOriginUploadHeaders(),
        JSON.stringify({ fileName: 'empty.png', mimeType: 'image/png' })
      );
      expect(missingFieldsRes.statusCode).toBe(400);

      const oversizedBuffer = Buffer.alloc(backlogServer!.MAX_UPLOAD_BYTES + 1024, 0x41);
      const oversizedRes = await httpRequest(
        port,
        'POST',
        '/api/upload',
        sameOriginUploadHeaders(),
        JSON.stringify({
          fileName: 'too-large.png',
          mimeType: 'image/png',
          base64Data: oversizedBuffer.toString('base64'),
        })
      );
      expect(oversizedRes.statusCode).toBe(413);
    });

    it('accepts valid .png, .mp4, uppercase .JPG, and extensionless image/webp uploads and serves them with nosniff and sandbox CSP', async () => {
      const cases = [
        {
          payload: {
            fileName: 'valid.png',
            mimeType: 'image/png',
            base64Data: `data:image/png;base64,${validPngBase64}`,
          },
          expectedExt: '.png',
          expectedType: 'image',
          expectedMime: 'image/png',
        },
        {
          payload: {
            fileName: 'clip.mp4',
            mimeType: 'video/mp4',
            base64Data: `data:video/mp4;base64,${validMp4Base64}`,
          },
          expectedExt: '.mp4',
          expectedType: 'video',
          expectedMime: 'video/mp4',
        },
        {
          payload: {
            fileName: 'PHOTO.JPG',
            mimeType: 'image/jpeg',
            base64Data: validPngBase64,
          },
          expectedExt: '.jpg',
          expectedType: 'image',
          expectedMime: 'image/jpeg',
        },
        {
          payload: {
            mimeType: 'image/webp',
            base64Data: validPngBase64,
          },
          expectedExt: '.webp',
          expectedType: 'image',
          expectedMime: 'image/webp',
        },
      ];

      for (const testCase of cases) {
        const uploadRes = await httpRequest(
          port,
          'POST',
          '/api/upload',
          sameOriginUploadHeaders(),
          JSON.stringify(testCase.payload)
        );
        expect(uploadRes.statusCode).toBe(200);
        const uploaded = JSON.parse(uploadRes.body) as { url: string; name: string; type: string };
        expect(uploaded.type).toBe(testCase.expectedType);
        expect(uploaded.url.endsWith(testCase.expectedExt)).toBe(true);

        const uploadedFilePath = path.join(BACKLOG_DIR, 'public', uploaded.url.replace(/^\//, ''));
        createdUploads.push(uploadedFilePath);
        expect(fs.existsSync(uploadedFilePath)).toBe(true);

        const getRes = await httpRequest(port, 'GET', uploaded.url, {
          Host: `localhost:${port}`,
        });
        expect(getRes.statusCode).toBe(200);
        expect(getRes.headers['content-type']).toBe(testCase.expectedMime);
        expect(getRes.headers['x-content-type-options']).toBe('nosniff');
        expect(getRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
        expect(getRes.headers['content-disposition']).toBeUndefined();
      }
    });

    it('never serves pre-existing .html, .svg, or .js files in public/uploads/ inline as active content', async () => {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const fixtures = [
        { name: 'preexisting-canary.html', content: '<div data-canary="1" >Canary</div>' },
        {
          name: 'preexisting-canary.svg',
          content: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        },
        { name: 'preexisting-canary.js', content: 'window.__xss = true;' },
      ];

      for (const fixture of fixtures) {
        const fixturePath = path.join(UPLOADS_DIR, fixture.name);
        fs.writeFileSync(fixturePath, fixture.content, 'utf8');
        createdUploads.push(fixturePath);

        const getRes = await httpRequest(port, 'GET', `/uploads/${fixture.name}`, {
          Host: `localhost:${port}`,
        });
        expect(getRes.statusCode).toBe(200);
        expect(getRes.headers['content-type']).toBe('application/octet-stream');
        expect(getRes.headers['content-disposition']).toBe('attachment');
        expect(getRes.headers['x-content-type-options']).toBe('nosniff');
        expect(getRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      }
    });
  });
});
