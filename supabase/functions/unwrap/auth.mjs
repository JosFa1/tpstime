import { uuidPattern } from './handler.mjs';

export function schoolIdentity(user) {
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@trinityprep\.org$/.test(email) || !user.email_confirmed_at ||
      typeof user.id !== 'string' || !uuidPattern.test(user.id)) return null;

  // Google identity data comes from Supabase Auth. User-editable profile metadata is ignored.
  const google = Array.isArray(user.identities) && user.identities.find((identity) =>
    identity.provider === 'google' && typeof identity.identity_data?.email === 'string' &&
    identity.identity_data.email.trim().toLowerCase() === email);
  if (!google) return null;
  const data = google.identity_data;
  const given = typeof data.given_name === 'string' ? data.given_name.trim() : '';
  const full = typeof data.full_name === 'string' ? data.full_name : data.name;
  const fallback = typeof full === 'string' && !full.includes('@') ? full.trim().split(/\s/u)[0] : '';
  const valid = (name) => name && name.length <= 48 && /^\p{L}[\p{L}\p{M}'’\- ]*$/u.test(name);
  return { id: user.id, email, firstName: valid(given) ? given : valid(fallback) ? fallback : null };
}
