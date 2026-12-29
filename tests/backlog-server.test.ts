import { spawn, ChildProcess } from 'child_process';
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
  findFreePort: (startPort: number) => Promise<number>;
  isValidHost: (hostHeader: string | undefined, port: number) => boolean;
  isAllowedSameOriginRequest: (
    req: { headers: Record<string, string | undefined> },
    port: number
  ) => boolean;
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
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
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: data,
          });
        });
      }
    );

    req.on('error', reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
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
        reject(new Error(`Timed out starting backlog server.\nstdout: ${stdout}\nstderr: ${stderr}`));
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
        reject(new Error(`Backlog server exited prematurely with code ${code}.\nstderr: ${stderr}`));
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
      expect(
        backlogServer!.isAllowedSameOriginRequest(
          { headers: { origin: 'null' } },
          3030
        )
      ).toBe(false);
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
      const uploaded = JSON.parse(postUploadRes.body) as { url: string; name: string; type: string };
      expect(uploaded.url).toMatch(/^\/uploads\/attach-.*\.png$/);
      const uploadedFilePath = path.join(BACKLOG_DIR, 'public', uploaded.url.replace(/^\//, ''));
      createdUploads.push(uploadedFilePath);
      expect(fs.existsSync(uploadedFilePath)).toBe(true);
    });
  });
});
