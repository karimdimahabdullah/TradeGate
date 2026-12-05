export interface Env {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAIL: string;
  DEV_NO_AUTH?: string; // only honoured on localhost (set in .dev.vars)
}
