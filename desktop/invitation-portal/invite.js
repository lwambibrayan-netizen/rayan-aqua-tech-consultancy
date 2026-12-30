const config = window.RAYANAQUA_PORTAL_CONFIG || {};
const statusNode = document.getElementById('status');
const form = document.getElementById('password-form');
const activateButton = document.getElementById('activate-button');
const downloadSection = document.getElementById('download-section');
const downloadLink = document.getElementById('download-link');
const downloadNote = document.getElementById('download-note');
let accessToken = sessionStorage.getItem('rayanaqua-invite-access') || '';
let invitationEmail = sessionStorage.getItem('rayanaqua-invite-email') || '';
let invitedProjectId = sessionStorage.getItem('rayanaqua-invite-project') || '';

function showStatus(message, kind = 'info') {
  statusNode.textContent = message;
  statusNode.dataset.kind = kind;
  statusNode.hidden = false;
}

function setBusy(busy) {
  activateButton.disabled = busy;
  activateButton.textContent = busy ? 'Activating account…' : 'Set password and activate account';
}

async function verifyInvitation() {
  if (accessToken) {
    form.hidden = false;
    showStatus(invitationEmail ? `Invitation verified for ${invitationEmail}. Create your password to activate your account.` : 'Invitation verified. Create your password to activate your account.', 'success');
    return;
  }
  if (!config.supabaseUrl || !config.supabasePublishableKey) {
    showStatus('Invitation activation is not configured yet. Please contact your workspace administrator.', 'error');
    return;
  }
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const tokenHash = query.get('token_hash');
  const type = query.get('type') || hash.get('type');
  const hashAccessToken = hash.get('access_token');
  if (hash.get('error_description')) {
    showStatus(hash.get('error_description'), 'error');
    window.history.replaceState({}, document.title, window.location.pathname);
    return;
  }
  if (!tokenHash && hashAccessToken && type === 'invite') {
    window.history.replaceState({}, document.title, window.location.pathname);
    try {
      const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        headers: { apikey: config.supabasePublishableKey, Authorization: `Bearer ${hashAccessToken}` },
      });
      const user = await response.json().catch(() => ({}));
      if (!response.ok || !user.id) throw new Error('The verified invitation session is invalid or expired.');
      accessToken = hashAccessToken;
      invitationEmail = user.email || '';
      invitedProjectId = user.user_metadata?.invited_to_project || '';
      sessionStorage.setItem('rayanaqua-invite-access', accessToken);
      sessionStorage.setItem('rayanaqua-invite-email', invitationEmail);
      sessionStorage.setItem('rayanaqua-invite-project', invitedProjectId);
      form.hidden = false;
      showStatus(invitationEmail ? `Invitation verified for ${invitationEmail}. Create your password to activate your account.` : 'Invitation verified. Create your password to activate your account.', 'success');
      return;
    } catch (error) {
      showStatus(error instanceof Error ? error.message : 'Invitation verification failed.', 'error');
      return;
    }
  }
  if (!tokenHash || type !== 'invite') {
    showStatus('Open the invitation link from your RayanAqua team email to continue.', 'error');
    return;
  }
  window.history.replaceState({}, document.title, window.location.pathname);
  try {
    const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/verify`, {
      method: 'POST',
      headers: { apikey: config.supabasePublishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token_hash: tokenHash, type: 'invite' }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.access_token) {
      throw new Error(result.msg || result.message || result.error_description || 'This invitation link is invalid or has expired.');
    }
    accessToken = result.access_token;
    invitationEmail = result.user?.email || '';
    invitedProjectId = result.user?.user_metadata?.invited_to_project || '';
    sessionStorage.setItem('rayanaqua-invite-access', accessToken);
    sessionStorage.setItem('rayanaqua-invite-email', invitationEmail);
    sessionStorage.setItem('rayanaqua-invite-project', invitedProjectId);
    form.hidden = false;
    showStatus(invitationEmail ? `Invitation verified for ${invitationEmail}. Create your password to activate your account.` : 'Invitation verified. Create your password to activate your account.', 'success');
  } catch (error) {
    showStatus(error instanceof Error ? error.message : 'Invitation verification failed.', 'error');
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const password = document.getElementById('password').value;
  const confirmation = document.getElementById('confirm-password').value;
  if (password.length < 8) {
    showStatus('Use a password with at least 8 characters.', 'error');
    return;
  }
  if (password !== confirmation) {
    showStatus('The passwords do not match.', 'error');
    return;
  }
  if (!accessToken) {
    showStatus('Your invitation session is no longer available. Open the invitation email again.', 'error');
    return;
  }
  setBusy(true);
  try {
    const response = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: config.supabasePublishableKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.msg || result.message || result.error_description || 'Password could not be saved.');
    let membershipNotice = '';
    if (invitedProjectId && config.apiBaseUrl) {
      try {
        const membershipResponse = await fetch(`${config.apiBaseUrl.replace(/\/$/, '')}/api/projects/${encodeURIComponent(invitedProjectId)}/members`, {
          headers: {
            apikey: config.supabasePublishableKey,
            Authorization: `Bearer ${accessToken}`,
            'x-supabase-url': config.supabaseUrl,
          },
        });
        if (!membershipResponse.ok) membershipNotice = ' Your account is activated; project access will be rechecked when you sign in to RayanAqua online.';
      } catch {
        membershipNotice = ' Your account is activated; project access will be rechecked when you sign in to RayanAqua online.';
      }
    }
    form.hidden = true;
    statusNode.hidden = true;
    downloadSection.hidden = false;
    if (config.desktopDownloadUrl) {
      downloadLink.href = config.desktopDownloadUrl;
      downloadLink.hidden = false;
      downloadNote.textContent = 'Keep the downloaded package together, run install.cmd, then sign in with your invitation email and new password.' + membershipNotice;
    } else {
      downloadNote.textContent = 'The desktop download is not published yet. Your account is activated; your administrator will provide the Windows package when it is ready.' + membershipNotice;
    }
    accessToken = '';
    sessionStorage.removeItem('rayanaqua-invite-access');
    sessionStorage.removeItem('rayanaqua-invite-email');
    sessionStorage.removeItem('rayanaqua-invite-project');
  } catch (error) {
    showStatus(error instanceof Error ? error.message : 'Account activation failed.', 'error');
  } finally {
    setBusy(false);
  }
});

verifyInvitation();
