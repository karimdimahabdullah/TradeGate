export interface Env {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAIL: string;
  DEV_NO_AUTH?: string; // only honoured on localhost (set in .dev.vars)
  NOTION_TOKEN?: string; // Pages secret; Notion mirror is off when absent
  ACCESS_SERVICE_CLIENT_ID?: string; // Access service token client id the MT5 EA uses; MT5 import is off when absent
}
