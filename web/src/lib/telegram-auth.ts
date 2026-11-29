interface AuthenticatedUser {
  id: number;
  firstName: string;
}

interface AuthenticationResponse {
  user: AuthenticatedUser;
}

let authenticationPromise: Promise<AuthenticatedUser | null> | null = null;

async function authenticate(): Promise<AuthenticatedUser | null> {
  const webApp = window.Telegram?.WebApp;

  if (!webApp?.initData) {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error("Unable to restore session");
    const data: { userId: number } = await response.json();
    return { id: data.userId, firstName: "Telegram User" };
  }

  webApp.ready();
  webApp.expand();

  const response = await fetch("/api/auth/telegram", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      initData: webApp.initData,
    }),
  });

  if (response.status === 409 || response.status === 401) {
    throw new Error("Authentication expired. Close and reopen MusicFlow.");
  }

  if (!response.ok) {
    throw new Error("Unable to authenticate with Telegram.");
  }

  const data: AuthenticationResponse = await response.json();

  return data.user;
}

export function authenticateTelegram(): Promise<AuthenticatedUser | null> {
  if (!authenticationPromise) {
    authenticationPromise = authenticate().catch((error) => {
      authenticationPromise = null;

      throw error;
    });
  }

  return authenticationPromise;
}
