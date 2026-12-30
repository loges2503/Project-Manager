// Helper that forwards the caller's JWT to the Express REST API.
// Every permission check (membership, owner rules) stays enforced by Express.
export async function callExpressApi({ token, method = 'GET', path, body }) {
  if (!token) {
    throw new Error(
      'Missing Authorization Bearer token. Please pass the logged-in user JWT when connecting to the MCP server.'
    );
  }

  const baseUrl = (process.env.API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };

  const init = {
    method,
    headers,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, init);
  } catch {
    throw new Error(
      `Could not reach the Express API at ${baseUrl}. Make sure the server folder is running.`
    );
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message = data?.error || `API request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return data;
}
