export async function apiFetch(keycloak, url, options = {}) {
  if (!keycloak) {
    throw new Error('Keycloak is not initialized')
  }

  if (!keycloak.authenticated) {
    keycloak.login({ redirectUri: window.location.href })
    throw new Error('Not authenticated')
  }

  try {
    await keycloak.updateToken(30)
  } catch (error) {
    keycloak.login({ redirectUri: window.location.href })
    throw error
  }

  const headers = new Headers(options.headers || {})
  headers.set('Authorization', `Bearer ${keycloak.token}`)

  return fetch(url, {
    ...options,
    headers,
  })
}
