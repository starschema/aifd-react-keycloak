import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Keycloak from 'keycloak-js'
import { apiFetch } from './apiFetch'
import { AUTH_MESSAGE_TYPES } from './constants'

const AuthContext = createContext(null)

export function AuthProvider({
  children,
  keycloakUrl,
  realm,
  clientId,
  allowedHostOrigins = [],
  initOptions,
  fallback = null,
}) {
  if (!keycloakUrl) {
    throw new Error('AuthProvider requires keycloakUrl')
  }
  if (!realm) {
    throw new Error('AuthProvider requires realm')
  }
  if (!clientId) {
    throw new Error('AuthProvider requires clientId')
  }

  const [keycloak, setKeycloak] = useState(null)
  const [authenticated, setAuthenticated] = useState(false)
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState(null)
  const pendingLogoutRef = useRef(false)
  const isKeycloakInitializedRef = useRef(false)

  const allowedOriginsSet = useMemo(
    () => new Set((allowedHostOrigins || []).map(origin => origin.trim()).filter(Boolean)),
    [allowedHostOrigins]
  )

  useEffect(() => {
    if (isKeycloakInitializedRef.current) {
      return
    }

    isKeycloakInitializedRef.current = true

    const kc = new Keycloak({
      url: keycloakUrl,
      realm,
      clientId,
    })

    const defaultInitOptions = {
      onLoad: 'check-sso',
      silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`,
    }

    const mergedInitOptions = {
      ...defaultInitOptions,
      ...(initOptions || {}),
    }

    kc.init(mergedInitOptions)
      .then(auth => {
        setKeycloak(kc)
        setAuthenticated(auth)
        setUser(auth ? kc.tokenParsed : null)
        setAuthError(null)

        if (!auth) {
          setLoading(false)
          kc.login({ redirectUri: window.location.href })
          return
        }

        setToken(kc.token)

        if (pendingLogoutRef.current) {
          pendingLogoutRef.current = false
          try {
            kc.logout({ redirectUri: window.location.origin })
          } catch (error) {
            console.error('Logout failed during init:', error)
          }
        }

        kc.onTokenExpired = () => {
          kc.updateToken(-1)
            .then(() => {
              setToken(kc.token)
            })
            .catch(() => {
              setAuthenticated(false)
              setUser(null)
              setToken(null)
              kc.login({ redirectUri: window.location.href })
            })
        }

        setLoading(false)
      })
      .catch((error) => {
        console.error('Keycloak init failed:', error)
        setAuthError(error)
        setLoading(false)
      })
  }, [clientId, initOptions, keycloakUrl, realm])

  useEffect(() => {
    const handleHostMessage = (event) => {
      if (!event || !event.origin) return

      if (!allowedOriginsSet.has(event.origin)) return

      const data = event.data
      if (!data || typeof data !== 'object') return

      if (event.source !== window.parent) return

      if (data.type === AUTH_MESSAGE_TYPES.KEYCLOAK_LOGOUT) {
        setAuthenticated(false)
        setUser(null)
        setToken(null)
        if (keycloak) {
          try {
            keycloak.logout({ redirectUri: window.location.origin })
          } catch (error) {
            console.error('Logout failed:', error)
          }
        } else {
          pendingLogoutRef.current = true
        }
      }
    }

    window.addEventListener('message', handleHostMessage)

    return () => window.removeEventListener('message', handleHostMessage)
  }, [allowedOriginsSet, keycloak])

  const login = useCallback(
    () => keycloak && keycloak.login({ redirectUri: window.location.href }),
    [keycloak]
  )

  const logout = useCallback(
    () => keycloak && keycloak.logout({ redirectUri: window.location.origin }),
    [keycloak]
  )

  const apiFetchWithAuth = useCallback(
    (url, options) => apiFetch(keycloak, url, options),
    [keycloak]
  )

  const value = useMemo(() => ({
    keycloak,
    authenticated,
    user,
    loading,
    authError,
    login,
    logout,
    token,
    apiFetch: apiFetchWithAuth,
  }), [keycloak, authenticated, user, loading, authError, token, login, logout, apiFetchWithAuth])

  if (loading) {
    return fallback
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
