//+------------------------------------------------------------------+
//| TradeGateSync.mq5 — sends your MT5 positions to TradeGate.       |
//| On entry: TradeGate fills the matching checklist trade.          |
//| On close: exact exit, lots and net P&L; unmatched → MT5 Inbox.   |
//| Setup (once): Tools → Options → Expert Advisors → tick "Allow    |
//| WebRequest for listed URL" and add your TradeGate address.       |
//+------------------------------------------------------------------+
#property copyright "TradeGate"
#property version   "1.14"
#property strict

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
string       g_id = "", g_secret = "";            // token in use (inputs, or remembered from the first run)
const string CRED_FILE = "TradeGateSync.cred";   // MQL5\Files on this PC only

//--- inputs given: remember them; inputs empty: use the remembered ones
bool LoadCredentials()
  {
   if(AccessClientId != "" && AccessClientSecret != "")
     {
      g_id = AccessClientId;
      g_secret = AccessClientSecret;
      int w = FileOpen(CRED_FILE, FILE_WRITE | FILE_TXT | FILE_ANSI);
      if(w != INVALID_HANDLE) { FileWrite(w, g_id); FileWrite(w, g_secret); FileClose(w); }
      return true;
     }
   int h = FileOpen(CRED_FILE, FILE_READ | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE) return false;
   g_id = FileReadString(h);
   g_secret = FileReadString(h);
   FileClose(h);
   StringTrimLeft(g_id); StringTrimRight(g_id);
   StringTrimLeft(g_secret); StringTrimRight(g_secret);
   return g_id != "" && g_secret != "";
  }

//--- status on the chart AND in the Experts log (only when it changes)
void SetStatus(string s)
  {
   if(s != g_status) Print("TradeGateSync: ", s);
   g_status = s;
   string line = "TradeGate sync · " + g_status + " · sent " + IntegerToString(g_sent) + " · waiting " + IntegerToString(ArraySize(g_queue));
   Comment(line);
   // a label in the bottom-left corner too: the top-left comment can sit under the one-click trading panel
   if(ObjectFind(0, "TradeGateSync") < 0)
     {
      ObjectCreate(0, "TradeGateSync", OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_CORNER, CORNER_LEFT_LOWER);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_ANCHOR, ANCHOR_LEFT_LOWER);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_XDISTANCE, 10);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_YDISTANCE, 24);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_FONTSIZE, 10);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_COLOR, clrDodgerBlue);
      ObjectSetInteger(0, "TradeGateSync", OBJPROP_SELECTABLE, false);
     }
   ObjectSetString(0, "TradeGateSync", OBJPROP_TEXT, StringSubstr(line, 0, 160));
   ChartRedraw();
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

//--- broker server time → UTC seconds (offset rounded to 15 min; brokers shift it with DST)
long ToUtc(datetime t)
  {
   long off = (long)(TimeTradeServer() - TimeGMT());
   off = (long)MathRound(off / 900.0) * 900;
   return (long)t - off;
  }

string JsonEscape(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return s;
  }

string Num(double v, int digits) { return DoubleToString(v, digits); }

//--- one position as JSON from its deals; "" if it has no buy/sell entry deal
string PositionJson(ulong position_id)
  {
   if(!HistorySelectByPosition(position_id))
      return "";
   int n = HistoryDealsTotal();
   string symbol = "", dir = "";
   long opened = 0, closed = 0;
   double open_price = 0, vol_in = 0, vol_out = 0, close_value = 0, profit = 0, sl = 0, tp = 0;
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
         if(opened == 0) { opened = ToUtc((datetime)HistoryDealGetInteger(d, DEAL_TIME)); open_price = price; }
         symbol = HistoryDealGetString(d, DEAL_SYMBOL);
         dir = (type == DEAL_TYPE_BUY) ? "buy" : "sell";
         vol_in += vol;
         if(HistoryDealGetDouble(d, DEAL_SL) > 0) sl = HistoryDealGetDouble(d, DEAL_SL);
         if(HistoryDealGetDouble(d, DEAL_TP) > 0) tp = HistoryDealGetDouble(d, DEAL_TP);
        }
      else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY)
        {
         vol_out += vol;
         close_value += vol * price;
         closed = ToUtc((datetime)HistoryDealGetInteger(d, DEAL_TIME));
         if(HistoryDealGetDouble(d, DEAL_SL) > 0) sl = HistoryDealGetDouble(d, DEAL_SL);
         if(HistoryDealGetDouble(d, DEAL_TP) > 0) tp = HistoryDealGetDouble(d, DEAL_TP);
        }
     }
   if(dir == "" || vol_in <= 0) return "";
   bool is_closed = vol_out >= vol_in - 1e-8;
   if(!is_closed && PositionSelectByTicket(position_id))   // still open: live SL/TP
     {
      sl = PositionGetDouble(POSITION_SL);
      tp = PositionGetDouble(POSITION_TP);
     }
   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   if(digits <= 0) digits = 5;
   string json = StringFormat("{\"position_id\":\"%I64u\",\"symbol\":\"%s\",\"direction\":\"%s\",\"opened_at\":%I64d,\"open_price\":%s,\"sl\":%s,\"tp\":%s,\"lots\":%s",
                              position_id, JsonEscape(symbol), dir, opened, Num(open_price, digits), Num(sl, digits), Num(tp, digits), Num(vol_in, 2));
   if(is_closed)
      json += StringFormat(",\"closed_at\":%I64d,\"close_price\":%s,\"profit\":%s", closed, Num(close_value / vol_out, digits), Num(profit, 2));
   else
      json += ",\"closed_at\":null,\"close_price\":null,\"profit\":null";
   return json + "}";
  }

//--- POST a batch; true on HTTP 200
bool Post(string positions_json)
  {
   string body = StringFormat("{\"login\":\"%I64d\",\"positions\":[%s]}", AccountInfoInteger(ACCOUNT_LOGIN), positions_json);
   char data[], result[];
   string result_headers;
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8) - 1;   // drop the terminating zero
   ArrayResize(data, len);
   string headers = "Content-Type: application/json\r\nCF-Access-Client-Id: " + g_id
                    + "\r\nCF-Access-Client-Secret: " + g_secret + "\r\n";
   ResetLastError();
   int code = WebRequest("POST", TradeGateUrl + "/api/import/mt5", headers, 15000, data, result, result_headers);
   g_lastCode = code;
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
      Print("TradeGateSync: reply ", code, " headers: ", StringSubstr(hdr, 0, 400), " · body bytes: ", ArraySize(result));
      SetStatus(StringFormat("refused (%d): %s", code, Reason(reply)));
      return false;
     }
   SetStatus("last sync " + TimeToString(TimeLocal(), TIME_MINUTES) + " (" + CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8) + ")");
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
void Flush()
  {
   while(ArraySize(g_queue) > 0)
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
         break;
        }
      g_sent += count;
      ArrayRemove(g_queue, 0, take);
     }
   SetStatus(g_status);
  }

//--- queue every position with an entry deal since `from`, plus all open positions
void QueueSince(datetime from)
  {
   if(HistorySelect(from, TimeCurrent() + 86400))
      for(int i = 0; i < HistoryDealsTotal(); i++)
        {
         ulong d = HistoryDealGetTicket(i);
         long type = HistoryDealGetInteger(d, DEAL_TYPE);
         if((type == DEAL_TYPE_BUY || type == DEAL_TYPE_SELL) && HistoryDealGetInteger(d, DEAL_ENTRY) == DEAL_ENTRY_IN)
            Enqueue((ulong)HistoryDealGetInteger(d, DEAL_POSITION_ID));
        }
   for(int i = 0; i < PositionsTotal(); i++)
      Enqueue(PositionGetTicket(i));
  }

string BackfillFlag() { return "TradeGateSync_backfilled_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)); }

int OnInit()
  {
   if(!LoadCredentials())
     {
      Alert("TradeGateSync: enter the Access service token Client ID and Secret in the EA inputs (needed once, then remembered).");
      return INIT_PARAMETERS_INCORRECT;
     }
   bool full = ImportAllHistory && !GlobalVariableCheck(BackfillFlag());
   QueueSince(full ? 0 : TimeCurrent() - 7 * 86400);   // first run: all history; later: catch up a week
   SetStatus(StringFormat("started on account %I64d · %d positions to send (%s) · connecting to %s",
                          AccountInfoInteger(ACCOUNT_LOGIN), ArraySize(g_queue), full ? "all history" : "last 7 days", TradeGateUrl));
   EventSetTimer(1);   // send from the timer: OnInit must return quickly
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   ObjectDelete(0, "TradeGateSync");
   Comment("");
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
   Flush();
   if(ImportAllHistory && !GlobalVariableCheck(BackfillFlag()) && ArraySize(g_queue) == 0) GlobalVariableSet(BackfillFlag(), 1);
  }
//+------------------------------------------------------------------+
