(function initializePasswordAuthentication() {
  const sessionKey = 'habit_tracker_session';
  const userKey = 'habit_tracker_user';
  let googleIdentityServicesPromise = null;
  let googleRequestPending = false;

  function token() {
    return sessionStorage.getItem(sessionKey) || localStorage.getItem(sessionKey);
  }

  function storeSession(sessionToken, user, remember = false) {
    const destination = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    destination.setItem(sessionKey, sessionToken);
    destination.setItem(userKey, JSON.stringify(user));
    other.removeItem(sessionKey);
    other.removeItem(userKey);
  }

  function clearSession() {
    sessionStorage.removeItem(sessionKey);
    sessionStorage.removeItem(userKey);
    localStorage.removeItem(sessionKey);
    localStorage.removeItem(userKey);
  }

  function showError(id, message) {
    const node = document.getElementById(id);
    node.textContent = message;
    node.classList.remove('hidden');
  }

  function clearMessage(id) {
    const node = document.getElementById(id);
    node.textContent = '';
    node.classList.add('hidden');
  }

  async function post(path, payload, authToken) {
    const response = await HabitTrackerApi.fetch(path, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
      },
      body: JSON.stringify(payload)
    });
    const result = await parseApiResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || 'Authentication request failed.');
    return result;
  }

  async function activateUserSession(result, remember = false, notify = true) {
    storeSession(result.token, result.user, remember);
    document.getElementById('reg-modal').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('reg-modal').classList.remove('pointer-events-auto', 'opacity-100');
    document.getElementById('login-modal').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('login-modal').classList.remove('pointer-events-auto', 'opacity-100');
    document.getElementById('forgot-modal').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('forgot-modal').classList.remove('pointer-events-auto', 'opacity-100');
    document.getElementById('otp-modal').classList.add('pointer-events-none', 'opacity-0');
    document.getElementById('otp-modal').classList.remove('pointer-events-auto', 'opacity-100');
    startScreen.style.display = 'none';
    accessScreen.classList.remove('screen-visible', 'screen-exit');
    accessScreen.style.opacity = '0';
    document.documentElement.classList.remove('screen-start', 'screen-access');
    ownerLockScreen.classList.remove('screen-visible');
    ownerLockScreen.style.opacity = '0';
    ownerDashboardContainer.classList.add('hidden');
    ownerDashboardContainer.classList.remove('flex');
    dashboardContainer.classList.remove('hidden');
    dashboardContainer.classList.add('flex');
    document.body.style.overflow = '';

    try { await window.HabitTrackerProfile.refresh(); }
    catch { /* The dashboard can still open if the profile endpoint is temporarily unavailable. */ }
    try { await syncAuthenticatedHabits(); }
    catch { showToast('Server sync unavailable', 'Your account is signed in. Habit updates will sync when the server is available.', 'warning'); }
    loadHabits();
    renderApp();
    updateUserGreeting();
    if (notify) showToast('Welcome back', 'You are signed in to your account.', 'success');
  }

  function setGoogleMessage(message) {
    const node = document.getElementById('google-auth-message');
    node.textContent = message || '';
    node.classList.toggle('hidden', !message);
  }

  function loadGoogleIdentityServices() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
    if (googleIdentityServicesPromise) return googleIdentityServicesPromise;
    googleIdentityServicesPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => window.google && window.google.accounts && window.google.accounts.id
        ? resolve()
        : reject(new Error('Google Sign-In could not be initialized.'));
      script.onerror = () => reject(new Error('Google Sign-In could not be loaded.'));
      document.head.appendChild(script);
    }).catch(error => {
      googleIdentityServicesPromise = null;
      throw error;
    });
    return googleIdentityServicesPromise;
  }

  async function submitGoogleCredential(response) {
    if (googleRequestPending) return;
    if (!response || typeof response.credential !== 'string') {
      setGoogleMessage('Google did not return a sign-in credential. Please try again.');
      return;
    }
    googleRequestPending = true;
    setGoogleMessage('');
    const section = document.getElementById('google-signin-section');
    section.setAttribute('aria-busy', 'true');
    section.classList.add('opacity-60', 'pointer-events-none');
    try {
      const result = await post('/api/auth/google', { idToken: response.credential });
      await activateUserSession(result, false, false);
      showToast('Signed in with Google', 'Your account is ready.', 'success');
    } catch (error) {
      setGoogleMessage(error.message || 'Unable to sign in with Google. Please try again.');
    } finally {
      googleRequestPending = false;
      section.removeAttribute('aria-busy');
      section.classList.remove('opacity-60', 'pointer-events-none');
    }
  }

  async function initializeGoogleSignIn() {
    const container = document.getElementById('google-signin-button');
    const placeholder = document.getElementById('google-signin-placeholder');
    try {
      const response = await HabitTrackerApi.fetch('/api/auth/google/config', { headers: { Accept: 'application/json' } });
      const config = await parseApiResponse(response);
      if (!response.ok || !config.success || !config.enabled || !config.clientId) {
        placeholder.disabled = true;
        setGoogleMessage('Google sign-in is unavailable. You can still register with email OTP.');
        return;
      }

      await loadGoogleIdentityServices();
      window.google.accounts.id.initialize({
        client_id: config.clientId,
        callback: submitGoogleCredential,
        ux_mode: 'popup',
        auto_select: false
      });
      container.replaceChildren();
      window.google.accounts.id.renderButton(container, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width: Math.max(200, Math.min(400, Math.floor(container.getBoundingClientRect().width || 360)))
      });
      setGoogleMessage('');
    } catch (error) {
      placeholder.disabled = true;
      setGoogleMessage('Google sign-in could not load. Please try again later.');
    }
  }

  document.getElementById('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    clearMessage('login-error');
    const button = document.getElementById('login-submit');
    const spinner = document.getElementById('login-spinner');
    button.disabled = true;
    spinner.classList.remove('hidden');
    try {
      const result = await post('/api/auth/login', {
        email: document.getElementById('login-email').value.trim(),
        password: document.getElementById('login-password').value
      });
      await activateUserSession(result, document.getElementById('login-remember').checked);
      document.getElementById('login-password').value = '';
    } catch (error) {
      showError('login-error', error.message);
    } finally {
      button.disabled = false;
      spinner.classList.add('hidden');
    }
  });

  document.getElementById('login-close-btn').addEventListener('click', () => {
    showModal(document.getElementById('login-modal'), false);
    accessScreen.classList.add('screen-visible');
    accessScreen.style.opacity = '1';
    document.documentElement.classList.add('screen-access');
  });
  document.getElementById('login-to-reg-btn').addEventListener('click', () => {
    showModal(document.getElementById('login-modal'), false);
    showModal(registrationModal, true);
  });
  document.getElementById('login-forgot-btn').addEventListener('click', () => {
    document.getElementById('forgot-email').value = document.getElementById('login-email').value.trim();
    document.getElementById('forgot-reset-form').reset();
    document.getElementById('forgot-reset-form').classList.add('hidden');
    document.getElementById('forgot-reset-form').classList.remove('flex');
    clearMessage('forgot-request-error');
    clearMessage('forgot-request-status');
    clearMessage('forgot-reset-error');
    clearMessage('forgot-reset-status');
    showModal(document.getElementById('login-modal'), false);
    showModal(document.getElementById('forgot-modal'), true);
  });
  document.getElementById('forgot-close-btn').addEventListener('click', () => {
    showModal(document.getElementById('forgot-modal'), false);
    showModal(document.getElementById('login-modal'), true);
  });
  document.getElementById('forgot-back-login-btn').addEventListener('click', () => {
    showModal(document.getElementById('forgot-modal'), false);
    showModal(document.getElementById('login-modal'), true);
    document.getElementById('login-email').value = document.getElementById('forgot-email').value.trim();
  });

  async function requestResetCode() {
    clearMessage('forgot-request-error');
    clearMessage('forgot-request-status');
    try {
      const result = await post('/api/auth/forgot-password', {
        email: document.getElementById('forgot-email').value.trim()
      });
      const status = document.getElementById('forgot-request-status');
      status.textContent = result.message;
      status.classList.remove('hidden');
      const resetForm = document.getElementById('forgot-reset-form');
      resetForm.classList.remove('hidden');
      resetForm.classList.add('flex');
      document.getElementById('forgot-otp').focus();
    } catch (error) {
      showError('forgot-request-error', error.message);
    }
  }

  document.getElementById('forgot-request-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = document.getElementById('forgot-send-btn');
    button.disabled = true;
    try { await requestResetCode(); }
    finally { button.disabled = false; }
  });
  document.getElementById('forgot-resend-btn').addEventListener('click', requestResetCode);
  document.getElementById('forgot-reset-form').addEventListener('submit', async event => {
    event.preventDefault();
    clearMessage('forgot-reset-error');
    clearMessage('forgot-reset-status');
    const password = document.getElementById('reset-password').value;
    const confirmation = document.getElementById('reset-confirm-password').value;
    if (password !== confirmation) return showError('forgot-reset-error', 'Passwords do not match.');
    const button = document.getElementById('forgot-reset-btn');
    button.disabled = true;
    try {
      const result = await post('/api/auth/reset-password', {
        email: document.getElementById('forgot-email').value.trim(),
        otp: document.getElementById('forgot-otp').value.trim(),
        password,
        confirmPassword: confirmation
      });
      const status = document.getElementById('forgot-reset-status');
      status.textContent = result.message;
      status.classList.remove('hidden');
      document.getElementById('reset-password').value = '';
      document.getElementById('reset-confirm-password').value = '';
    } catch (error) {
      showError('forgot-reset-error', error.message);
    } finally {
      button.disabled = false;
    }
  });

  window.HabitTrackerAuth = Object.freeze({
    token,
    storeSession,
    clearSession,
    activateUserSession
  });

  initializeGoogleSignIn();

  document.addEventListener('DOMContentLoaded', async () => {
    const sessionToken = token();
    if (!sessionToken) return;
    try {
      const response = await HabitTrackerApi.fetch('/api/auth/me', {
        headers: { Accept: 'application/json', Authorization: `Bearer ${sessionToken}` }
      });
      const result = await parseApiResponse(response);
      if (!response.ok || !result.success) {
        clearSession();
        return;
      }
      const remember = Boolean(localStorage.getItem(sessionKey));
      if (result.user.role === 'owner') {
        storeSession(sessionToken, result.user, remember);
        startScreen.style.display = 'none';
        document.documentElement.classList.remove('screen-start', 'screen-access');
        ownerDashboardContainer.classList.remove('hidden');
        ownerDashboardContainer.classList.add('flex');
        renderOwnerDashboard();
        return;
      }
      await activateUserSession({ token: sessionToken, user: result.user }, remember, false);
    } catch {
      showToast('Could not restore your session', 'The backend could not be reached. Your saved session is still available.', 'warning');
    }
  });
})();
