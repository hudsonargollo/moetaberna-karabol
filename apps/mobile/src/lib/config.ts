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
export const GOOGLE_CLIENT_ID = '867375962703-qd3ms77tvi8ap89j690esho9bvdulj5v.apps.googleusercontent.com';
