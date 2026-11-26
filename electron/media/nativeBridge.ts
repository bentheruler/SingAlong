import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { BridgeMessage, IMediaBridge, MediaControlCommand } from './types';

export interface NativeMediaBridgeOptions {
  executablePath?: string;
  maxRestarts?: number;
}

const RESTART_BACKOFF_MS = [1000, 3000, 6000];

export function resolveBridgeExecutablePath(customPath?: string): string {
  if (customPath) return customPath;

  const candidates = [
    path.resolve(__dirname, '../../dist-native/gsmtc-bridge.exe'),
    path.resolve(process.cwd(), 'dist-native/gsmtc-bridge.exe'),
  ];

  // Electron packaged resources path if available
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resPath) {
    candidates.unshift(path.join(resPath, 'dist-native', 'gsmtc-bridge.exe'));
  }

  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

export class NativeMediaBridge extends EventEmitter implements IMediaBridge {
  private readonly executablePath: string;
  private readonly maxRestarts: number;
  private child: ChildProcessWithoutNullStreams | null = null;
  private lineBuffer = '';
  private stopping = false;
  private restartCount = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private readyReceived = false;

  constructor(options: NativeMediaBridgeOptions = {}) {
    super();
    this.executablePath = resolveBridgeExecutablePath(options.executablePath);
    this.maxRestarts = options.maxRestarts ?? 3;
  }

  public start(): void {
    if (this.child) return;
    this.stopping = false;
    this.clearRestartTimer();

    if (process.platform !== 'win32') {
      this.emit('error', new Error('Windows GSMTC media detection is only supported on Windows.'));
      return;
    }

    if (!fs.existsSync(this.executablePath)) {
      this.emit(
        'error',
        new Error(
          `Native media bridge binary missing at ${this.executablePath}. Run "npm run build:native" to build it.`
        )
      );
      return;
    }

    this.spawnBridge();
  }

  public stop(): void {
    this.stopping = true;
    this.clearRestartTimer();
    this.restartCount = 0;

    if (!this.child) return;

    const proc = this.child;
    this.child = null;
    this.lineBuffer = '';

    try {
      proc.stdin.write('{"type":"shutdown"}\n');
      proc.stdin.end();
    } catch {
      // Ignore pipe write errors on shutdown
    }

    const forceKillTimer = setTimeout(() => {
      try {
        if (!proc.killed) {
          proc.kill();
        }
      } catch {
        // Already exited
      }
    }, 600);
    forceKillTimer.unref();
  }

  public refresh(): void {
    if (!this.child) {
      this.restartCount = 0;
      this.start();
      return;
    }

    try {
      this.child.stdin.write('{"type":"refresh"}\n');
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }

  public sendControl(command: MediaControlCommand): boolean {
    if (!this.child) return false;

    try {
      const payload = JSON.stringify({
        type: 'control',
        action: command.action,
        sessionId: command.sessionId ?? null,
        positionMs:
          typeof command.positionMs === 'number' ? Math.max(0, Math.round(command.positionMs)) : null,
      });
      this.child.stdin.write(`${payload}\n`);
      return true;
    } catch {
      return false;
    }
  }

  private spawnBridge(): void {
    this.readyReceived = false;
    this.lineBuffer = '';

    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(this.executablePath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
      return;
    }

    this.child = proc;

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk: string) => {
      this.handleStdoutChunk(chunk);
    });

    let stderrText = '';
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk: string) => {
      stderrText += chunk;
    });

    proc.on('error', (err: Error) => {
      if (this.child === proc) {
        this.child = null;
      }
      if (!this.stopping) {
        this.emit('error', err);
        this.scheduleRestart();
      }
    });

    proc.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.child === proc) {
        this.child = null;
      }
      if (this.stopping) return;

      const reason =
        stderrText.trim() ||
        `GSMTC bridge exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`;
      this.emit('error', new Error(reason));
      this.scheduleRestart();
    });
  }

  private handleStdoutChunk(chunk: string): void {
    this.lineBuffer += chunk;
    let newlineIndex = this.lineBuffer.indexOf('\n');

    while (newlineIndex !== -1) {
      const line = this.lineBuffer.slice(0, newlineIndex).trim();
      this.lineBuffer = this.lineBuffer.slice(newlineIndex + 1);
      if (line.length > 0) {
        this.parseLine(line);
      }
      newlineIndex = this.lineBuffer.indexOf('\n');
    }
  }

  private parseLine(line: string): void {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(line) as BridgeMessage;
    } catch {
      return;
    }

    if (msg.type === 'ready') {
      this.readyReceived = true;
      this.restartCount = 0;
      this.emit('ready');
      return;
    }

    if (msg.type === 'error') {
      this.emit('error', new Error(msg.message || msg.code || 'Unknown GSMTC bridge error'));
      return;
    }

    if (msg.type === 'snapshot') {
      if (this.readyReceived) {
        this.restartCount = 0;
      }
      this.emit('snapshot', msg);
    }
  }

  private scheduleRestart(): void {
    if (this.stopping || this.restartCount >= this.maxRestarts) {
      return;
    }

    const delayMs = RESTART_BACKOFF_MS[Math.min(this.restartCount, RESTART_BACKOFF_MS.length - 1)];
    this.restartCount += 1;

    this.clearRestartTimer();
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping && !this.child) {
        this.spawnBridge();
      }
    }, delayMs);
    this.restartTimer.unref();
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}
