/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';

export { auth };

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
export const GMAIL_SCOPES = [GMAIL_READONLY_SCOPE, GMAIL_SEND_SCOPE] as const;

const GMAIL_CONNECTOR_APP_NAME = 'gmail-mailbox-connector';

export interface ConnectedGmailMailbox {
  email: string;
  displayName: string;
  accessToken: string;
}

export interface GmailProviderOptions {
  loginHint?: string;
  forceConsent?: boolean;
}

/**
 * Pure helper that builds OAuth custom parameters for Google sign-in / Gmail intake.
 * Never hardcodes a specific account login_hint so any Google / Gmail account can be selected.
 */
export function buildGmailProviderCustomParameters(
  options: GmailProviderOptions = {}
): Record<string, string> {
  const params: Record<string, string> = {
    prompt: options.forceConsent ? 'select_account consent' : 'select_account',
  };
  const trimmedHint = options.loginHint?.trim();
  if (trimmedHint) {
    params.login_hint = trimmedHint;
  }
  return params;
}

/**
 * Builds a fresh GoogleAuthProvider requesting Gmail read & send scopes for any Google account.
 */
export function createGmailGoogleProvider(options: GmailProviderOptions = {}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters(buildGmailProviderCustomParameters(options));
  return provider;
}

let isSigningIn = false;
// Cache Google OAuth access tokens strictly in-memory only (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let connectedGmailMailbox: ConnectedGmailMailbox | null = null;

type MailboxListener = (mailbox: ConnectedGmailMailbox | null) => void;
const mailboxListeners = new Set<MailboxListener>();

function notifyMailboxListeners(): void {
  const snapshot = connectedGmailMailbox ? { ...connectedGmailMailbox } : null;
  mailboxListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (err) {
      console.warn('Mailbox listener error:', err);
    }
  });
}

function setConnectedMailboxState(next: ConnectedGmailMailbox | null): void {
  connectedGmailMailbox = next;
  notifyMailboxListeners();
}

function clearAllInMemoryTokens(): void {
  cachedAccessToken = null;
  setConnectedMailboxState(null);
}

// Automatically clear in-memory tokens whenever the primary Firebase Auth session signs out
onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearAllInMemoryTokens();
  }
});

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      const token = getCachedAccessToken();
      if (token) {
        if (onAuthSuccess) onAuthSuccess(user, token);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      clearAllInMemoryTokens();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const getCurrentUser = (): User | null => {
  return auth.currentUser;
};

export const getConnectedGmailMailbox = (): ConnectedGmailMailbox | null => {
  return connectedGmailMailbox ? { ...connectedGmailMailbox } : null;
};

export const subscribeToGmailMailboxChanges = (callback: MailboxListener): (() => void) => {
  mailboxListeners.add(callback);
  callback(getConnectedGmailMailbox());
  return () => {
    mailboxListeners.delete(callback);
  };
};

export const updateConnectedGmailMailboxEmail = (email: string): void => {
  const trimmed = email.trim();
  if (!trimmed || !connectedGmailMailbox) return;
  if (connectedGmailMailbox.email.toLowerCase() === trimmed.toLowerCase()) return;
  setConnectedMailboxState({
    ...connectedGmailMailbox,
    email: trimmed,
  });
};

export const disconnectGmailMailbox = (): void => {
  cachedAccessToken = null;
  setConnectedMailboxState(null);
};

export const getCachedAccessToken = (): string | null => {
  return connectedGmailMailbox?.accessToken || cachedAccessToken;
};

export const getAccessToken = async (): Promise<string | null> => {
  return getCachedAccessToken();
};

export const subscribeToAuthChanges = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, callback);
};

function getGmailConnectorAuth() {
  const existing = getApps().find((a) => a.name === GMAIL_CONNECTOR_APP_NAME);
  const connectorApp = existing || initializeApp(firebaseConfig, GMAIL_CONNECTOR_APP_NAME);
  return getAuth(connectorApp);
}

/**
 * Primary ERP sign-in using any Google / Google Workspace account.
 * Also binds the signed-in Google account as the active in-memory Gmail intake mailbox.
 */
export const googleSignIn = async (
  options: GmailProviderOptions = {}
): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const provider = createGmailGoogleProvider(options);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to retrieve access token from Google Workspace Auth.');
    }

    cachedAccessToken = credential.accessToken;
    setConnectedMailboxState({
      email: result.user.email || '',
      displayName: result.user.displayName || result.user.email || 'Connected Google Account',
      accessToken: credential.accessToken,
    });
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request'
    ) {
      console.info('Google Sign-in popup was dismissed or closed.');
      return null;
    }
    if (error?.code === 'auth/popup-blocked') {
      throw new Error('Sign-in popup was blocked by browser. Please enable popups for this domain.');
    }
    console.warn('Google Workspace sign in notice:', error?.message || error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

/**
 * Connects or switches ANY Google / Gmail account strictly for Sales Order Email Intake
 * without signing out or replacing the user's primary ERP Cloud Firestore session.
 * Uses ephemeral in-memory persistence and caches the OAuth access token in memory only.
 */
export const connectGmailMailboxAccount = async (
  options: GmailProviderOptions = {}
): Promise<ConnectedGmailMailbox | null> => {
  const mailboxAuth = getGmailConnectorAuth();
  try {
    await setPersistence(mailboxAuth, inMemoryPersistence);
    const provider = createGmailGoogleProvider(options);
    const result = await signInWithPopup(mailboxAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to retrieve Gmail OAuth access token from Google.');
    }

    const mailbox: ConnectedGmailMailbox = {
      email: result.user.email || '',
      displayName: result.user.displayName || result.user.email || 'Connected Google Account',
      accessToken: credential.accessToken,
    };

    cachedAccessToken = mailbox.accessToken;
    setConnectedMailboxState(mailbox);

    // Immediately clear the ephemeral secondary auth session; keep only the in-memory OAuth token
    await signOut(mailboxAuth).catch(() => undefined);

    return { ...mailbox };
  } catch (error: any) {
    await signOut(mailboxAuth).catch(() => undefined);
    if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request'
    ) {
      console.info('Google account picker popup was dismissed or closed.');
      return null;
    }
    if (error?.code === 'auth/popup-blocked') {
      throw new Error('Google sign-in popup was blocked by browser. Please enable popups for this domain.');
    }
    console.warn('Gmail mailbox connection notice:', error?.message || error);
    throw error;
  }
};

export const logout = async (): Promise<void> => {
  await signOut(auth);
  clearAllInMemoryTokens();
};
