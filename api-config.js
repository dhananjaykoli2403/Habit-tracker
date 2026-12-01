/*
 * Frontend API destinations.
 *
 * Local development uses the Node server on port 3000 (also works when this
 * page is served by a local static server such as Live Server). GitHub Pages
 * cannot host the Node API, so production requests go to the deployed
 * Render backend while local requests stay on port 3000.
 */
(function configureHabitTrackerApi() {
  const productionApiBaseUrl = 'https://habit-tracker-4wo6.onrender.com';
  const isLocalDevelopment = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const developmentApiBaseUrl = `http://${window.location.hostname}:3000`;
  const apiBaseUrl = (isLocalDevelopment ? developmentApiBaseUrl : productionApiBaseUrl)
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
