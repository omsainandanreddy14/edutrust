import { URL } from 'url';

/**
 * Validates a MongoDB connection URI using strict URL parsing against an exact allowlist.
 * Replaces loose regex matching to prevent accidental connection to production or foreign hosts.
 * 
 * @param {string} uri - The MongoDB connection string
 * @returns {{ host: string, database: string }} Parsed host and database
 */
export const validateDatabaseUri = (uri) => {
  if (!uri || typeof uri !== 'string') {
    throw new Error('Database URI is required');
  }

  let parsedHost = '';
  let parsedDb = '';

  try {
    // Normalise protocol so standard WHATWG URL parser can extract hostname & pathname
    const normalised = uri.replace(/^mongodb(\+srv)?:\/\//i, 'http://');
    const parsed = new URL(normalised);
    parsedHost = parsed.hostname.toLowerCase();
    parsedDb = parsed.pathname.replace(/^\//, '').split('?')[0].toLowerCase();
  } catch (err) {
    throw new Error(`Invalid MongoDB connection URI format: ${err.message}`);
  }

  const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost']);
  const ALLOWED_DATABASES = new Set(['edutrust_risk_dev', 'edutrust_module1', 'edutrust_test']);

  if (!ALLOWED_HOSTS.has(parsedHost)) {
    throw new Error(
      `[Security Guard] Connection host "${parsedHost}" is forbidden. Only approved local development hosts (${Array.from(ALLOWED_HOSTS).join(', ')}) are permitted.`
    );
  }

  if (!ALLOWED_DATABASES.has(parsedDb)) {
    throw new Error(
      `[Security Guard] Database name "${parsedDb}" is not in the approved development allowlist (${Array.from(ALLOWED_DATABASES).join(', ')}). Production databases are strictly prohibited.`
    );
  }

  return { host: parsedHost, database: parsedDb };
};
