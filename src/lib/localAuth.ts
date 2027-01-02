export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  createdAt: string;
}

interface StoredAccount {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}

const ACCOUNTS_KEY = 'solfacraft.accounts.v1';
const SESSION_KEY = 'solfacraft.session.v1';

// Lightweight deterministic hash for local/offline auth (no Firebase/Supabase needed)
function simpleHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sc_${(hash >>> 0).toString(16)}`;
}

function loadAccounts(): StoredAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredAccount[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveAccounts(accounts: StoredAccount[]) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage errors
  }
}

export function getCurrentUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw) as UserProfile;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function registerAccount(
  emailRaw: string,
  password: string,
  nameRaw?: string
): { user?: UserProfile; error?: string } {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return { error: 'Please enter a valid email address.' };
  }
  if (password.length < 6) {
    return { error: 'Password must be at least 6 characters.' };
  }

  const accounts = loadAccounts();
  if (accounts.some((a) => a.email === email)) {
    return { error: 'An account with this email already exists. Please sign in.' };
  }

  const now = new Date().toISOString();
  const displayName = nameRaw?.trim() || email.split('@')[0];
  const uid = `lk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const newAccount: StoredAccount = {
    uid,
    email,
    displayName,
    passwordHash: simpleHash(`${email}:${password}`),
    createdAt: now,
  };

  saveAccounts([...accounts, newAccount]);

  const profile: UserProfile = { uid, email, displayName, createdAt: now };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
  return { user: profile };
}

export function signInAccount(
  emailRaw: string,
  password: string
): { user?: UserProfile; error?: string } {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !password) {
    return { error: 'Please enter both email and password.' };
  }

  const accounts = loadAccounts();
  const found = accounts.find((a) => a.email === email);
  if (!found) {
    return { error: 'No account found with this email. Please sign up first.' };
  }

  if (found.passwordHash !== simpleHash(`${email}:${password}`)) {
    return { error: 'Incorrect password. Please try again.' };
  }

  const profile: UserProfile = {
    uid: found.uid,
    email: found.email,
    displayName: found.displayName,
    createdAt: found.createdAt,
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
  return { user: profile };
}

export function signOutAccount(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
