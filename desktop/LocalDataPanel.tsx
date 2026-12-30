import { useEffect, useRef, useState } from 'react';
import { Archive, Download, FileUp, ShieldCheck } from 'lucide-react';
import { createLocalWorkspaceBackup, listPendingLocalMutations, restoreLocalWorkspaceBackup } from './local-workspace-store';
import { syncPendingLocalChanges } from '../client';

export default function LocalDataPanel({ userId, offlineMode, lastOnlineValidation }: { userId: string; offlineMode?: boolean; lastOnlineValidation?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    let active = true;
    void listPendingLocalMutations(userId).then(items => { if (active) setPendingCount(items.length); }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);

  async function syncChanges() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await syncPendingLocalChanges();
      setPendingCount(result.pending);
      setMessage(result.error ? `Synced ${result.synced} changes. ${result.pending} remain: ${result.error}` : `Synced ${result.synced} changes. ${result.pending} remain pending.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not synchronise pending changes.');
    } finally { setBusy(false); }
  }

  async function exportBackup() {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const contents = await createLocalWorkspaceBackup(userId);
      const blob = new Blob([contents], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `rayanaqua-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setPendingCount((await listPendingLocalMutations(userId)).length);
      setMessage('A verified local workspace backup has been prepared.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the backup.');
    } finally {
      setBusy(false);
    }
  }

  async function importBackup(file?: File, mode: 'merge' | 'replace' = 'merge') {
    if (!file) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await restoreLocalWorkspaceBackup(await file.text(), userId, mode);
      setPendingCount((await listPendingLocalMutations(userId)).length);
      setMessage(`Restored ${result.restoredRecords} workspace records and ${result.restoredMutations} pending changes.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not restore the backup.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
      setSelectedFile(null);
    }
  }

  return (
    <section className="panel" aria-labelledby="local-data-title">
      <div className="panel-heading">
        <div>
          <span className="eyebrow muted">DEVICE DATA · RECOVERY</span>
          <h2 id="local-data-title">Local workspace backup</h2>
        </div>
        <Archive size={20} />
      </div>
      <p>Export project records, engineering documents, GIS drafts and pending offline changes to a portable backup. Restores are checked against the signed-in account and a SHA-256 integrity checksum.</p>
      <p><strong>{pendingCount}</strong> pending offline change{pendingCount === 1 ? '' : 's'} on this device.</p>
      {offlineMode && <p className="notice-panel"><ShieldCheck size={16} /> Offline access is active. Last online validation: {lastOnlineValidation ? new Date(lastOnlineValidation).toLocaleString() : 'not available'}. Cached team permissions are refreshed when the device reconnects.</p>}
      <div className="modal-actions">
        <button type="button" className="primary-button" onClick={exportBackup} disabled={busy}>
          <Download size={16} /> Export backup
        </button>
        <button type="button" className="secondary-button" onClick={syncChanges} disabled={busy || pendingCount === 0 || !navigator.onLine}>Sync pending changes</button>
        <button type="button" className="secondary-button" onClick={() => fileRef.current?.click()} disabled={busy}>
          <FileUp size={16} /> Choose backup file
        </button>
        <button type="button" className="secondary-button" onClick={() => void importBackup(selectedFile ?? undefined, 'merge')} disabled={busy || !selectedFile}>
          Restore / merge
        </button>
        <button type="button" className="secondary-button" onClick={() => {
          if (selectedFile && window.confirm('Replace this account’s local workspace records with the selected backup? Export a backup first.')) void importBackup(selectedFile, 'replace');
        }} disabled={busy || !selectedFile}>
          Replace local data
        </button>
      </div>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => { setSelectedFile(event.target.files?.[0] ?? null); setMessage(''); setError(''); }} />
      <div className="notice-panel">
        <ShieldCheck size={18} />
        <div><strong>Data safety</strong><p>Keep a copy of backups outside the application folder. This JSON backup is not cloud synchronisation and does not include large raw GIS files. Run backup-local-data.ps1 from the install package to copy local GIS processing files and datasets as well.</p></div>
      </div>
      {message && <p role="status" className="success-message">{message}</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
    </section>
  );
}
