interface AuthenticatedUser {
  id: number;
  firstName: string;
}

interface AuthenticationResponse {
  user: AuthenticatedUser;
}

let authenticationPromise: Promise<AuthenticatedUser> | null = null;

async function authenticate(): Promise<AuthenticatedUser> {
  const webApp = window.Telegram?.WebApp;

  if (!webApp?.initData) {
    throw new Error("Please open MusicFlow from the Telegram bot.");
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

export function authenticateTelegram(): Promise<AuthenticatedUser> {
  if (!authenticationPromise) {
    authenticationPromise = authenticate().catch((error) => {
      authenticationPromise = null;

      throw error;
    });
  }

  return authenticationPromise;
}
