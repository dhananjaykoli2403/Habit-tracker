(function initializeProfileFeature() {
  let profileData = null;
  let profilePictureDraft = null;

  function token() {
    return sessionStorage.getItem('habit_tracker_session') || localStorage.getItem('habit_tracker_session');
  }

  async function request(path, options = {}) {
    const sessionToken = token();
    if (!sessionToken) throw new Error('Your session has ended. Please sign in again.');
    const response = await HabitTrackerApi.fetch(path, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${sessionToken}`,
        ...(options.headers || {})
      }
    });
    const result = await parseApiResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || 'Profile request failed.');
    return result;
  }

  function formatDate(value) {
    if (!value) return 'Not available';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Not available'
      : date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function render(profile) {
    profileData = profile;
    const setText = (id, value) => {
      const node = document.getElementById(id);
      if (node) node.textContent = value;
    };
    setText('profile-display-name', profile.name || 'Habit Tracker Member');
    setText('profile-member-since', profile.createdAt ? `Member since ${formatDate(profile.createdAt)}` : 'Your account details');
    setText('profile-display-age', profile.age ? `${profile.age} years old` : 'Not provided');
    setText('profile-display-mobile', profile.mobile || 'Not provided');
    setText('profile-display-email', profile.email || 'Not provided');
    setText('profile-display-created', formatDate(profile.createdAt));
    setText('user-display-name', profile.name || 'Habit Tracker Member');
    document.getElementById('profile-email-input').value = profile.email || '';

    const storage = localStorage.getItem('habit_tracker_session') ? localStorage : sessionStorage;
    const sessionUser = JSON.parse(storage.getItem('habit_tracker_user') || '{}');
    storage.setItem('habit_tracker_user', JSON.stringify({ ...sessionUser, ...profile }));

    const currentPasswordField = document.getElementById('profile-current-password').closest('label');
    currentPasswordField.classList.toggle('hidden', profile.hasPassword === false);
    document.getElementById('profile-current-password').required = profile.hasPassword !== false;
    document.querySelector('[aria-labelledby="password-settings-title"] .profile-edit-heading p').textContent = profile.hasPassword === false
      ? 'Set a password for your email verified account.'
      : 'Use your current password to protect changes to your account.';

    const image = document.getElementById('profile-avatar-image');
    const fallback = document.getElementById('profile-avatar-fallback');
    if (profile.profilePicture) {
      image.src = profile.profilePicture;
      image.classList.remove('hidden');
      fallback.classList.add('hidden');
    } else {
      image.removeAttribute('src');
      image.classList.add('hidden');
      fallback.classList.remove('hidden');
      fallback.textContent = (profile.name || 'U').trim().charAt(0).toUpperCase();
    }
  }

  async function refresh() {
    const result = await request('/api/profile');
    render(result.profile);
    return result.profile;
  }

  async function load() {
    try {
      await refresh();
    } catch (error) {
      showToast('Could not load profile', error.message, 'error');
    }
  }

  function showEditForm() {
    if (!profileData) return;
    const form = document.getElementById('profile-edit-form');
    document.getElementById('profile-form-error').classList.add('hidden');
    document.getElementById('profile-name-input').value = profileData.name || '';
    document.getElementById('profile-age-input').value = profileData.age ?? '';
    document.getElementById('profile-mobile-input').value = profileData.mobile || '';
    document.getElementById('profile-email-input').value = profileData.email || '';
    document.getElementById('profile-picture-input').value = '';
    profilePictureDraft = profileData.profilePicture || null;
    document.getElementById('profile-picture-name').textContent = profilePictureDraft
      ? 'Current photo will be kept'
      : 'No new photo selected';
    form.classList.remove('hidden');
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function cancelEdit() {
    document.getElementById('profile-edit-form').classList.add('hidden');
    document.getElementById('profile-form-error').classList.add('hidden');
    document.getElementById('profile-email-change-panel').classList.add('hidden');
    if (profileData) render(profileData);
  }

  function showError(message) {
    const error = document.getElementById('profile-form-error');
    error.textContent = message;
    error.classList.remove('hidden');
  }

  document.getElementById('open-profile-btn').addEventListener('click', () => switchView('profile'));
  document.getElementById('edit-profile-btn').addEventListener('click', showEditForm);
  document.getElementById('cancel-profile-edit-btn').addEventListener('click', cancelEdit);
  document.getElementById('profile-change-email-btn').addEventListener('click', () => {
    const panel = document.getElementById('profile-email-change-panel');
    panel.classList.toggle('hidden');
    document.getElementById('profile-email-change-status').classList.add('hidden');
  });

  document.getElementById('profile-send-email-otp-btn').addEventListener('click', async () => {
    const email = document.getElementById('profile-new-email-input').value.trim();
    const status = document.getElementById('profile-email-change-status');
    const button = document.getElementById('profile-send-email-otp-btn');
    status.classList.remove('hidden', 'is-error');
    status.textContent = '';
    button.disabled = true;
    try {
      const result = await request('/api/profile/change-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email })
      });
      document.getElementById('profile-email-otp-row').classList.remove('hidden');
      document.getElementById('profile-email-otp-input').value = '';
      status.textContent = `Verification code sent to ${result.maskedTarget}.`;
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('is-error');
    } finally { button.disabled = false; }
  });

  document.getElementById('profile-verify-email-otp-btn').addEventListener('click', async () => {
    const email = document.getElementById('profile-new-email-input').value.trim();
    const otp = document.getElementById('profile-email-otp-input').value.trim();
    const status = document.getElementById('profile-email-change-status');
    const button = document.getElementById('profile-verify-email-otp-btn');
    status.classList.remove('hidden', 'is-error');
    button.disabled = true;
    try {
      const result = await request('/api/profile/change-email/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, otp })
      });
      render(result.profile);
      document.getElementById('profile-email-change-panel').classList.add('hidden');
      document.getElementById('profile-email-otp-row').classList.add('hidden');
      document.getElementById('profile-new-email-input').value = '';
      document.getElementById('profile-email-otp-input').value = '';
      status.textContent = 'Email verified and updated.';
      showToast('Email updated', 'Your new sign-in email has been verified.', 'success');
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('is-error');
    } finally { button.disabled = false; }
  });

  document.getElementById('profile-picture-input').addEventListener('change', event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showError('Choose a PNG, JPEG, or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 512 * 1024) {
      showError('Profile pictures must be 512 KB or smaller.');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      profilePictureDraft = reader.result;
      const image = document.getElementById('profile-avatar-image');
      image.src = profilePictureDraft;
      image.classList.remove('hidden');
      document.getElementById('profile-avatar-fallback').classList.add('hidden');
      document.getElementById('profile-picture-name').textContent = file.name;
      document.getElementById('profile-form-error').classList.add('hidden');
    };
    reader.onerror = () => showError('The selected photo could not be read.');
    reader.readAsDataURL(file);
  });

  document.getElementById('profile-picture-remove-btn').addEventListener('click', () => {
    profilePictureDraft = null;
    const image = document.getElementById('profile-avatar-image');
    image.removeAttribute('src');
    image.classList.add('hidden');
    const fallback = document.getElementById('profile-avatar-fallback');
    fallback.classList.remove('hidden');
    fallback.textContent = (profileData && profileData.name || 'U').trim().charAt(0).toUpperCase();
    document.getElementById('profile-picture-input').value = '';
    document.getElementById('profile-picture-name').textContent = 'Photo will be removed when saved';
  });

  document.getElementById('profile-edit-form').addEventListener('submit', async event => {
    event.preventDefault();
    const error = document.getElementById('profile-form-error');
    error.classList.add('hidden');
    const name = document.getElementById('profile-name-input').value.trim();
    const ageValue = document.getElementById('profile-age-input').value.trim();
    const mobile = document.getElementById('profile-mobile-input').value.trim();
    const mobileDigits = mobile.replace(/\D/g, '');

    if (name.length < 2 || name.length > 80) return showError('Full name must be between 2 and 80 characters.');
    if (ageValue && (!Number.isInteger(Number(ageValue)) || Number(ageValue) < 1 || Number(ageValue) > 120)) {
      return showError('Age must be a whole number between 1 and 120.');
    }
    if (mobile && (mobileDigits.length < 10 || mobileDigits.length > 15 || !/^\+?[\d\s().-]+$/.test(mobile))) {
      return showError('Enter a valid mobile number with 10 to 15 digits.');
    }

    const saveButton = document.getElementById('save-profile-btn');
    saveButton.disabled = true;
    saveButton.classList.add('profile-button-busy');
    try {
      const result = await request('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, age: ageValue, mobile, profilePicture: profilePictureDraft })
      });
      render(result.profile);
      document.getElementById('profile-edit-form').classList.add('hidden');
      showToast('Profile updated', 'Your changes are saved to your account.', 'success');
    } catch (saveError) {
      showError(saveError.message || 'Your profile could not be saved. Please try again.');
    } finally {
      saveButton.disabled = false;
      saveButton.classList.remove('profile-button-busy');
    }
  });

  document.getElementById('profile-password-form').addEventListener('submit', async event => {
    event.preventDefault();
    const message = document.getElementById('profile-password-message');
    message.classList.remove('hidden', 'is-success');
    message.classList.add('is-error');
    const currentPassword = document.getElementById('profile-current-password').value;
    const newPassword = document.getElementById('profile-new-password').value;
    const confirmPassword = document.getElementById('profile-confirm-password').value;
    if (new TextEncoder().encode(newPassword).length < 10 || new TextEncoder().encode(newPassword).length > 72) {
      message.textContent = 'New password must be between 10 and 72 UTF-8 bytes.';
      return;
    }
    if (newPassword !== confirmPassword) {
      message.textContent = 'New passwords do not match.';
      return;
    }
    const button = document.getElementById('profile-password-submit');
    button.disabled = true;
    try {
      const result = await request('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
      });
      message.textContent = result.message;
      message.classList.remove('is-error');
      message.classList.add('is-success');
      document.getElementById('profile-password-form').reset();
      if (profileData) {
        profileData.hasPassword = true;
        const storage = localStorage.getItem('habit_tracker_session') ? localStorage : sessionStorage;
        const sessionUser = JSON.parse(storage.getItem('habit_tracker_user') || '{}');
        storage.setItem('habit_tracker_user', JSON.stringify({ ...sessionUser, hasPassword: true }));
        document.getElementById('profile-current-password').closest('label').classList.remove('hidden');
        document.getElementById('profile-current-password').required = true;
      }
    } catch (error) {
      message.textContent = error.message || 'Password could not be updated.';
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    const sessionToken = token();
    if (sessionToken) {
      try {
        await HabitTrackerApi.fetch('/api/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` }
        });
      } catch (error) {
        // Sign-out remains local if the API is unavailable.
      }
    }
    if (window.HabitTrackerAuth) window.HabitTrackerAuth.clearSession();
    else {
      sessionStorage.removeItem('habit_tracker_session');
      sessionStorage.removeItem('habit_tracker_user');
      localStorage.removeItem('habit_tracker_session');
      localStorage.removeItem('habit_tracker_user');
    }
    profileData = null;
    switchView('dashboard');
    returnToStart();
    showToast('Signed out', 'Your profile and habits remain saved to your account.', 'success');
  });

  window.HabitTrackerProfile = Object.freeze({ load, refresh });
})();
