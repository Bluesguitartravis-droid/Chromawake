// v0.3.0 in-game updater. Checks the public GitHub repo's latest release, compares its `versionCode: N` body line with
// the installed build, and (on Android) downloads + installs the .apk asset through the NativeUpdater bridge.
// Fails silently when offline / 404 (no release yet) / rate-limited; a check result is cached for 6 hours.
import { VERSION, VERSION_CODE } from '../version';

export const RELEASES_URL = 'https://api.github.com/repos/Bluesguitartravis-droid/Chromawake/releases/latest';
export const UPDATE_CACHE_KEY = 'chromawake_update_check_v1';
export const UPDATE_CACHE_MS = 6 * 60 * 60 * 1000;

export interface ReleaseInfo {
  version: string;
  versionCode: number;
  notes: string;
  apkUrl: string | null;
  htmlUrl: string | null;
}
export type CheckStatus = 'newer' | 'same' | 'none' | 'offline';
export interface CheckResult {
  status: CheckStatus;
  release: ReleaseInfo | null;
  installed: number;
  cached: boolean;
  http: number;
}

interface NativeUpdaterBridge {
  versionCode(): number;
  versionName(): string;
  check(url: string): void;
  download(url: string): void;
  installDownloaded(): void;
}
declare global {
  interface Window {
    NativeUpdater?: NativeUpdaterBridge;
    __chromawakeUpdate?: {
      onCheck: (status: number, body: string) => void;
      onDownload: (state: string, done: number, total: number, msg: string) => void;
    };
  }
}

/** Parse a GitHub releases/latest payload. Returns null if it has no usable tag / versionCode. */
export function parseRelease(json: unknown): ReleaseInfo | null {
  if (!json || typeof json !== 'object') return null;
  const j = json as { tag_name?: unknown; body?: unknown; html_url?: unknown; assets?: unknown };
  const tag = typeof j.tag_name === 'string' ? j.tag_name.match(/^v?(\d+\.\d+\.\d+)/) : null;
  const body = typeof j.body === 'string' ? j.body : '';
  const vc = body.match(/versionCode:\s*(\d+)/i);
  if (!tag || !vc) return null;
  const assets = Array.isArray(j.assets) ? (j.assets as { name?: unknown; browser_download_url?: unknown }[]) : [];
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && typeof a.browser_download_url === 'string');
  const notes = body
    .split(/\r?\n/)
    .filter((l) => !/versionCode:\s*\d+/i.test(l))
    .join('\n')
    .trim()
    .slice(0, 1200);
  return { version: tag[1], versionCode: Number(vc[1]), notes, apkUrl: apk ? (apk.browser_download_url as string) : null, htmlUrl: typeof j.html_url === 'string' ? j.html_url : null };
}

export function installedVersionCode(): number {
  try {
    const n = window.NativeUpdater?.versionCode();
    if (typeof n === 'number' && n > 0) return n;
  } catch {
    // bridge missing / failed: fall back to the bundled constant
  }
  return VERSION_CODE;
}

export function installedVersion(): string {
  return VERSION;
}

function readCache(): { at: number; result: CheckResult } | null {
  try {
    const raw = window.localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { at: number; result: CheckResult };
    return typeof c.at === 'number' && c.result ? c : null;
  } catch {
    return null;
  }
}

function writeCache(result: CheckResult): void {
  try {
    window.localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify({ at: Date.now(), result }));
  } catch {
    // storage unavailable
  }
}

/** One HTTP GET of the releases endpoint: native bridge on Android (the WebView is offline), fetch elsewhere. */
function fetchLatest(): Promise<{ status: number; body: string }> {
  const bridge = window.NativeUpdater;
  if (bridge) {
    return new Promise((resolve) => {
      const prev = window.__chromawakeUpdate;
      const t = window.setTimeout(() => resolve({ status: 0, body: '' }), 20000);
      window.__chromawakeUpdate = {
        onCheck: (status, body) => {
          window.clearTimeout(t);
          resolve({ status, body });
        },
        onDownload: prev?.onDownload ?? (() => undefined),
      };
      try {
        bridge.check(RELEASES_URL);
      } catch {
        window.clearTimeout(t);
        resolve({ status: 0, body: '' });
      }
    });
  }
  const ctl = new AbortController();
  const t = window.setTimeout(() => ctl.abort(), 8000);
  return fetch(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' }, signal: ctl.signal, cache: 'no-store' })
    .then(async (r) => ({ status: r.status, body: r.ok ? await r.text() : '' }))
    .catch(() => ({ status: 0, body: '' }))
    .finally(() => window.clearTimeout(t));
}

/** Check for a newer release. force=false uses a cached result younger than 6 hours. Never throws. */
export async function checkForUpdate(force = false): Promise<CheckResult> {
  const installed = installedVersionCode();
  if (!force) {
    const c = readCache();
    if (c && Date.now() - c.at < UPDATE_CACHE_MS) {
      const rel = c.result.release;
      const status: CheckStatus = rel ? (rel.versionCode > installed ? 'newer' : 'same') : c.result.status;
      return { ...c.result, status, installed, cached: true };
    }
  }
  let res: CheckResult;
  try {
    const { status, body } = await fetchLatest();
    if (status === 200) {
      let rel: ReleaseInfo | null = null;
      try {
        rel = parseRelease(JSON.parse(body));
      } catch {
        rel = null;
      }
      res = rel ? { status: rel.versionCode > installed ? 'newer' : 'same', release: rel, installed, cached: false, http: 200 } : { status: 'none', release: null, installed, cached: false, http: 200 };
    } else if (status === 404) res = { status: 'none', release: null, installed, cached: false, http: 404 };
    else res = { status: 'offline', release: null, installed, cached: false, http: status }; // 0 = offline, 403/429 = rate limit
  } catch {
    res = { status: 'offline', release: null, installed, cached: false, http: 0 };
  }
  // Cache real answers (incl. 404 "no release yet"); offline / rate-limited results are not cached so a retry can succeed.
  if (res.status !== 'offline') writeCache(res);
  return res;
}

export function clearUpdateCache(): void {
  try {
    window.localStorage.removeItem(UPDATE_CACHE_KEY);
  } catch {
    // ignore
  }
}

/** The update prompt (pad-friendly overlay: UPDATE / LATER) and the download progress readout. */
export class UpdateUi {
  private overlay = document.getElementById('update-overlay')!;
  private ver = document.getElementById('upd-version')!;
  private notes = document.getElementById('upd-notes')!;
  private bar = document.getElementById('upd-progress')!;
  private fill = document.getElementById('upd-progress-fill')!;
  private status = document.getElementById('upd-status')!;
  private goBtn = document.getElementById('btn-upd-go') as HTMLButtonElement;
  private pauseStatus = document.getElementById('update-status')!;
  public release: ReleaseInfo | null = null;
  public lastResult: CheckResult | null = null;
  public downloadState = '';

  constructor() {
    document.getElementById('btn-upd-later')!.addEventListener('click', () => this.hide());
    this.goBtn.addEventListener('click', () => this.startUpdate());
    document.getElementById('btn-check-update')!.addEventListener('click', () => void this.check(true, true));
    window.__chromawakeUpdate = {
      onCheck: () => undefined,
      onDownload: (state, done, total, msg) => this.onDownload(state, done, total, msg),
    };
  }

  public get open(): boolean {
    return this.overlay.classList.contains('show');
  }

  /** Run a check; shows the prompt if newer. `manual` reports up-to-date / offline in the pause menu. */
  public async check(force: boolean, manual: boolean): Promise<CheckResult> {
    if (manual) this.pauseStatus.textContent = 'CHECKING…';
    const r = await checkForUpdate(force);
    this.lastResult = r;
    if (r.status === 'newer' && r.release) this.show(r.release);
    if (manual) {
      this.pauseStatus.textContent =
        r.status === 'newer' ? `v${r.release!.version} AVAILABLE` : r.status === 'same' ? `UP TO DATE (v${installedVersion()})` : r.status === 'none' ? 'NO RELEASES YET' : 'OFFLINE — TRY AGAIN LATER';
    }
    return r;
  }

  /** v0.3.1: called once when the update prompt first opens for a newer release (update_available cue). */
  public onNewerShown: (() => void) | null = null;
  private newerCued = false;

  public show(rel: ReleaseInfo): void {
    if (!this.newerCued) {
      this.newerCued = true;
      this.onNewerShown?.();
    }
    this.release = rel;
    this.ver.textContent = `v${installedVersion()}  →  v${rel.version}`;
    this.notes.textContent = rel.notes || 'Bug fixes and improvements.';
    this.bar.classList.remove('show');
    this.fill.style.width = '0%';
    this.status.textContent = window.NativeUpdater ? '' : 'Download the APK from the GitHub release page on your device.';
    this.goBtn.disabled = false;
    this.goBtn.textContent = 'UPDATE';
    this.overlay.classList.add('show');
  }

  public hide(): void {
    this.overlay.classList.remove('show');
  }

  private startUpdate(): void {
    const rel = this.release;
    if (!rel) return;
    const bridge = window.NativeUpdater;
    if (!bridge) {
      if (rel.htmlUrl || rel.apkUrl) window.open(rel.htmlUrl ?? rel.apkUrl!, '_blank');
      return;
    }
    if (this.downloadState === 'done' || this.downloadState === 'permission') {
      bridge.installDownloaded();
      return;
    }
    if (!rel.apkUrl) {
      this.status.textContent = 'This release has no APK attached yet.';
      return;
    }
    this.goBtn.disabled = true;
    this.bar.classList.add('show');
    this.status.textContent = 'DOWNLOADING…';
    bridge.download(rel.apkUrl);
  }

  private onDownload(state: string, done: number, total: number, msg: string): void {
    this.downloadState = state;
    if (state === 'progress') {
      const f = total > 0 ? done / total : 0;
      this.fill.style.width = `${Math.round(f * 100)}%`;
      this.status.textContent = total > 0 ? `DOWNLOADING ${Math.round(f * 100)}%  (${(done / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)` : `DOWNLOADING ${(done / 1048576).toFixed(1)} MB`;
    } else if (state === 'done') {
      this.fill.style.width = '100%';
      this.status.textContent = 'DOWNLOADED — OPENING INSTALLER…';
      this.goBtn.disabled = false;
      this.goBtn.textContent = 'INSTALL';
    } else if (state === 'permission') {
      this.status.textContent = 'ALLOW "INSTALL UNKNOWN APPS" FOR CHROMAWAKE, THEN COME BACK.';
      this.goBtn.disabled = false;
      this.goBtn.textContent = 'INSTALL';
    } else if (state === 'installing') {
      this.status.textContent = 'FOLLOW THE SYSTEM INSTALLER. YOUR SAVE IS KEPT.';
    } else if (state === 'error') {
      this.status.textContent = `DOWNLOAD FAILED${msg ? ` (${msg})` : ''} — TRY AGAIN`;
      this.goBtn.disabled = false;
      this.goBtn.textContent = 'RETRY';
    }
  }
}
