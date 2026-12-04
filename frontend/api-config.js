/*
 * Frontend API destinations.
 *
 * The Express server serves both the frontend and API in local development
 * and on Render, so requests use the current origin. GitHub Pages can still
 * host the static frontend and sends API requests to the Render service.
 */
(function configureHabitTrackerApi() {
  const productionApiBaseUrl = 'https://habit-tracker-4wo6.onrender.com';
  const githubPagesHost = 'dhananjaykoli2403.github.io';
  const isGitHubPages = window.location.hostname === githubPagesHost;
  const isLocalDevelopment = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const localPort = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
  if (isLocalDevelopment && localPort !== '3000') {
    throw new Error('Use the unified Express app at http://localhost:3000. Start it from the project root with npm start.');
  }

  const apiBaseUrl = (isGitHubPages ? productionApiBaseUrl : window.location.origin)
    .trim()
    .replace(/\/+$/, '');

  function apiUrl(path) {
    if (!apiBaseUrl) {
      throw new Error('The production API is not configured. Set productionApiBaseUrl in api-config.js.');
    }
    return `${apiBaseUrl}/${String(path).replace(/^\/+/, '')}`;
  }

  window.HabitTrackerApi = Object.freeze({
    baseUrl: apiBaseUrl,
    url: apiUrl,
    fetch(path, options) {
      const url = apiUrl(path);
      const withContext = error => {
        const detail = error && error.message ? error.message : String(error);
        const networkError = new Error(`No HTTP response from ${url}. Browser fetch error: ${detail}`);
        networkError.name = error && error.name ? error.name : 'ApiNetworkError';
        networkError.cause = error;
        return networkError;
      };

      try {
        return Promise.resolve(window.fetch(url, options)).catch(error => {
          throw withContext(error);
        });
      } catch (error) {
        return Promise.reject(withContext(error));
      }
    }
  });
})();
