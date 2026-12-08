import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

const ACCESS_KEY = "auth_token";
const REFRESH_KEY = "auth_refresh_token";

/**
 * TODO(security): migrar refresh_token para cookie httpOnly + Secure + SameSite
 * gerenciado pelo backend (ex: POST /auth/refresh via cookie). localStorage é
 * vulnerável a XSS — mantido por ora para não quebrar o fluxo atual.
 */

declare global {
  interface Window {
    /** Injetado em runtime (ex: Dockerfile.nginx gera /runtime-config.js). */
    __API_URL__?: string;
  }
}

/** Base URL com override de runtime: window.__API_URL__ > VITE_API_URL > fallback. */
export function getApiUrl(): string {
  if (typeof window !== "undefined" && window.__API_URL__) return window.__API_URL__;
  return import.meta.env.VITE_API_URL ?? "http://100.77.140.25:3101/api/v1";
}

// ── Token storage ────────────────────────────────────────────────────────────

export const getToken = (): string | null =>
  typeof window !== "undefined" ? localStorage.getItem(ACCESS_KEY) : null;

export const getRefreshToken = (): string | null =>
  typeof window !== "undefined" ? localStorage.getItem(REFRESH_KEY) : null;

export const setToken = (token: string): void => {
  if (typeof window === "undefined") return;
  if (!token) {
    console.error("[api] setToken chamado com valor vazio:", token);
    return;
  }
  localStorage.setItem(ACCESS_KEY, token);
};

export const setRefreshToken = (token: string): void => {
  if (typeof window === "undefined") return;
  if (!token) return;
  localStorage.setItem(REFRESH_KEY, token);
};

/** Salva o par access+refresh (refresh ausente preserva o anterior). */
export const setTokens = (accessToken: string, refreshToken?: string | null): void => {
  setToken(accessToken);
  if (refreshToken) setRefreshToken(refreshToken);
};

export const clearTokens = (): void => {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
};

/** Alias legado — use clearTokens(). */
export const clearToken = clearTokens;

// ── Expiração (para beforeLoad validar exp em vez de só existência) ──────────

function decodeExp(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload?.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

/**
 * true se não há token ou o exp já passou (com skew de 30s).
 * Token opaco/sem exp → false (deixa o servidor decidir, evita lockout).
 */
export const isTokenExpired = (token: string | null = getToken(), skewSeconds = 30): boolean => {
  if (!token) return true;
  const exp = decodeExp(token);
  if (exp === null) return false;
  return Date.now() / 1000 >= exp - skewSeconds;
};

// ── Refresh com single-flight (fila de retry) ────────────────────────────────

type RetryableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<boolean> | null = null;

/**
 * Tenta renovar o par de tokens 1x via POST /auth/refresh.
 * Chamadas concorrentes compartilham a mesma promise (single-flight).
 */
export function tryRefreshTokens(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const rt = getRefreshToken();
      if (!rt) return false;
      // axios puro (fora da instância `api`) para não reentrar no interceptor.
      const { data } = await axios.post<{ access_token: string; refresh_token?: string }>(
        `${getApiUrl()}/auth/refresh`,
        { refresh_token: rt },
        { headers: { "Content-Type": "application/json" } },
      );
      if (!data?.access_token) return false;
      setTokens(data.access_token, data.refresh_token ?? rt);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  // /register redireciona para /login no router — sem exceção aqui.
  if (!window.location.pathname.startsWith("/login")) {
    window.location.href = "/login";
  }
}

export const api = axios.create({
  baseURL: getApiUrl(),
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) {
    config.headers = config.headers ?? {};
    (config.headers as Record<string, string>).Authorization = `Bearer ${token}`;
  }
  return config;
});

const AUTH_PATHS = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout"];

api.interceptors.response.use(
  (res) => res,
  async (err: AxiosError) => {
    const original = err.config as RetryableConfig | undefined;
    const url = original?.url ?? "";
    const isAuthCall = AUTH_PATHS.some((p) => url.includes(p));
    if (err?.response?.status === 401 && original && !original._retry && !isAuthCall) {
      original._retry = true;
      const ok = await tryRefreshTokens();
      if (ok) {
        const token = getToken();
        if (token) original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      }
      clearTokens();
      redirectToLogin();
    }
    return Promise.reject(err);
  },
);
