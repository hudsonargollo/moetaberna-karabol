// API base is environment-driven so one build can point at dev/staging/prod.
// Defaults to the Moe Taberna Open Mic host; override with EXPO_PUBLIC_API_URL.
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://moe.clubemkt.digital/api';

// Venue the app opens on when nobody arrives through a table QR link. Override
// with EXPO_PUBLIC_VENUE_SLUG when the same build ships to another bar.
export const VENUE_SLUG = process.env.EXPO_PUBLIC_VENUE_SLUG ?? 'moetaberna';

// "Web application" OAuth client from https://console.cloud.google.com/apis/credentials,
// matching apps/api's GOOGLE_CLIENT_ID (same client, both sides check the same audience).
// AuthScreen logs the redirect URI to add to that client's Authorized redirect URIs
// on first run — Google rejects the sign-in request until it's whitelisted there.
// Swapping this client means swapping the api's GOOGLE_CLIENT_ID/SECRET in the same
// deploy: an id_token issued for one audience fails verification against the other.
export const GOOGLE_CLIENT_ID = '522416738037-fr6kqqrg2a7njcn2br5kdda9i84f767g.apps.googleusercontent.com';
