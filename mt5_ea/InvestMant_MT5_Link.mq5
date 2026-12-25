//+------------------------------------------------------------------+
//|                                          InvestMant_MT5_Link.mq5 |
//|  Multi-Account Zero-Password Bridge + v32 Chart Signals & Bot    |
//|  Works with ANY broker (Exness, FundedNext, XM, IC Markets, etc.)|
//+------------------------------------------------------------------+
#property copyright "InvestMant"
#property version   "2.10"
#property strict

input bool   InpUseFileBridge   = true;                    // ZERO-CONFIG local EC2/PC bridge (no WebRequest whitelist needed!)
input string InpHubUrl          = "http://127.0.0.1:3000"; // Used only if InpUseFileBridge=false (remote PC/VPS)
input string InpAccountId       = "exness_trial6";         // Unique account ID in InvestMant Hub
input string InpAccountLabel    = "Exness MT5";            // Display label in InvestMant UI
input string InpPairToken       = "";                      // 1-time PairToken from InvestMant MT5 Live panel
input string InpSymbolsCsv      = "XAUUSDm,XAGUSDm,EURUSDm,GBPUSDm,USDJPYm,GBPJPYm,AUDUSDm"; // Auto-resolves suffix!
input int    InpPushIntervalMs  = 1000;                    // Sync interval (ms)
input bool   InpDrawSignals     = true;                    // Draw v32 Analysis HUD + Entry/SL/TP1/TP2 lines right on MT5 chart!
input bool   InpAllowLiveOrders = false;                   // DEFAULT FALSE (READ-ONLY). Must also unlock Hub LIVE/AUTO!
input double InpMaxOrderLots    = 0.10;                    // Hard max lot cap per order
input int    InpSlippagePoints  = 30;                      // Max allowed slippage (points)
input int    InpHistoryBars     = 300;                     // Candles pushed per TF

string   g_symbols[];
datetime g_lastBarPush = 0;

string JsonEsc(string s)
{
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", " ");
   StringReplace(s, "\n", " ");
   return s;
}

string CleanBaseSym(string sym)
{
   string u = sym;
   StringToUpper(u);
   int len = StringLen(u);
   if(len > 6 && (StringSubstr(u, len - 1, 1) == "M" || StringSubstr(u, len - 1, 1) == "C" || StringSubstr(u, len - 1, 1) == "Z"))
      u = StringSubstr(u, 0, len - 1);
   return u;
}

string MaskLogin(long login)
{
   string s = IntegerToString(login);
   int n = StringLen(s);
   if(n <= 4) return s;
   return "***" + StringSubstr(s, n - 4);
}

ENUM_TIMEFRAMES TfFromStr(string tf)
{
   if(tf == "1m") return PERIOD_M1;
   if(tf == "3m") return PERIOD_M3;
   if(tf == "5m") return PERIOD_M5;
   if(tf == "15m") return PERIOD_M15;
   if(tf == "30m") return PERIOD_M30;
   if(tf == "1H" || tf == "1h") return PERIOD_H1;
   if(tf == "4H" || tf == "4h") return PERIOD_H4;
   if(tf == "1D" || tf == "D") return PERIOD_D1;
   return PERIOD_CURRENT; // sentinel for invalid/unsupported TF (caller checks!)
}

string ExtractJsonStr(string json, string key)
{
   string needle = "\"" + key + "\":\"";
   int p = StringFind(json, needle);
   if(p < 0) return "";
   int start = p + StringLen(needle);
   int end = StringFind(json, "\"", start);
   if(end < 0) return "";
   return StringSubstr(json, start, end - start);
}

double ExtractJsonNum(string json, string key, double defVal = 0.0)
{
   string needle = "\"" + key + "\":";
   int p = StringFind(json, needle);
   if(p < 0) return defVal;
   int start = p + StringLen(needle);
   int end = start, n = StringLen(json);
   while(end < n)
   {
      ushort ch = StringGetCharacter(json, end);
      if((ch >= '0' && ch <= '9') || ch == '-' || ch == '.' || ch == '+') end++;
      else break;
   }
   if(end <= start) return defVal;
   return StringToDouble(StringSubstr(json, start, end - start));
}

void UpsertLabel(string name, int y, string text, color clr, int fontSize = 9)
{
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_XDISTANCE, 12);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
      ObjectSetString(0, name, OBJPROP_FONT, "Consolas");
   }
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, fontSize);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
}

void UpsertHLine(string name, double price, color clr, ENUM_LINE_STYLE style, string label)
{
   if(price <= 0)
   {
      ObjectDelete(0, name);
      return;
   }
   if(ObjectFind(0, name) < 0)
   {
      ObjectCreate(0, name, OBJ_HLINE, 0, 0, price);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_WIDTH, 1);
   }
   ObjectSetDouble(0, name, OBJPROP_PRICE, price);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetInteger(0, name, OBJPROP_STYLE, style);
   ObjectSetString(0, name, OBJPROP_TOOLTIP, label);
}

void ClearHudObjects()
{
   string names[] = {"IM_HUD_1","IM_HUD_2","IM_HUD_3","IM_HUD_4","IM_LVL_ENTRY","IM_LVL_SL","IM_LVL_TP1","IM_LVL_TP2"};
   for(int i = 0; i < ArraySize(names); i++) ObjectDelete(0, names[i]);
}

void RenderHudFromResp(string resp)
{
   if(!InpDrawSignals || StringFind(resp, "\"hud\":{") < 0) return;
   string l1 = ExtractJsonStr(resp, "line1");
   string l2 = ExtractJsonStr(resp, "line2");
   string l3 = ExtractJsonStr(resp, "line3");
   string l4 = ExtractJsonStr(resp, "line4");
   string action = ExtractJsonStr(resp, "action");
   string hudSym = ExtractJsonStr(resp, "symbol");
   color cHead = (action == "BUY") ? clrLime : (action == "SELL") ? clrTomato : clrGold;
   UpsertLabel("IM_HUD_1", 18, l1, cHead, 10);
   UpsertLabel("IM_HUD_2", 36, l2, clrWhiteSmoke, 9);
   UpsertLabel("IM_HUD_3", 52, l3, clrLightSkyBlue, 9);
   UpsertLabel("IM_HUD_4", 68, l4, clrSilver, 9);

   // Only plot horizontal lines if the HUD signal matches the currently attached chart symbol!
   if(CleanBaseSym(_Symbol) == CleanBaseSym(hudSym))
   {
      UpsertHLine("IM_LVL_ENTRY", ExtractJsonNum(resp, "entry", 0), clrDodgerBlue, STYLE_SOLID, "InvestMant Entry");
      UpsertHLine("IM_LVL_SL",    ExtractJsonNum(resp, "sl", 0),    clrTomato,     STYLE_DASH,  "InvestMant SL");
      UpsertHLine("IM_LVL_TP1",   ExtractJsonNum(resp, "tp1", 0),   clrLimeGreen,  STYLE_DASH,  "InvestMant TP1");
      UpsertHLine("IM_LVL_TP2",   ExtractJsonNum(resp, "tp2", 0),   clrAqua,       STYLE_DOT,   "InvestMant TP2");
   }
   ChartRedraw(0);
}

ENUM_ORDER_TYPE_FILLING ResolveFillingMode(string sym)
{
   long fm = SymbolInfoInteger(sym, SYMBOL_FILLING_MODE);
   if((fm & SYMBOL_FILLING_IOC) == SYMBOL_FILLING_IOC) return ORDER_FILLING_IOC;
   if((fm & SYMBOL_FILLING_FOK) == SYMBOL_FILLING_FOK) return ORDER_FILLING_FOK;
   return ORDER_FILLING_RETURN;
}

string ResolveBrokerSym(string sym)
{
   if(SymbolSelect(sym, true))
   {
      MqlTick tk;
      if(SymbolInfoTick(sym, tk) && tk.bid > 0) return sym;
   }
   string base = CleanBaseSym(sym);
   string tries[4];
   tries[0] = sym;
   tries[1] = base;
   tries[2] = base + "m";
   tries[3] = base + "c";
   for(int i = 0; i < 4; i++)
   {
      if(SymbolSelect(tries[i], true))
      {
         MqlTick tk;
         if(SymbolInfoTick(tries[i], tk) && tk.bid > 0) return tries[i];
      }
   }
   return sym;
}

int OnInit()
{
   string tmp = InpSymbolsCsv;
   StringReplace(tmp, " ", "");
   int cnt = StringSplit(tmp, ',', g_symbols);
   for(int i = 0; i < cnt; i++)
      g_symbols[i] = ResolveBrokerSym(g_symbols[i]);
   EventSetMillisecondTimer(MathMax(500, InpPushIntervalMs));
   Print("InvestMant_MT5_Link v2.10 started. AccountId=", InpAccountId, " Bridge=", InpUseFileBridge ? "FILE" : "HTTP", " Mode=", InpAllowLiveOrders ? "LIVE_GUARDED" : "READ_ONLY");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   ClearHudObjects();
}

string BuildSnapshotJson()
{
   long   login     = AccountInfoInteger(ACCOUNT_LOGIN);
   string server    = AccountInfoString(ACCOUNT_SERVER);
   string company   = AccountInfoString(ACCOUNT_COMPANY);
   string currency  = AccountInfoString(ACCOUNT_CURRENCY);
   long   lev       = AccountInfoInteger(ACCOUNT_LEVERAGE);
   double bal       = AccountInfoDouble(ACCOUNT_BALANCE);
   double eq        = AccountInfoDouble(ACCOUNT_EQUITY);
   double margin    = AccountInfoDouble(ACCOUNT_MARGIN);
   double freeMgn   = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   double profit    = AccountInfoDouble(ACCOUNT_PROFIT);
   double mgnLvl    = AccountInfoDouble(ACCOUNT_MARGIN_LEVEL);
   bool   trAllowed = (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0) && (AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) != 0);

   string j = "{";
   j += "\"accountId\":\"" + JsonEsc(InpAccountId) + "\",";
   j += "\"label\":\"" + JsonEsc(InpAccountLabel) + "\",";
   j += "\"chartSymbol\":\"" + JsonEsc(_Symbol) + "\",";
   j += "\"loginMasked\":\"" + JsonEsc(MaskLogin(login)) + "\",";
   j += "\"server\":\"" + JsonEsc(server) + "\",";
   j += "\"broker\":\"" + JsonEsc(company) + "\",";
   j += "\"currency\":\"" + JsonEsc(currency) + "\",";
   j += "\"leverage\":" + IntegerToString(lev) + ",";
   j += "\"balance\":" + DoubleToString(bal, 2) + ",";
   j += "\"equity\":" + DoubleToString(eq, 2) + ",";
   j += "\"margin\":" + DoubleToString(margin, 2) + ",";
   j += "\"freeMargin\":" + DoubleToString(freeMgn, 2) + ",";
   j += "\"profit\":" + DoubleToString(profit, 2) + ",";
   j += "\"marginLevel\":" + DoubleToString(mgnLvl, 2) + ",";
   j += "\"tradeAllowed\":" + (trAllowed ? "true" : "false") + ",";
   j += "\"allowLiveOrders\":" + (InpAllowLiveOrders ? "true" : "false") + ",";
   j += "\"maxOrderLots\":" + DoubleToString(InpMaxOrderLots, 2) + ",";
   j += "\"serverTimeMs\":" + IntegerToString((long)TimeCurrent() * 1000) + ",";

   j += "\"positions\":[";
   bool first = true;
   for(int i = 0; i < PositionsTotal(); i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      if(!first) j += ",";
      first = false;
      string sym = PositionGetString(POSITION_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      j += "{\"ticket\":\"" + IntegerToString((long)ticket) + "\",\"symbol\":\"" + JsonEsc(sym) + "\",\"baseSymbol\":\"" + JsonEsc(CleanBaseSym(sym))
         + "\",\"side\":\"" + (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "LONG" : "SHORT")
         + "\",\"volume\":" + DoubleToString(PositionGetDouble(POSITION_VOLUME), 2)
         + ",\"openPrice\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), dg)
         + ",\"currentPrice\":" + DoubleToString(PositionGetDouble(POSITION_PRICE_CURRENT), dg)
         + ",\"sl\":" + DoubleToString(PositionGetDouble(POSITION_SL), dg)
         + ",\"tp\":" + DoubleToString(PositionGetDouble(POSITION_TP), dg)
         + ",\"profit\":" + DoubleToString(PositionGetDouble(POSITION_PROFIT), 2)
         + ",\"swap\":" + DoubleToString(PositionGetDouble(POSITION_SWAP), 2) + "}";
   }
   j += "],\"orders\":[";
   first = true;
   for(int i = 0; i < OrdersTotal(); i++)
   {
      ulong ot = OrderGetTicket(i);
      if(ot == 0) continue;
      if(!first) j += ",";
      first = false;
      string sym = OrderGetString(ORDER_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      j += "{\"ticket\":\"" + IntegerToString((long)ot) + "\",\"symbol\":\"" + JsonEsc(sym)
         + "\",\"type\":" + IntegerToString(OrderGetInteger(ORDER_TYPE))
         + ",\"volume\":" + DoubleToString(OrderGetDouble(ORDER_VOLUME_CURRENT), 2)
         + ",\"price\":" + DoubleToString(OrderGetDouble(ORDER_PRICE_OPEN), dg)
         + ",\"sl\":" + DoubleToString(OrderGetDouble(ORDER_SL), dg)
         + ",\"tp\":" + DoubleToString(OrderGetDouble(ORDER_TP), dg) + "}";
   }
   j += "],\"ticks\":[";
   first = true;
   for(int i = 0; i < ArraySize(g_symbols); i++)
   {
      string sym = g_symbols[i];
      MqlTick tk;
      if(!SymbolInfoTick(sym, tk)) continue;
      if(!first) j += ",";
      first = false;
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      j += "{\"s\":\"" + JsonEsc(CleanBaseSym(sym)) + "\",\"raw\":\"" + JsonEsc(sym)
         + "\",\"b\":" + DoubleToString(tk.bid, dg) + ",\"a\":" + DoubleToString(tk.ask, dg)
         + ",\"v\":" + IntegerToString((long)tk.volume) + ",\"ms\":" + IntegerToString((long)tk.time_msc) + "}";
   }
   j += "],\"deals\":[";
   datetime now = TimeCurrent();
   if(HistorySelect(now - 30 * 86400, now))
   {
      int shown = 0; first = true;
      for(int i = HistoryDealsTotal() - 1; i >= 0 && shown < 40; i--)
      {
         ulong dt = HistoryDealGetTicket(i);
         if(dt == 0) continue;
         long entry = HistoryDealGetInteger(dt, DEAL_ENTRY);
         if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_INOUT) continue;
         if(!first) j += ",";
         first = false; shown++;
         string sym = HistoryDealGetString(dt, DEAL_SYMBOL);
         int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
         j += "{\"ticket\":\"" + IntegerToString((long)dt) + "\",\"symbol\":\"" + JsonEsc(sym)
            + "\",\"side\":\"" + (HistoryDealGetInteger(dt, DEAL_TYPE) == DEAL_TYPE_BUY ? "BUY" : "SELL")
            + "\",\"volume\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_VOLUME), 2)
            + ",\"price\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_PRICE), dg)
            + ",\"profit\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_PROFIT), 2)
            + ",\"commission\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_COMMISSION), 2)
            + ",\"swap\":" + DoubleToString(HistoryDealGetDouble(dt, DEAL_SWAP), 2) + "}";
      }
   }
   j += "]}";
   return j;
}

void WriteTextFile(string fname, string content)
{
   int fh = FileOpen(fname, FILE_WRITE|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(fh != INVALID_HANDLE)
   {
      FileWriteString(fh, content);
      FileClose(fh);
   }
}

string ReadAndDeleteFile(string fname)
{
   if(!FileIsExist(fname)) return "";
   int fh = FileOpen(fname, FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(fh == INVALID_HANDLE) return "";
   string out = "";
   while(!FileIsEnding(fh)) out += FileReadString(fh) + "\n";
   FileClose(fh);
   FileDelete(fname);
   return out;
}

string ReadTextFile(string fname)
{
   if(!FileIsExist(fname)) return "";
   int fh = FileOpen(fname, FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE);
   if(fh == INVALID_HANDLE) return "";
   string out = "";
   while(!FileIsEnding(fh)) out += FileReadString(fh) + "\n";
   FileClose(fh);
   return out;
}

void PushBarsFor(string rawSym, string tfStr)
{
   string rSym = ResolveBrokerSym(rawSym);
   MqlRates rates[];
   int got = CopyRates(rSym, TfFromStr(tfStr), 0, MathMin(500, InpHistoryBars), rates);
   if(got <= 0) return;
   int dg = (int)SymbolInfoInteger(rSym, SYMBOL_DIGITS);
   string body = "{\"accountId\":\"" + JsonEsc(InpAccountId) + "\",\"symbol\":\"" + JsonEsc(CleanBaseSym(rSym)) + "\",\"raw\":\"" + JsonEsc(rSym) + "\",\"tf\":\"" + JsonEsc(tfStr) + "\",\"bars\":[";
   for(int i = 0; i < got; i++)
   {
      if(i > 0) body += ",";
      body += "[" + IntegerToString((long)rates[i].time * 1000) + ","
            + DoubleToString(rates[i].open, dg) + "," + DoubleToString(rates[i].high, dg) + ","
            + DoubleToString(rates[i].low, dg) + "," + DoubleToString(rates[i].close, dg) + ","
            + IntegerToString((long)rates[i].tick_volume) + "]";
   }
   body += "]}";
   if(InpUseFileBridge)
   {
      WriteTextFile("im_bars_" + InpAccountId + "_" + CleanBaseSym(rSym) + "_" + tfStr + ".json", body);
      return;
   }
   char data[], res[]; string resHdrs;
   StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, ArraySize(data) - 1);
   WebRequest("POST", InpHubUrl + "/api/mt5-hub/bars", "Content-Type: application/json\r\nX-MT5-Token: " + InpPairToken + "\r\n", 5000, data, res, resHdrs);
}

void SendAck(string cmdId, bool ok, string message, ulong orderTicket = 0, uint retcode = 0)
{
   string body = "{\"accountId\":\"" + JsonEsc(InpAccountId) + "\",\"cmdId\":\"" + JsonEsc(cmdId) + "\",\"ok\":" + (ok ? "true" : "false")
               + ",\"retcode\":" + IntegerToString((long)retcode) + ",\"ticket\":\"" + IntegerToString((long)orderTicket)
               + "\",\"message\":\"" + JsonEsc(message) + "\"}";
   if(InpUseFileBridge)
   {
      WriteTextFile("im_ack_" + InpAccountId + "_" + cmdId + ".json", body);
      return;
   }
   char data[], res[]; string resHdrs;
   StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, ArraySize(data) - 1);
   WebRequest("POST", InpHubUrl + "/api/mt5-hub/ack", "Content-Type: application/json\r\nX-MT5-Token: " + InpPairToken + "\r\n", 5000, data, res, resHdrs);
}

string g_seenCmdIds[64];
int    g_seenCmdIdx = 0;

bool IsDuplicateCmd(string cmdId)
{
   for(int i = 0; i < ArraySize(g_seenCmdIds); i++)
      if(g_seenCmdIds[i] == cmdId) return true;
   return false;
}

void RecordCmdId(string cmdId)
{
   g_seenCmdIds[g_seenCmdIdx % 64] = cmdId;
   g_seenCmdIdx++;
}

double NormalizeVolumeForSymbol(string sym, double lots)
{
   double vmin  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double vmax  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   double vstep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(vstep <= 0) vstep = 0.01;
   double floored = MathFloor((lots + 1e-12) / vstep) * vstep;
   if(floored < vmin || floored > vmax) return 0.0;
   int digits = 0;
   double s = vstep;
   while(digits < 8 && MathAbs(s - MathRound(s)) > 1e-9) { s *= 10.0; digits++; }
   return NormalizeDouble(floored, digits);
}

void HandleCommandJson(string cmdJson)
{
   string cmdId = ExtractJsonStr(cmdJson, "cmdId");
   string kind  = ExtractJsonStr(cmdJson, "kind");
   if(cmdId == "" || kind == "") return;
   if(IsDuplicateCmd(cmdId)) { SendAck(cmdId, false, "Duplicate cmdId ignored"); return; }
   RecordCmdId(cmdId);

   if(kind == "BARS")
   {
      string btf = ExtractJsonStr(cmdJson, "tf");
      if(TfFromStr(btf) == PERIOD_CURRENT) { SendAck(cmdId, false, "Unsupported timeframe: " + btf); return; }
      PushBarsFor(ExtractJsonStr(cmdJson, "symbol"), btf);
      SendAck(cmdId, true, "Bars pushed for " + btf);
      return;
   }
   if(!InpAllowLiveOrders) { SendAck(cmdId, false, "EA READ_ONLY (InpAllowLiveOrders=false)"); return; }

   MqlTradeRequest req; MqlTradeResult res; MqlTradeCheckResult chk;
   ZeroMemory(req); ZeroMemory(res); ZeroMemory(chk);
   const ulong IM_MAGIC = 20261223;

   if(kind == "OPEN_MARKET")
   {
      string sym = ResolveBrokerSym(ExtractJsonStr(cmdJson, "symbol"));
      string side = ExtractJsonStr(cmdJson, "side");
      double lots = ExtractJsonNum(cmdJson, "lots", 0.0);
      double sl   = ExtractJsonNum(cmdJson, "sl", 0.0);
      double tp   = ExtractJsonNum(cmdJson, "tp", 0.0);
      if(side != "LONG" && side != "BUY" && side != "SHORT" && side != "SELL")
      { SendAck(cmdId, false, "Blocked: invalid side '" + side + "'"); return; }
      if(lots <= 0 || lots > InpMaxOrderLots) { SendAck(cmdId, false, "Blocked: lots exceed InpMaxOrderLots"); return; }
      if(sl <= 0) { SendAck(cmdId, false, "Blocked: valid Stop Loss (SL > 0) required"); return; }
      SymbolSelect(sym, true);
      double normLots = NormalizeVolumeForSymbol(sym, lots);
      if(normLots <= 0 || normLots > InpMaxOrderLots)
      { SendAck(cmdId, false, "Blocked: volume outside broker min/max/step"); return; }
      MqlTick tk;
      if(!SymbolInfoTick(sym, tk) || tk.bid <= 0 || tk.ask <= 0)
      { SendAck(cmdId, false, "Tick unavailable/invalid for " + sym); return; }
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double pt = SymbolInfoDouble(sym, SYMBOL_POINT);
      double minStopDist = (double)SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * pt;
      bool isBuy = (side == "LONG" || side == "BUY");
      double px = isBuy ? tk.ask : tk.bid;
      double normSl = NormalizeDouble(sl, dg);
      double normTp = tp > 0 ? NormalizeDouble(tp, dg) : 0;
      if(isBuy && (normSl >= tk.bid - minStopDist || (normTp > 0 && normTp <= tk.ask + minStopDist)))
      { SendAck(cmdId, false, "Blocked: BUY SL/TP violates side or STOPS_LEVEL"); return; }
      if(!isBuy && (normSl <= tk.ask + minStopDist || (normTp > 0 && normTp >= tk.bid - minStopDist)))
      { SendAck(cmdId, false, "Blocked: SELL SL/TP violates side or STOPS_LEVEL"); return; }

      req.action       = TRADE_ACTION_DEAL;
      req.symbol       = sym;
      req.volume       = normLots;
      req.type         = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
      req.price        = px;
      req.sl           = normSl;
      req.tp           = normTp;
      req.deviation    = InpSlippagePoints;
      req.magic        = IM_MAGIC;
      req.comment      = "InvestMant_v32";
      req.type_filling = ResolveFillingMode(sym);
      if(!OrderCheck(req, chk))
      { SendAck(cmdId, false, "OrderCheck failed: " + chk.comment, 0, chk.retcode); return; }
      bool ok = OrderSend(req, res);
      bool accepted = ok && (res.retcode == TRADE_RETCODE_DONE || res.retcode == TRADE_RETCODE_DONE_PARTIAL || res.retcode == TRADE_RETCODE_PLACED);
      SendAck(cmdId, accepted, res.comment + " vol=" + DoubleToString(res.volume, 2), res.order, res.retcode);
      return;
   }
   if(kind == "CLOSE_POS")
   {
      ulong ticket = (ulong)StringToInteger(ExtractJsonStr(cmdJson, "ticket"));
      if(!PositionSelectByTicket(ticket)) { SendAck(cmdId, false, "Position not found"); return; }
      if((ulong)PositionGetInteger(POSITION_MAGIC) != IM_MAGIC)
      { SendAck(cmdId, false, "Blocked: refusing to close non-InvestMant position"); return; }
      string sym = PositionGetString(POSITION_SYMBOL);
      MqlTick tk;
      if(!SymbolInfoTick(sym, tk) || tk.bid <= 0 || tk.ask <= 0) { SendAck(cmdId, false, "Tick unavailable/invalid"); return; }
      req.action       = TRADE_ACTION_DEAL;
      req.position     = ticket;
      req.symbol       = sym;
      req.volume       = PositionGetDouble(POSITION_VOLUME);
      req.type         = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
      req.price        = (req.type == ORDER_TYPE_BUY) ? tk.ask : tk.bid;
      req.deviation    = InpSlippagePoints;
      req.type_filling = ResolveFillingMode(sym);
      bool ok = OrderSend(req, res);
      bool accepted = ok && (res.retcode == TRADE_RETCODE_DONE || res.retcode == TRADE_RETCODE_DONE_PARTIAL);
      SendAck(cmdId, accepted, res.comment, res.order, res.retcode);
      return;
   }
   if(kind == "MODIFY_SLTP")
   {
      ulong ticket = (ulong)StringToInteger(ExtractJsonStr(cmdJson, "ticket"));
      if(!PositionSelectByTicket(ticket)) { SendAck(cmdId, false, "Position not found"); return; }
      if((ulong)PositionGetInteger(POSITION_MAGIC) != IM_MAGIC)
      { SendAck(cmdId, false, "Blocked: refusing to modify non-InvestMant position"); return; }
      string sym = PositionGetString(POSITION_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double pt = SymbolInfoDouble(sym, SYMBOL_POINT);
      double minStopDist = (double)SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * pt;
      double curSl = PositionGetDouble(POSITION_SL);
      double curTp = PositionGetDouble(POSITION_TP);
      double newSl = ExtractJsonNum(cmdJson, "sl", curSl);
      double newTp = ExtractJsonNum(cmdJson, "tp", curTp);
      // NEVER wipe an existing Stop Loss or Take Profit to 0!
      if(newSl <= 0) newSl = curSl;
      if(newTp <= 0) newTp = curTp;
      if(newSl <= 0) { SendAck(cmdId, false, "Blocked: SL must be > 0"); return; }
      MqlTick tk;
      if(!SymbolInfoTick(sym, tk) || tk.bid <= 0 || tk.ask <= 0) { SendAck(cmdId, false, "Tick unavailable/invalid"); return; }
      bool isBuy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
      double normSl = NormalizeDouble(newSl, dg);
      double normTp = newTp > 0 ? NormalizeDouble(newTp, dg) : 0;
      if(isBuy && (normSl >= tk.bid - minStopDist || (normTp > 0 && normTp <= tk.ask + minStopDist)))
      { SendAck(cmdId, false, "Blocked: BUY SL/TP violates STOPS_LEVEL"); return; }
      if(!isBuy && (normSl <= tk.ask + minStopDist || (normTp > 0 && normTp >= tk.bid - minStopDist)))
      { SendAck(cmdId, false, "Blocked: SELL SL/TP violates STOPS_LEVEL"); return; }
      req.action   = TRADE_ACTION_SLTP;
      req.position = ticket;
      req.symbol   = sym;
      req.sl       = normSl;
      req.tp       = normTp;
      bool ok = OrderSend(req, res);
      SendAck(cmdId, ok && res.retcode == TRADE_RETCODE_DONE, res.comment, ticket, res.retcode);
      return;
   }
   SendAck(cmdId, false, "Unknown cmd: " + kind);
}

void OnTimer()
{
   string payload = BuildSnapshotJson();
   if(InpUseFileBridge)
   {
      WriteTextFile("im_snap_" + InpAccountId + ".json", payload);
      string cmd = ReadAndDeleteFile("im_cmd_" + InpAccountId + ".json");
      if(StringFind(cmd, "\"cmdId\":\"") >= 0) HandleCommandJson(cmd);
      string hud = ReadTextFile("im_hud_" + InpAccountId + ".json");
      if(StringFind(hud, "\"hud\":{") >= 0) RenderHudFromResp(hud);
   }
   else
   {
      char data[], res[]; string resHdrs;
      StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
      ArrayResize(data, ArraySize(data) - 1);
      int code = WebRequest("POST", InpHubUrl + "/api/mt5-hub/push", "Content-Type: application/json\r\nX-MT5-Token: " + InpPairToken + "\r\n", 4000, data, res, resHdrs);
      if(code == 200)
      {
         string resp = CharArrayToString(res, 0, WHOLE_ARRAY, CP_UTF8);
         if(StringFind(resp, "\"cmdId\":\"") >= 0) HandleCommandJson(resp);
         else RenderHudFromResp(resp);
      }
   }
   // Push 1H & 1D bars for the first 3 symbols every 60s so Hub v32 uses exact broker candles
   if(TimeCurrent() - g_lastBarPush >= 60 && ArraySize(g_symbols) > 0)
   {
      g_lastBarPush = TimeCurrent();
      int lim = MathMin(3, ArraySize(g_symbols));
      for(int i = 0; i < lim; i++)
      {
         PushBarsFor(g_symbols[i], "1H");
         PushBarsFor(g_symbols[i], "1D");
      }
   }
}
//+------------------------------------------------------------------+
