//+------------------------------------------------------------------+
//| TradeGateSync.mq5 — sends your MT5 positions to TradeGate.       |
//| On entry: TradeGate fills the matching checklist trade.          |
//| On close: exact exit, lots and net P&L; unmatched → MT5 Inbox.   |
//| Setup (once): Tools → Options → Expert Advisors → tick "Allow    |
//| WebRequest for listed URL" and add your TradeGate address.       |
//+------------------------------------------------------------------+
#property copyright "TradeGate"
#property version   "1.23"
#property strict

const string EA_VERSION = "1.23";   // keep equal to #property version (shown in the panel title)
input string TradeGateUrl       = "https://tradegate.cc.cd"; // TradeGate address
input string AccessClientId     = "";                        // Cloudflare Access service token: Client ID
input string AccessClientSecret = "";                        // Cloudflare Access service token: Client Secret
input bool   ImportAllHistory   = true;                      // First run: send the whole account history

int          g_batch = 10;     // positions per request: MT5's HTTP client drops large uploads; halves on connection errors
int          g_lastCode = 0;   // last WebRequest result (above 999 = MT5 connection error, no HTTP reply)
string       g_queue[];        // position tickets waiting to be sent (retried every 30 s)
string       g_status = "starting";
int          g_sent = 0;
bool         g_first = true;   // first timer tick does the initial (history) send
datetime     g_beat = 0;       // last accepted send: idle heartbeat keeps the live balance/equity fresh
datetime     g_catch = 0;      // last catch-up scan (closes MT5 may not report as a trade event, e.g. SL hit while offline)
double       g_dep = -1;       // first deposit (cached: scanning the whole history every minute gets slow over the years)
long         g_depAt = 0;
datetime     g_depScan = 0;
string       g_id = "", g_secret = "";            // token in use (inputs, or remembered from the first run)
const string CRED_FILE = "TradeGateSync.cred";   // 1.21 and older: the token in plain text (read once, then deleted)
const string CRED_ENC  = "TradeGateSync.key";    // 1.22+: the token AES-256 encrypted, MQL5\Files on this PC only

//--- Remembered token, encrypted. MQL5\Files is shared by every EA and indicator in this terminal, so the token is never
//--- written there in plain text. The key comes from this terminal's data folder: a copy of the file is useless on another
//--- PC or terminal (there you type the token once, as on any new install). Obfuscation against file-grabbing, not a vault:
//--- code that knows this exact scheme and runs in the same terminal could still decrypt it.
bool CredKey(uchar &key[])
  {
   uchar seed[], none[];
   StringToCharArray(TerminalInfoString(TERMINAL_DATA_PATH) + "|TradeGateSync|v1", seed, 0, WHOLE_ARRAY, CP_UTF8);
   return CryptEncode(CRYPT_HASH_SHA256, seed, none, key) == 32;
  }

void SaveCredentials()
  {
   uchar key[], plain[], enc[];
   if(!CredKey(key)) return;
   StringToCharArray(g_id + "\n" + g_secret, plain, 0, WHOLE_ARRAY, CP_UTF8);
   if(CryptEncode(CRYPT_AES256, plain, key, enc) <= 0) return;
   int w = FileOpen(CRED_ENC, FILE_WRITE | FILE_BIN);
   if(w != INVALID_HANDLE) { FileWriteArray(w, enc); FileClose(w); }
  }

bool ReadEncrypted()
  {
   uchar key[], enc[], plain[];
   if(!CredKey(key)) return false;
   int h = FileOpen(CRED_ENC, FILE_READ | FILE_BIN);
   if(h == INVALID_HANDLE) return false;
   FileReadArray(h, enc);
   FileClose(h);
   if(CryptDecode(CRYPT_AES256, enc, key, plain) <= 0) return false;
   string s = CharArrayToString(plain, 0, WHOLE_ARRAY, CP_UTF8);   // AES pads with zeros: the string ends at the first one
   int nl = StringFind(s, "\n");
   if(nl <= 0) return false;
   g_id = StringSubstr(s, 0, nl);
   g_secret = StringSubstr(s, nl + 1);
   return g_id != "" && g_secret != "";
  }

//--- inputs given: remember them (encrypted); inputs empty: use the remembered ones
bool LoadCredentials()
  {
   bool ok = false;
   if(AccessClientId != "" && AccessClientSecret != "")
     {
      g_id = AccessClientId;
      g_secret = AccessClientSecret;
      ok = true;
     }
   else if(ReadEncrypted()) return true;
   else
     {
      int h = FileOpen(CRED_FILE, FILE_READ | FILE_TXT | FILE_ANSI);   // token remembered by 1.21 or older
      if(h != INVALID_HANDLE)
        {
         g_id = FileReadString(h);
         g_secret = FileReadString(h);
         FileClose(h);
         StringTrimLeft(g_id); StringTrimRight(g_id);
         StringTrimLeft(g_secret); StringTrimRight(g_secret);
         ok = g_id != "" && g_secret != "";
        }
     }
   if(!ok) return false;
   SaveCredentials();
   if(FileIsExist(CRED_FILE)) FileDelete(CRED_FILE);   // no plain-text copy left behind
   return true;
  }

//--- on-chart panel (styled like Position Sizer)
#define PFX "TGS_"
bool   g_ok = false;          // last send accepted by TradeGate
string g_lastSync = "–";      // time of the last accepted send
string g_lastBatch = "–";     // "10 received · 0 linked · 10 Inbox"
string g_account = "";        // "11270489 · Personal"
bool   g_collapsed = false;
int    g_px = 10, g_py = 26;  // panel position (unscaled px); dragged by the title bar, remembered per account
bool   g_drag = false, g_wasDown = false;
int    g_dx = 0, g_dy = 0;    // grab offset inside the title bar (screen px)
const int PANEL_W = 300;
double g_scale = 1.0;         // screen DPI / 96, so text and boxes line up on high-DPI screens

int S(int v) { return (int)MathRound(v * g_scale); }

void Rect(string n, int x, int y, int w, int h, color bg, color border)
  {
   string o = PFX + n;
   if(ObjectFind(0, o) < 0) ObjectCreate(0, o, OBJ_RECTANGLE_LABEL, 0, 0, 0);
   ObjectSetInteger(0, o, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, o, OBJPROP_XDISTANCE, S(x)); ObjectSetInteger(0, o, OBJPROP_YDISTANCE, S(y));
   ObjectSetInteger(0, o, OBJPROP_XSIZE, S(w));     ObjectSetInteger(0, o, OBJPROP_YSIZE, S(h));
   ObjectSetInteger(0, o, OBJPROP_BGCOLOR, bg);     ObjectSetInteger(0, o, OBJPROP_COLOR, border);
   ObjectSetInteger(0, o, OBJPROP_BORDER_TYPE, BORDER_FLAT);
   ObjectSetInteger(0, o, OBJPROP_SELECTABLE, false); ObjectSetInteger(0, o, OBJPROP_HIDDEN, true);
  }

void Text(string n, int x, int y, string s, color c, int size = 9, string font = "Arial")
  {
   string o = PFX + n;
   if(ObjectFind(0, o) < 0) ObjectCreate(0, o, OBJ_LABEL, 0, 0, 0);
   ObjectSetInteger(0, o, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, o, OBJPROP_XDISTANCE, S(x)); ObjectSetInteger(0, o, OBJPROP_YDISTANCE, S(y));
   ObjectSetString(0, o, OBJPROP_TEXT, s);          ObjectSetString(0, o, OBJPROP_FONT, font);
   ObjectSetInteger(0, o, OBJPROP_FONTSIZE, size);  ObjectSetInteger(0, o, OBJPROP_COLOR, c);
   ObjectSetInteger(0, o, OBJPROP_SELECTABLE, false); ObjectSetInteger(0, o, OBJPROP_HIDDEN, true);
  }

//--- read-only value box (white field, like Position Sizer's inputs)
void Box(string n, int x, int y, int w, string s, color c, color bg = clrWhite)
  {
   string o = PFX + n;
   if(ObjectFind(0, o) < 0) ObjectCreate(0, o, OBJ_EDIT, 0, 0, 0);
   ObjectSetInteger(0, o, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, o, OBJPROP_XDISTANCE, S(x)); ObjectSetInteger(0, o, OBJPROP_YDISTANCE, S(y));
   ObjectSetInteger(0, o, OBJPROP_XSIZE, S(w));     ObjectSetInteger(0, o, OBJPROP_YSIZE, S(20));
   ObjectSetString(0, o, OBJPROP_TEXT, s);          ObjectSetString(0, o, OBJPROP_FONT, "Arial");
   ObjectSetInteger(0, o, OBJPROP_FONTSIZE, 9);     ObjectSetInteger(0, o, OBJPROP_COLOR, c);
   ObjectSetInteger(0, o, OBJPROP_BGCOLOR, bg);     ObjectSetInteger(0, o, OBJPROP_BORDER_COLOR, C'171,173,179');
   ObjectSetInteger(0, o, OBJPROP_ALIGN, ALIGN_RIGHT);
   ObjectSetInteger(0, o, OBJPROP_READONLY, true);
   ObjectSetInteger(0, o, OBJPROP_SELECTABLE, false); ObjectSetInteger(0, o, OBJPROP_HIDDEN, true);
  }

void Btn(string n, int x, int y, int w, int h, string s, int size = 9)
  {
   string o = PFX + n;
   if(ObjectFind(0, o) < 0) ObjectCreate(0, o, OBJ_BUTTON, 0, 0, 0);
   ObjectSetInteger(0, o, OBJPROP_CORNER, CORNER_LEFT_UPPER);
   ObjectSetInteger(0, o, OBJPROP_XDISTANCE, S(x)); ObjectSetInteger(0, o, OBJPROP_YDISTANCE, S(y));
   ObjectSetInteger(0, o, OBJPROP_XSIZE, S(w));     ObjectSetInteger(0, o, OBJPROP_YSIZE, S(h));
   ObjectSetString(0, o, OBJPROP_TEXT, s);          ObjectSetString(0, o, OBJPROP_FONT, "Arial");
   ObjectSetInteger(0, o, OBJPROP_FONTSIZE, size);  ObjectSetInteger(0, o, OBJPROP_COLOR, clrBlack);
   ObjectSetInteger(0, o, OBJPROP_BGCOLOR, C'225,225,225'); ObjectSetInteger(0, o, OBJPROP_BORDER_COLOR, C'171,173,179');
   ObjectSetInteger(0, o, OBJPROP_STATE, false);
   ObjectSetInteger(0, o, OBJPROP_SELECTABLE, false); ObjectSetInteger(0, o, OBJPROP_HIDDEN, true);
  }

//--- draws (or redraws) the whole panel from the current state
void Draw()
  {
   const int X = g_px, Y = g_py, W = PANEL_W, L = X + 12, V = X + 112, VW = 176;
   int open = PositionsTotal();
   bool starting = StringFind(g_status, "started") == 0;
   string state = g_ok ? "● Connected" : starting ? "Connecting…" : "● Not syncing";
   color sc = g_ok ? C'0,128,0' : starting ? C'184,134,11' : clrRed;
   int H = g_collapsed ? 24 : 280;

   Rect("bg", X, Y, W, H, C'240,240,240', C'160,160,160');
   Text("title", X + 8, Y + 4, (g_collapsed ? "▶" : "▼") + "TradeGate Sync (ver. " + EA_VERSION + ")", clrBlack, 10, "Arial Bold");
   Btn("min", X + W - 24, Y + 3, 18, 18, g_collapsed ? "□" : "_", 8);
   if(g_collapsed) { ObjectsDeleteAll(0, PFX + "b_"); ChartRedraw(); return; }

   int y = Y + 32;
   Text("b_l1", L, y + 3, "Status:", clrBlack);       Box("b_v1", V, y, VW, state, sc);                         y += 26;
   Text("b_l2", L, y + 3, "Account:", clrBlack);      Box("b_v2", V, y, VW, g_account, clrBlack);               y += 26;
   Text("b_lb", L, y + 3, "Balance / equity:", clrBlack);
   Box("b_vb", V, y, VW, DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) + " / " + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2), clrBlack); y += 26;
   Text("b_l3", L, y + 3, "Last sync:", clrBlack);    Box("b_v3", V, y, VW, g_lastSync, clrBlack);              y += 26;
   Text("b_l4", L, y + 3, "Sent / waiting:", clrBlack);
   Box("b_v4", V, y, VW, IntegerToString(g_sent) + " / " + IntegerToString(ArraySize(g_queue)), clrBlack, C'230,230,230'); y += 26;
   Text("b_l5", L, y + 3, "Last batch:", clrBlack);   Box("b_v5", V, y, VW, g_lastBatch, clrBlack, C'230,230,230'); y += 26;
   Text("b_l6", L, y + 3, "Open in MT5:", clrBlack);
   Box("b_v6", V, y, VW, IntegerToString(open) + (open == 1 ? " position" : " positions"), open > 0 ? C'0,90,200' : clrBlack); y += 30;
   string msg = g_ok ? "Trades sync automatically · Inbox on the Trades page" : g_status;
   Text("b_msg", L, y, StringSubstr(msg, 0, 52), g_ok ? C'90,90,90' : clrRed, 8);                              y += 18;
   Btn("b_sync", L, y, 130, 24, "Sync now");
   Btn("b_all", L + 146, y, 130, 24, "Resend all");                                                              y += 32;
   Text("b_foot", L, y, StringSubstr(TradeGateUrl, 8), C'0,128,0', 8);
   ChartRedraw();
  }

//--- integer field from the server's JSON reply ("received":10 → 10)
//--- string field from the server's JSON reply ("challenge":"FundingPips 5K Phase 1"); "" if null/absent
string JsonStr(string s, string key)
  {
   int i = StringFind(s, "\"" + key + "\":\"");
   if(i < 0) return "";
   int a = i + StringLen(key) + 4, b = StringFind(s, "\"", a);
   return b > a ? StringSubstr(s, a, b - a) : "";
  }

//--- what MT5 knows about the account: firm/broker, server, first deposit (account size) and its time (UTC)
string AccountJson()
  {
   if(g_dep <= 0 && TimeLocal() - g_depScan >= 3600)   // found once, then cached; not found: look again hourly
     {
      g_depScan = TimeLocal();
      if(HistorySelect(0, TimeCurrent() + 86400))
         for(int i = 0; i < HistoryDealsTotal(); i++)
           {
            ulong d = HistoryDealGetTicket(i);
            if(HistoryDealGetInteger(d, DEAL_TYPE) == DEAL_TYPE_BALANCE && HistoryDealGetDouble(d, DEAL_PROFIT) > 0)
              { g_dep = HistoryDealGetDouble(d, DEAL_PROFIT); g_depAt = ToUtc((datetime)HistoryDealGetInteger(d, DEAL_TIME)); break; }
           }
     }
   double dep = MathMax(g_dep, 0); long depAt = g_depAt;
   return StringFormat(",\"ea\":\"%s\",\"company\":\"%s\",\"server\":\"%s\",\"first_deposit\":%s,\"first_deposit_at\":%s,\"balance\":%s,\"equity\":%s",
                       EA_VERSION, JsonEscape(AccountInfoString(ACCOUNT_COMPANY)), JsonEscape(AccountInfoString(ACCOUNT_SERVER)),
                       dep > 0 ? DoubleToString(dep, 2) : "null", depAt > 0 ? IntegerToString(depAt) : "null",
                       DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2), DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2));
  }

long JsonInt(string s, string key)
  {
   int i = StringFind(s, "\"" + key + "\":");
   return i < 0 ? 0 : StringToInteger(StringSubstr(s, i + StringLen(key) + 3, 12));
  }

//--- status in the Experts log (only when it changes) and on the panel
void SetStatus(string s)
  {
   if(s != g_status) Print("TradeGateSync: ", s);
   g_status = s;
   Draw();
  }

//--- short reason from a refusal page: HTML <title> or the JSON body
string Reason(string body)
  {
   int a = StringFind(body, "<title>");
   if(a >= 0)
     {
      int b = StringFind(body, "</title>", a);
      if(b > a) return StringSubstr(body, a + 7, b - a - 7);
     }
   return StringSubstr(body, 0, 160);
  }

//--- broker server time → UTC seconds. The offset is today's (rounded to 15 min), corrected for the week the time falls
//--- in: brokers move their clock with daylight saving, so history from the other DST season would otherwise be an hour
//--- off. The forex week always opens Sunday 17:00 New York; the first EURUSD bar of a week therefore shows that week's
//--- offset. Only the difference to this week's is used, so a broker that opens a few minutes late changes nothing.
//--- No chart history for a week (not downloaded yet): today's offset, as in 1.21.
string   g_fx = "";              // the account's EURUSD (any suffix), found once
bool     g_fxLooked = false;
datetime g_wkKey[];  long g_wkOff[];   // measured week offsets (server week start → seconds)

bool UsDst(datetime sundayUtc)   // US DST in force at 17:00 NY that Sunday: 2nd Sunday of March → 1st Sunday of November
  {
   MqlDateTime d; TimeToStruct(sundayUtc, d);
   if(d.mon < 3 || d.mon > 11) return false;
   if(d.mon > 3 && d.mon < 11) return true;
   int nth = (d.day - 1) / 7 + 1;          // which Sunday of the month
   return d.mon == 3 ? nth >= 2 : nth < 1; // November: the 1st Sunday is already standard time at 17:00
  }

string FxSymbol()
  {
   if(g_fxLooked) return g_fx;
   g_fxLooked = true;
   string pref[] = {"EURUSD", "GBPUSD", "USDJPY"};
   for(int p = 0; p < ArraySize(pref) && g_fx == ""; p++)
      for(int i = 0; i < SymbolsTotal(false); i++)
        {
         string n = SymbolName(i, false);
         if(StringFind(n, pref[p]) == 0 && SymbolInfoInteger(n, SYMBOL_TRADE_CALC_MODE) == SYMBOL_CALC_MODE_FOREX) { g_fx = n; break; }
        }
   if(g_fx != "") SymbolSelect(g_fx, true);
   return g_fx;
  }

datetime WeekStart(datetime t) { return t - (datetime)(((long)t + 3 * 86400) % (7 * 86400)); }   // Monday 00:00 (server); 1970-01-01 was a Thursday

//--- server minus UTC (seconds) measured from the forex open of the week containing server time t; -1 = unknown
long WeekOffset(datetime t)
  {
   datetime wk = WeekStart(t);
   for(int i = 0; i < ArraySize(g_wkKey); i++) if(g_wkKey[i] == wk) return g_wkOff[i];
   string fx = FxSymbol();
   if(fx == "") return -1;
   MqlRates r[];
   int n = CopyRates(fx, PERIOD_H1, wk - 2 * 86400, wk + 2 * 86400, r);   // Saturday → Wednesday
   if(n <= 0) return -1;                                                 // not downloaded yet: try again next time
   datetime first = r[0].time;                                            // the week's first bar (market shut Saturday)
   datetime sunday = wk - 86400;                                          // that Sunday's date
   long off = (long)first - ((long)sunday + (UsDst(sunday) ? 21 : 22) * 3600);
   off = (long)MathRound(off / 900.0) * 900;
   if(MathAbs(off) > 15 * 3600) return -1;
   int k = ArraySize(g_wkKey);
   if(k >= 600) { ArrayRemove(g_wkKey, 0, 100); ArrayRemove(g_wkOff, 0, 100); k -= 100; }   // ~11 years of weeks
   ArrayResize(g_wkKey, k + 1); ArrayResize(g_wkOff, k + 1);
   g_wkKey[k] = wk; g_wkOff[k] = off;
   return off;
  }

long ToUtc(datetime t)
  {
   long off = (long)(TimeTradeServer() - TimeGMT());
   off = (long)MathRound(off / 900.0) * 900;
   // Corrected only for a real clock change: the two weeks are in different DST seasons and differ by exactly one hour
   // (a late open in a holiday week, or a gap in the chart history, changes nothing).
   datetime nowT = TimeTradeServer();
   long then = WeekOffset(t), now = WeekOffset(nowT);
   if(then != -1 && now != -1 && MathAbs(then - now) == 3600 && UsDst(WeekStart(t) - 86400) != UsDst(WeekStart(nowT) - 86400)) off += then - now;
   return (long)t - off;
  }

string JsonEscape(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return s;
  }

string Num(double v, int digits) { return DoubleToString(v, digits); }

//--- highest and lowest price while a position was open (server times), from 1-minute bars. The minutes holding the entry and
//--- the exit are left out (they include prices from before and after the trade); the two fills themselves always count.
//--- Bars are bid prices, so a sell's worst point misses the spread. False = MT5 has no 1-minute bars that far back.
bool Extremes(string symbol, datetime from, datetime to, double a, double b, double &hi, double &lo)
  {
   hi = MathMax(a, b); lo = MathMin(a, b);
   if(to - from < 120) return true;   // no full minute inside
   MqlRates r[];
   SymbolSelect(symbol, true);
   int n = CopyRates(symbol, PERIOD_M1, from, to, r);
   datetime first = (datetime)SeriesInfoInteger(symbol, PERIOD_M1, SERIES_FIRSTDATE);
   if(n <= 0 || first == 0 || first > from) return false;
   for(int i = 0; i < n; i++)
     {
      if(r[i].time < from || r[i].time + 60 > to) continue;
      hi = MathMax(hi, r[i].high); lo = MathMin(lo, r[i].low);
     }
   return true;
  }

//--- MT5 fetches old bars in the background, so the first request for them comes back empty. Those positions are sent without
//--- prices right away and again a minute later, up to 5 rounds (after that the broker simply has no bars that far back).
string   g_noPx[];
int      g_pxRound = 0;
datetime g_pxAt = 0;

void RetryPrices()
  {
   if(ArraySize(g_noPx) == 0 || ArraySize(g_queue) > 0 || TimeLocal() - g_pxAt < 60) return;
   g_pxAt = TimeLocal(); g_pxRound++;
   for(int i = 0; i < ArraySize(g_noPx); i++) Enqueue((ulong)StringToInteger(g_noPx[i]));
   ArrayFree(g_noPx);
  }

//--- one position as JSON from its deals; "" if it has no buy/sell entry deal
string PositionJson(ulong position_id)
  {
   if(!HistorySelectByPosition(position_id))
      return "";
   int n = HistoryDealsTotal();
   string symbol = "", dir = "";
   long opened = 0, closed = 0;
   datetime t_in = 0, t_out = 0;   // the same two times in server time (for the price bars)
   double open_price = 0, vol_in = 0, vol_out = 0, close_value = 0, profit = 0, sl = 0, tp = 0;
   double sl_in = 0, sl_now = 0;   // initial stop (entry deal) and the stop now / at the close (after trailing)
   for(int i = 0; i < n; i++)
     {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0) continue;
      long type = HistoryDealGetInteger(d, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
      long entry = HistoryDealGetInteger(d, DEAL_ENTRY);
      double vol = HistoryDealGetDouble(d, DEAL_VOLUME);
      double price = HistoryDealGetDouble(d, DEAL_PRICE);
      profit += HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_COMMISSION)
                + HistoryDealGetDouble(d, DEAL_SWAP) + HistoryDealGetDouble(d, DEAL_FEE);
      if(entry == DEAL_ENTRY_IN)
        {
         if(opened == 0) { t_in = (datetime)HistoryDealGetInteger(d, DEAL_TIME); opened = ToUtc((datetime)HistoryDealGetInteger(d, DEAL_TIME)); open_price = price; }
         symbol = HistoryDealGetString(d, DEAL_SYMBOL);
         dir = (type == DEAL_TYPE_BUY) ? "buy" : "sell";
         vol_in += vol;
         if(sl_in == 0 && HistoryDealGetDouble(d, DEAL_SL) > 0) sl_in = HistoryDealGetDouble(d, DEAL_SL);   // first entry's stop
         if(HistoryDealGetDouble(d, DEAL_TP) > 0) tp = HistoryDealGetDouble(d, DEAL_TP);
        }
      else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY)
        {
         vol_out += vol;
         close_value += vol * price;
         t_out = (datetime)HistoryDealGetInteger(d, DEAL_TIME);
         closed = ToUtc((datetime)HistoryDealGetInteger(d, DEAL_TIME));
         if(HistoryDealGetDouble(d, DEAL_SL) > 0) sl_now = HistoryDealGetDouble(d, DEAL_SL);   // trailed stop at the close
         if(HistoryDealGetDouble(d, DEAL_TP) > 0) tp = HistoryDealGetDouble(d, DEAL_TP);
        }
     }
   if(dir == "" || vol_in <= 0) return "";
   bool is_closed = vol_out >= vol_in - 1e-8;
   if(!is_closed && PositionSelectByTicket(position_id))   // still open: live SL/TP
     {
      sl_now = PositionGetDouble(POSITION_SL);
      tp = PositionGetDouble(POSITION_TP);
     }
   // R is measured from the INITIAL stop (you trail by structure). No stop on the entry deal: the earliest one known.
   sl = sl_in > 0 ? sl_in : sl_now;
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   if(digits <= 0) digits = 5;
   string json = StringFormat("{\"position_id\":\"%I64u\",\"symbol\":\"%s\",\"direction\":\"%s\",\"opened_at\":%I64d,\"open_price\":%s,\"sl\":%s,\"sl_now\":%s,\"tp\":%s,\"lots\":%s",
                              position_id, JsonEscape(symbol), dir, opened, Num(open_price, digits), Num(sl, digits), Num(sl_now, digits), Num(tp, digits), Num(vol_in, 8));
   double hi = 0, lo = 0;
   bool px = is_closed && Extremes(symbol, t_in, t_out, open_price, close_value / vol_out, hi, lo);
   if(is_closed && !px && g_pxRound < 5) { int k = ArraySize(g_noPx); ArrayResize(g_noPx, k + 1); g_noPx[k] = StringFormat("%I64u", position_id); g_pxAt = TimeLocal(); }
   if(px)
      json += StringFormat(",\"high\":%s,\"low\":%s", Num(hi, digits), Num(lo, digits));
   if(is_closed)
      json += StringFormat(",\"closed_at\":%I64d,\"close_price\":%s,\"profit\":%s", closed, Num(close_value / vol_out, digits), Num(profit, 2));
   else
      json += ",\"closed_at\":null,\"close_price\":null,\"profit\":null";
   return json + "}";
  }

//--- POST a batch; true on HTTP 200
bool Post(string positions_json)
  {
   string body = StringFormat("{\"login\":\"%I64d\"%s,\"positions\":[%s]}", AccountInfoInteger(ACCOUNT_LOGIN), AccountJson(), positions_json);
   char data[], result[];
   string result_headers;
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8) - 1;   // drop the terminating zero
   ArrayResize(data, len);
   string headers = "Content-Type: application/json\r\nCF-Access-Client-Id: " + g_id
                    + "\r\nCF-Access-Client-Secret: " + g_secret + "\r\n";
   ResetLastError();
   int code = WebRequest("POST", TradeGateUrl + "/api/import/mt5", headers, 15000, data, result, result_headers);
   g_lastCode = code;
   g_ok = (code == 200);
   if(code == -1)
     {
      int err = GetLastError();
      SetStatus((err == 4014) ? "add " + TradeGateUrl + " in Tools > Options > Expert Advisors > Allow WebRequest"
                              : StringFormat("network error %d (will retry)", err));
      return false;
     }
   if(code != 200)
     {
      string reply = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
      string hdr = result_headers;
      StringReplace(hdr, "\r\n", " | ");
      string st = StringFormat("refused (%d): %s", code, Reason(reply));
      if(st != g_status) Print("TradeGateSync: reply ", code, " headers: ", StringSubstr(hdr, 0, 400), " · body bytes: ", ArraySize(result));   // once per new reason, not every 30 s
      SetStatus(st);
      return false;
     }
   string ok = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(StringFind(ok, "\"ok\":true") < 0)
     {
      g_ok = false; g_lastCode = 502;
      SetStatus("unexpected reply (sign-in page?): check the service token");
      return false;
     }
   GlobalVariableSet(LastOkKey(), (double)TimeCurrent());   // restart catches up from here
   bool beat = positions_json == "";   // heartbeat: balance/equity only
   g_beat = TimeLocal();
   g_lastSync = TimeToString(TimeLocal(), TIME_DATE | TIME_SECONDS);
   if(!beat) g_lastBatch = StringFormat("%I64d sent · %I64d linked · %I64d Inbox", JsonInt(ok, "received"), JsonInt(ok, "linked"), JsonInt(ok, "inbox"));
   string ch = JsonStr(ok, "challenge"), firm = JsonStr(ok, "firm");
   g_account = IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + " · "
               + (ch != "" ? "Prop · " + ch : firm != "" ? "Prop · " + firm + " (not set up)" : "Personal");
   if(StringFind(ok, "\"created\":true") >= 0) Print("TradeGateSync: created prop challenge '", ch, "' in TradeGate (check phase and rules there)");
   if(beat) { Draw(); return true; }   // no Experts log line every minute
   SetStatus("last sync " + TimeToString(TimeLocal(), TIME_MINUTES) + " (" + ok + ")");
   return true;
  }

void Enqueue(ulong position_id)
  {
   string id = StringFormat("%I64u", position_id);
   for(int i = 0; i < ArraySize(g_queue); i++) if(g_queue[i] == id) return;
   int k = ArraySize(g_queue);
   ArrayResize(g_queue, k + 1);
   g_queue[k] = id;
  }

//--- send everything queued, BATCH at a time; failed batches stay queued
int    g_fails = 0;      // consecutive server errors (5xx) for the position at the head of the queue
string g_failId = "";

void Flush()
  {
   int sends = 0;
   while(ArraySize(g_queue) > 0 && sends++ < 20)   // at most 20 requests per call: the timer continues, the chart never freezes
     {
      int take = MathMin(g_batch, ArraySize(g_queue));
      string parts = "";
      int count = 0;
      for(int i = 0; i < take; i++)
        {
         string j = PositionJson((ulong)StringToInteger(g_queue[i]));
         if(j == "") continue;
         parts += (count++ > 0 ? "," : "") + j;
        }
      if(count > 0 && !Post(parts))
        {
         if((g_lastCode > 999 || g_lastCode == -1) && g_batch > 1) g_batch = MathMax(1, g_batch / 2);   // retry smaller next tick
         if(g_lastCode == 400 || g_lastCode == 413)   // TradeGate refused the data itself: isolate it, never block the queue forever
           {
            if(g_batch > 1) { g_batch = 1; continue; }
            Print("TradeGateSync: position ", g_queue[0], " was refused by TradeGate and skipped (", g_status, ")");
            ArrayRemove(g_queue, 0, 1);
            continue;
           }
         if(g_lastCode >= 500 && g_lastCode <= 599)   // server error: find the one position causing it, never block the rest
           {
            if(g_batch > 1) { g_batch = 1; break; }
            if(g_failId != g_queue[0]) { g_failId = g_queue[0]; g_fails = 0; }
            if(++g_fails >= 5)
              {
               Print("TradeGateSync: position ", g_queue[0], " failed 5 times on the server and was skipped (", g_status, ")");
               ArrayRemove(g_queue, 0, 1);
               g_fails = 0;
               continue;
              }
           }
         break;
        }
      if(count > 0) g_batch = MathMin(10, g_batch * 2);   // recovered: grow back to 10
      g_sent += count;
      ArrayRemove(g_queue, 0, take);
     }
   SetStatus(g_status);
  }

//--- queue every position with any deal (entry or close) since `from`, plus all open positions
void QueueSince(datetime from)
  {
   if(HistorySelect(from, TimeCurrent() + 86400))
      for(int i = 0; i < HistoryDealsTotal(); i++)
        {
         ulong d = HistoryDealGetTicket(i);
         long type = HistoryDealGetInteger(d, DEAL_TYPE);
         if(type == DEAL_TYPE_BUY || type == DEAL_TYPE_SELL)
            Enqueue((ulong)HistoryDealGetInteger(d, DEAL_POSITION_ID));
        }
   for(int i = 0; i < PositionsTotal(); i++)
      Enqueue(PositionGetTicket(i));
  }

string LastOkKey() { return "TradeGateSync_lastok_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)); }
//--- "23": 1.23 added the highest/lowest price, so its first run sends the whole history once more (no Resend all needed)
string BackfillFlag() { return "TradeGateSync_backfilled23b_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)); }

int OnInit()
  {
   if(!LoadCredentials())
     {
      Alert("TradeGateSync: enter the Access service token Client ID and Secret in the EA inputs (needed once, then remembered).");
      return INIT_PARAMETERS_INCORRECT;
     }
   g_scale = MathMax(1.0, TerminalInfoInteger(TERMINAL_SCREEN_DPI) / 96.0);
   g_account = StringFormat("%I64d", AccountInfoInteger(ACCOUNT_LOGIN));
   if(GlobalVariableCheck(PosKey("x"))) { g_px = (int)GlobalVariableGet(PosKey("x")); g_py = (int)GlobalVariableGet(PosKey("y")); }
   ChartSetInteger(0, CHART_EVENT_MOUSE_MOVE, true);   // needed to drag the panel
   ObjectDelete(0, "TradeGateSync");   // label from versions before 1.15
   Comment("");
   g_first = true; g_batch = 10; g_ok = false; g_beat = 0; g_catch = TimeLocal(); g_dep = -1; g_depScan = 0;   // globals survive a timeframe/symbol/account change
   ArrayFree(g_queue); ArrayFree(g_noPx); g_pxRound = 0;
   bool full = ImportAllHistory && !GlobalVariableCheck(BackfillFlag());
   datetime from = TimeCurrent() - 7 * 86400;   // catch up a week, or from the last accepted sync if that is older (EA off for weeks)
   if(GlobalVariableCheck(LastOkKey())) from = (datetime)MathMin((double)from, GlobalVariableGet(LastOkKey()) - 86400);
   QueueSince(full ? 0 : from);
   SetStatus(StringFormat("started on account %I64d · %d positions to send (%s) · connecting to %s",
                          AccountInfoInteger(ACCOUNT_LOGIN), ArraySize(g_queue), full ? "all history" : "last 7 days", TradeGateUrl));
   EventSetTimer(1);   // send from the timer: OnInit must return quickly
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   ObjectsDeleteAll(0, PFX);
   if(g_drag) ChartSetInteger(0, CHART_MOUSE_SCROLL, true);   // never leave the chart unscrollable
   Comment("");
  }

string PosKey(string k) { return "TradeGateSync_panel_" + k + "_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)); }

//--- drag the panel by its title bar (left button held); the chart doesn't scroll meanwhile
void OnMouse(int mx, int my, bool down)
  {
   bool inTitle = mx >= S(g_px) && mx <= S(g_px + PANEL_W - 28) && my >= S(g_py) && my <= S(g_py + 24);
   if(down && !g_wasDown && inTitle)
     {
      g_drag = true; g_dx = mx - S(g_px); g_dy = my - S(g_py);
      ChartSetInteger(0, CHART_MOUSE_SCROLL, false);
     }
   else if(down && g_drag)
     {
      int cw = (int)ChartGetInteger(0, CHART_WIDTH_IN_PIXELS), ch = (int)ChartGetInteger(0, CHART_HEIGHT_IN_PIXELS);
      g_px = (int)MathRound(MathMax(0, MathMin(mx - g_dx, cw - S(60))) / g_scale);
      g_py = (int)MathRound(MathMax(0, MathMin(my - g_dy, ch - S(24))) / g_scale);
      Draw();
     }
   else if(!down && g_drag)
     {
      g_drag = false;
      ChartSetInteger(0, CHART_MOUSE_SCROLL, true);
      GlobalVariableSet(PosKey("x"), g_px); GlobalVariableSet(PosKey("y"), g_py);
     }
   g_wasDown = down;
  }

//--- panel buttons: minimise, Sync now (last 7 days), Resend all (whole history); mouse moves for dragging
void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam)
  {
   if(id == CHARTEVENT_MOUSE_MOVE) { OnMouse((int)lparam, (int)dparam, (StringToInteger(sparam) & 1) == 1); return; }
   if(id != CHARTEVENT_OBJECT_CLICK || StringFind(sparam, PFX) != 0) return;
   ObjectSetInteger(0, sparam, OBJPROP_STATE, false);
   if(sparam == PFX + "min") { g_collapsed = !g_collapsed; Draw(); return; }
   if(sparam == PFX + "b_sync") { QueueSince(TimeCurrent() - 7 * 86400); SetStatus("syncing the last 7 days…"); Flush(); }
   if(sparam == PFX + "b_all")  { g_pxRound = 0; QueueSince(0); SetStatus("resending the whole history…"); Flush(); }
  }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
  {
   // a new deal (entry / partial / close) or a changed SL/TP: resend that position
   if((trans.type == TRADE_TRANSACTION_DEAL_ADD || trans.type == TRADE_TRANSACTION_POSITION) && trans.position > 0)
     {
      Enqueue(trans.position);
      Flush();
     }
  }

void OnTimer()
  {
   if(g_first) { g_first = false; EventKillTimer(); EventSetTimer(30); }
   if(TimeLocal() - g_catch >= 600 && TerminalInfoInteger(TERMINAL_CONNECTED))   // every 10 min: resend the last day (catches closes MT5 never reported)
     { g_catch = TimeLocal(); QueueSince(TimeCurrent() - 86400); }
   RetryPrices();
   Flush();
   if(ArraySize(g_queue) == 0 && TimeLocal() - g_beat >= 60) Post("");   // live balance/equity once a minute when idle
   // history counts as imported only after TradeGate accepted it (a first run that starts offline must not skip it)
   if(ImportAllHistory && !GlobalVariableCheck(BackfillFlag()) && ArraySize(g_queue) == 0 && ArraySize(g_noPx) == 0 && g_ok) GlobalVariableSet(BackfillFlag(), 1);   // nor while old prices are still being retried
  }
//+------------------------------------------------------------------+
