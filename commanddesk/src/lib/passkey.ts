import { setStoredApiToken } from './api';

export interface PasskeyStatus {
  enrolled: boolean;
  count: number;
  rp_id: string;
  session_ttl_days: number;
}

export function isPasskeySupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

function base64urlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const buf = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function postJson<T>(url: string, body: unknown, bearer?: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchPasskeyStatus(): Promise<PasskeyStatus> {
  const res = await fetch('/api/auth/passkey/status');
  if (!res.ok) {
    throw new Error(`Passkey status failed (${res.status})`);
  }
  return (await res.json()) as PasskeyStatus;
}

export async function loginWithPasskey(): Promise<string> {
  const start = await postJson<{ challenge_id: string; public_key: Record<string, unknown> }>(
    '/api/auth/passkey/login/start',
    {},
  );
  const pk = start.public_key;
  const allow = Array.isArray(pk.allowCredentials)
    ? pk.allowCredentials.map((c: Record<string, unknown>) => ({
        ...c,
        id: base64urlToBytes(String(c.id)),
      }))
    : undefined;

  const assertion = (await navigator.credentials.get({
    publicKey: {
      ...(pk as unknown as PublicKeyCredentialRequestOptions),
      challenge: base64urlToBytes(String(pk.challenge)),
      allowCredentials: allow as PublicKeyCredentialDescriptor[] | undefined,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey prompt cancelled');
  }
  const resp = assertion.response as AuthenticatorAssertionResponse;
  const finish = await postJson<{ token: string }>('/api/auth/passkey/login/finish', {
    challenge_id: start.challenge_id,
    credential: {
      id: assertion.id,
      rawId: bytesToBase64url(assertion.rawId),
      type: assertion.type,
      response: {
        authenticatorData: bytesToBase64url(resp.authenticatorData),
        clientDataJSON: bytesToBase64url(resp.clientDataJSON),
        signature: bytesToBase64url(resp.signature),
        userHandle: resp.userHandle ? bytesToBase64url(resp.userHandle) : null,
      },
    },
  });
  setStoredApiToken(finish.token);
  return finish.token;
}

export async function registerPasskey(setupToken: string, label = 'Apple Passkey'): Promise<string> {
  const tok = setupToken.trim();
  const start = await postJson<{ challenge_id: string; public_key: Record<string, unknown> }>(
    '/api/auth/passkey/register/start',
    { label },
    tok,
  );
  const pk = start.public_key;
  const userObj = (pk.user ?? {}) as Record<string, unknown>;
  const exclude = Array.isArray(pk.excludeCredentials)
    ? pk.excludeCredentials.map((c: Record<string, unknown>) => ({
        ...c,
        id: base64urlToBytes(String(c.id)),
      }))
    : undefined;

  const cred = (await navigator.credentials.create({
    publicKey: {
      ...(pk as unknown as PublicKeyCredentialCreationOptions),
      challenge: base64urlToBytes(String(pk.challenge)),
      user: {
        ...(userObj as unknown as PublicKeyCredentialUserEntity),
        id: base64urlToBytes(String(userObj.id)),
      },
      excludeCredentials: exclude as PublicKeyCredentialDescriptor[] | undefined,
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Passkey registration cancelled');
  }
  const resp = cred.response as AuthenticatorAttestationResponse;
  const finish = await postJson<{ token: string }>(
    '/api/auth/passkey/register/finish',
    {
      challenge_id: start.challenge_id,
      credential: {
        id: cred.id,
        rawId: bytesToBase64url(cred.rawId),
        type: cred.type,
        response: {
          attestationObject: bytesToBase64url(resp.attestationObject),
          clientDataJSON: bytesToBase64url(resp.clientDataJSON),
        },
      },
    },
    tok,
  );
  setStoredApiToken(finish.token);
  return finish.token;
}
