import { app, dialog, powerMonitor, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'

/** How often a running app looks for a new release. */
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
/** Waking the Mac (or unlocking it) checks again when the last check is at least this old. */
const WAKE_CHECK_AFTER_MS = 60 * 60 * 1000

export interface UpdaterHooks {
  /** The window to show messages over, if one is open. */
  window(): BrowserWindow | null
  /** Tells the renderer an update is downloaded and waiting for a restart. */
  ready(version: string): void
  /** True while labels are being sent to the printer (no restart then). */
  printing(): boolean
}

/**
 * Updates from GitHub releases (electron-updater reads latest-mac.yml there). An update downloads
 * in the background and is installed when the user chooses Restart, or when they next quit. The
 * app never restarts by itself: the printer may be mid-job. Only packaged builds update; the
 * new build must be signed with the same Developer ID.
 */
export class Updater {
  private readonly updater = electronUpdater.autoUpdater
  private readyVersion: string | null = null
  private lastCheck = 0
  /** Set while a check started from the menu is running, so its result is shown. */
  private manual = false

  constructor(private readonly hooks: UpdaterHooks) {
    this.updater.autoDownload = true
    this.updater.autoInstallOnAppQuit = true
    this.updater.logger = console
    this.updater.on('update-downloaded', (info) => {
      this.readyVersion = info.version
      this.hooks.ready(info.version)
    })
    this.updater.on('update-available', (info) => {
      if (this.manual) {
        this.manual = false
        void this.say(
          `Sticker Foundry ${info.version} is downloading.`,
          'You’ll be asked to restart when it’s ready.'
        )
      }
    })
    this.updater.on('update-not-available', () => {
      if (this.manual) {
        this.manual = false
        void this.say(
          'Sticker Foundry is up to date.',
          `You have the latest version, ${app.getVersion()}.`
        )
      }
    })
    this.updater.on('error', (e) => {
      console.error('[update]', e)
      if (this.manual) {
        this.manual = false
        void this.say(
          'Could not check for updates.',
          'Check your internet connection and try again later.'
        )
      }
    })
  }

  /**
   * Checks now, every 4 hours, and on waking from sleep or unlocking when the last check is an
   * hour old or more. Does nothing outside a packaged build.
   */
  start(): void {
    if (!app.isPackaged) return
    this.check()
    setInterval(() => this.check(), CHECK_EVERY_MS)
    const onWake = (): void => {
      if (Date.now() - this.lastCheck >= WAKE_CHECK_AFTER_MS) this.check()
    }
    powerMonitor.on('resume', onWake)
    powerMonitor.on('unlock-screen', onWake)
  }

  private check(): void {
    // once one is downloaded, it waits for a restart; there's nothing more to fetch
    if (this.readyVersion) return
    this.lastCheck = Date.now()
    void this.updater.checkForUpdates().catch(() => {})
  }

  /** Check for Updates… in the app menu: says what it found. */
  checkNow(): void {
    if (!app.isPackaged) {
      void this.say(
        'Updates are checked in the installed app only.',
        'This is a development build.'
      )
      return
    }
    if (this.readyVersion) {
      this.hooks.ready(this.readyVersion)
      return
    }
    this.manual = true
    this.check()
  }

  /** Restarts into the downloaded update; false (and nothing happens) while printing. */
  install(): boolean {
    if (!this.readyVersion || this.hooks.printing()) return false
    this.updater.quitAndInstall()
    return true
  }

  private async say(message: string, detail: string): Promise<void> {
    const win = this.hooks.window()
    const opts = { message, detail, buttons: ['OK'] }
    await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts))
  }
}
