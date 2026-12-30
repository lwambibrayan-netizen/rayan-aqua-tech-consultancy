import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';

type DesktopRelease = {
  productId: string;
  channel: string;
  platform: string;
  version: string;
  available: boolean;
  artifactChunks: Array<{ url: string; sha256: string; size: number }>;
  sha256: string;
  size: number;
  releaseNotes?: string;
  publishedAt: string;
  commitSha: string;
  manifestPayload: string;
  manifestSignature: string;
};
type SignedManifestEnvelope = { keyId: string; payload: string; signature: string };

function isNewerVersion(candidate: string, current: string): boolean {
  const left = candidate.split('.').map(Number);
  const right = current.split('.').map(Number);
  if (left.length !== 3 || right.length !== 3 || [...left, ...right].some(value => !Number.isFinite(value))) return false;
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] > right[index];
  }
  return false;
}

export default function DesktopUpdateNotice() {
  const manifestUrl = import.meta.env.VITE_DESKTOP_UPDATE_MANIFEST_URL as string | undefined;
  const currentVersion = (import.meta.env.VITE_DESKTOP_VERSION as string | undefined) || '0.1.0';
  const channel = (import.meta.env.VITE_DESKTOP_UPDATE_CHANNEL as string | undefined) || 'preview';
  const expectedKeyId = import.meta.env.VITE_DESKTOP_UPDATE_KEY_ID as string | undefined;
  const [release, setRelease] = useState<DesktopRelease | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const checkForUpdates = useCallback(async () => {
    const isDesktop = window.location.protocol === 'tauri:' || '__TAURI_INTERNALS__' in window;
    const invoke = window.__TAURI__?.core?.invoke;
    if (!isDesktop || !manifestUrl || !navigator.onLine || !expectedKeyId || !invoke) return;
    try {
      const response = await fetch(manifestUrl, { cache: 'no-store' });
      if (!response.ok) return;
      const envelope = await response.json() as SignedManifestEnvelope;
      if (envelope.keyId !== expectedKeyId || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string') {
        setRelease(null);
        return;
      }
      const verifiedPayload = await invoke<string>('verify_update_manifest', {
        payload: envelope.payload,
        signature: envelope.signature,
      });
      const value = JSON.parse(verifiedPayload) as Omit<DesktopRelease, 'manifestPayload' | 'manifestSignature'>;
      if (value.productId !== 'com.rayanaqua.desktop' || value.channel !== channel
        || value.platform !== 'windows-x64' || value.available !== true
        || !isNewerVersion(value.version, currentVersion)
        || !Array.isArray(value.artifactChunks) || value.artifactChunks.length < 2 || value.artifactChunks.length > 32
        || value.artifactChunks.some(chunk => !/^https:\/\/github\.com\/lwambibrayan-netizen\/rayan-aqua-tech-consultancy\/releases\/download\//i.test(chunk.url) || !/^[a-f0-9]{64}$/i.test(chunk.sha256) || !Number.isSafeInteger(chunk.size) || chunk.size <= 0 || chunk.size > 1_000_000_000)
        || value.artifactChunks.reduce((sum, chunk) => sum + chunk.size, 0) !== value.size
        || !/^[a-f0-9]{64}$/i.test(value.sha256)
        || !/^[a-f0-9]{40}$/i.test(value.commitSha)
        || !Number.isSafeInteger(value.size) || value.size <= 0 || value.size > 8_000_000_000) {
        setRelease(null);
        return;
      }
      setRelease({ ...value, manifestPayload: envelope.payload, manifestSignature: envelope.signature });
    } catch {
      // An unavailable or invalid manifest must never interrupt offline engineering work.
    }
  }, [channel, currentVersion, expectedKeyId, manifestUrl]);

  useEffect(() => {
    void checkForUpdates();
    window.addEventListener('online', checkForUpdates);
    const interval = window.setInterval(() => { void checkForUpdates(); }, 60 * 60 * 1000);
    return () => {
      window.removeEventListener('online', checkForUpdates);
      window.clearInterval(interval);
    };
  }, [checkForUpdates]);

  async function installUpdate() {
    if (!release || !window.__TAURI__?.core?.invoke) return;
    const approved = window.confirm('Save your project work and close any active engineering operations before installing this update. RayanAqua will close and restart. Continue?');
    if (!approved) return;
    setBusy(true);
    setError('');
    try {
      await window.__TAURI__.core.invoke('download_and_install_update', {
        chunks: release.artifactChunks,
        sha256: release.sha256,
        size: release.size,
        version: release.version,
        channel: release.channel,
        commitSha: release.commitSha,
        manifestPayload: release.manifestPayload,
        manifestSignature: release.manifestSignature,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The update could not be installed.');
      setBusy(false);
    }
  }

  if (!release) return null;
  return (
    <section className="desktop-update-notice" aria-live="polite">
      <div className="desktop-update-copy">
        <strong>RayanAqua update {release.version} is available</strong>
        <span>{release.releaseNotes || 'A new desktop release is ready.'}</span>
        <small>Channel: {release.channel} · Package size: {(release.size / (1024 * 1024)).toFixed(0)} MB</small>
        {error && <span className="error-message">{error}</span>}
      </div>
      <button type="button" className="primary-button small" onClick={installUpdate} disabled={busy || !navigator.onLine}>
        {busy ? <RefreshCw size={15} /> : <Download size={15} />}
        {busy ? 'Downloading and verifying…' : 'Download and install'}
      </button>
    </section>
  );
}
