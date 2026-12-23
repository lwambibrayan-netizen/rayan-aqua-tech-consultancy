import { mkdir, writeFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, 'dist');
await mkdir(output, { recursive: true });
await cp(path.join(root, 'index.html'), path.join(output, 'index.html'));
await cp(path.join(root, 'invite.js'), path.join(output, 'invite.js'));
await cp(path.join(root, 'styles.css'), path.join(output, 'styles.css'));
await cp(path.join(root, '_headers'), path.join(output, '_headers'));

const config = {
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  desktopDownloadUrl: process.env.DESKTOP_DOWNLOAD_URL || '',
  apiBaseUrl: process.env.API_BASE_URL || '',
};
await writeFile(path.join(output, 'config.js'), `window.RAYANAQUA_PORTAL_CONFIG = ${JSON.stringify(config)};\n`, 'utf8');

if (!config.supabaseUrl || !config.supabasePublishableKey) {
  console.warn('SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be configured in Cloudflare Pages before accepting invitations.');
}
if (!config.apiBaseUrl) {
  console.warn('API_BASE_URL must be configured so accepted invitations can activate their project membership.');
}
if (!config.desktopDownloadUrl) {
  console.warn('DESKTOP_DOWNLOAD_URL is not configured; the download button will remain disabled.');
}
console.log('RayanAqua invitation portal built to desktop/invitation-portal/dist');
