// The settings and secrets Cloudflare Pages hands to every API function as `env`.
// DB is bound in wrangler.toml; the rest are Pages secrets (`wrangler pages secret put NAME`), or .dev.vars locally.
// Optional ones switch a feature off when missing, so a "feature does nothing" bug often means a secret isn't set.
export interface Env {
  DB: D1Database;
  AI?: Ai; // Workers AI ([env.production.ai] in wrangler.toml): corrects your English
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAIL: string;
  DEV_NO_AUTH?: string; // only honoured on localhost (set in .dev.vars)
  NOTION_TOKEN?: string; // Pages secret; Notion mirror is off when absent
  ACCESS_SERVICE_CLIENT_ID?: string; // Access service token client id the MT5 EA uses; MT5 import is off when absent
  VAPID_PUBLIC_KEY?: string; // Web Push application server key (base64url, uncompressed P-256 point)
  VAPID_PRIVATE_JWK?: string; // Pages secret: its private key as a JWK; push alerts are off when absent
}
