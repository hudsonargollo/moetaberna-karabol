import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  // Where staff's screen uploads are kept. In production this is a volume.
  mediaDir: process.env.MEDIA_DIR ?? './media',
  databaseUrl: required('DATABASE_URL', 'postgresql://karaoke:karaoke@localhost:5432/karaoke'),
  redisUrl: required('REDIS_URL', 'redis://localhost:6379'),
  jwtSecret: required('JWT_SECRET', 'dev-secret-change-me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  appEncryptionKey: required('APP_ENCRYPTION_KEY', 'dev-encryption-key-change-me'),
  youtubeApiKey: process.env.YOUTUBE_API_KEY,
  // ISO 3166-1 alpha-2; used for search regionCode and region-restriction checks.
  youtubeRegionCode: process.env.YOUTUBE_REGION_CODE ?? 'BO',
  // Web-type OAuth client from Google Cloud Console — see /auth/google.
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  // Public base URL used to build patron-facing links (QR join URL, TV-board
  // join URL, /board redirect). Override per environment; defaults to the
  // Moe Taberna Open Mic host.
  publicAppUrl: process.env.PUBLIC_APP_URL ?? 'https://moe.clubemkt.digital',
};
