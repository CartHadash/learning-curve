/**
 * A tap on the trackpad as the start box's mode changes (v0.3.0 design, A6). Electron has no haptic
 * call of its own, so a tiny Swift helper (native/haptic, built to resources/bin/lc-haptic) is
 * started the first time a tap is wanted and kept for the session. Every failure is silent: no
 * helper, no Force Touch trackpad or a helper that has died simply means no tap.
 */
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process'
import { ipcMain } from 'electron'

type Spawn = (bin: string) => Pick<ChildProcess, 'stdin' | 'on' | 'kill'>

export class Haptic {
  private child: ReturnType<Spawn> | null = null
  private failed = false

  constructor(
    private readonly bin: string,
    private readonly start: Spawn = (b) => nodeSpawn(b, [], { stdio: ['pipe', 'ignore', 'ignore'] })
  ) {}

  tap(): void {
    if (this.failed) return
    try {
      if (!this.child) {
        const child = this.start(this.bin)
        // A helper that can't start or that ends is not tried again this session.
        const stop = (): void => {
          this.failed = true
          this.child = null
        }
        child.on('error', stop)
        child.on('exit', stop)
        child.stdin?.on('error', () => undefined)
        this.child = child
      }
      this.child.stdin?.write('tap\n')
    } catch {
      this.failed = true
      this.child = null
    }
  }

  close(): void {
    const child = this.child
    this.child = null
    this.failed = true
    try {
      child?.stdin?.end('quit\n')
      child?.kill()
    } catch {
      // Already gone.
    }
  }
}

export function registerHapticHandlers(bin: string): Haptic {
  const haptic = new Haptic(bin)
  ipcMain.handle('haptic:tap', () => haptic.tap())
  return haptic
}
