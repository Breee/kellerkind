import { startRegistration, startAuthentication } from '/vendor/index.js';

const mode = location.pathname.startsWith('/setup/') ? 'setup' : 'login';
const token = mode === 'setup'
  ? decodeURIComponent(location.pathname.slice('/setup/'.length))
  : '';
const button = document.getElementById('action');
const status = document.getElementById('status');

document.getElementById('mode').textContent = mode;
button.textContent = mode === 'setup' ? 'Set up with passkey' : 'Sign in with passkey';

async function post(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${url} -> HTTP ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

button.addEventListener('click', async () => {
  status.textContent = 'working';
  button.disabled = true;
  try {
    if (mode === 'setup') {
      const begin = await post(`/api/setup/${encodeURIComponent(token)}/passkey/begin`, {});
      const response = await startRegistration({ optionsJSON: begin.publicKey });
      await post(`/api/setup/${encodeURIComponent(token)}/passkey`, {
        sessionId: begin.sessionId,
        response,
      });
    } else {
      const begin = await post('/api/passkey/begin', {});
      const response = await startAuthentication({ optionsJSON: begin.publicKey });
      await post('/api/passkey', { sessionId: begin.sessionId, response });
    }
    const meResponse = await fetch('/api/me');
    if (!meResponse.ok) {
      throw new Error(`/api/me -> HTTP ${meResponse.status}`);
    }
    const me = await meResponse.json();
    status.textContent = `${mode === 'setup' ? 'SETUP_OK' : 'LOGIN_OK'} ${me.username}`;
  } catch (error) {
    status.textContent = `ERROR: ${error && error.message ? error.message : String(error)}`;
  } finally {
    button.disabled = false;
  }
});
