# Builds the Excel backtest log (Trades + Guide) that matches the Trades page CSV import.
# Usage (from web/): python tools/backtest-log.py src/shared/rules.json TradeGate-backtest-log.xlsx   (needs openpyxl)
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment

rule_set = json.load(open(sys.argv[1], encoding='utf-8'))
rules = [r for r in rule_set['rules'] if r['enabled']]
# The number shown is the rule's place on the checklist, not its stored id (ruleNo in src/shared/ruleset.ts).
entry_ids = [r['id'] for r in sorted(rules, key=lambda r: r['order']) if r['category'] == 'entry']
rule_no = lambda id: f'E{entry_ids.index(id) + 1}' if id in entry_ids else id
out = sys.argv[2]
F = 'Arial'
head_fill = PatternFill('solid', fgColor='1F3A5F'); in_fill = PatternFill('solid', fgColor='FFF9DB'); auto_fill = PatternFill('solid', fgColor='EEF2F7')
thin = Side(style='thin', color='D0D7E2'); box = Border(left=thin, right=thin, top=thin, bottom=thin)
N = 501  # rows 2..501 ready for 500 trades

wb = Workbook()
ws = wb.active; ws.title = 'Trades'
# Exact column names the TradeGate importer reads (lib/backtest.ts CSV_COLUMNS); result_r is ignored on import.
cols = [
 ('pair', 11, 'Symbol, e.g. XAUUSD (pick from the list or type another).'),
 ('direction', 11, 'long or short (buy / sell also accepted).'),
 ('opened_at', 18, 'Entry date and time, Accra time (UTC): YYYY-MM-DD HH:MM.'),
 ('entry', 12, 'Entry price. Plain numbers; Excel thousands commas are fine.'),
 ('sl', 12, 'Initial stop loss (R is measured from this).'),
 ('tp', 12, 'Take profit. OPTIONAL: leave empty for trailed trades.'),
 ('risk_pct', 10, 'Risk % of the account, e.g. 1. Optional.'),
 ('closed_at', 18, 'Exit date and time, Accra time (UTC): YYYY-MM-DD HH:MM.'),
 ('exit_price', 12, 'Price where you were stopped out / closed.'),
 ('exit_reason', 22, 'Pick from the list.'),
 ('broken_rules', 16, 'Rule IDs you broke, separated by ; e.g. E7;X1. Empty = all rules followed. IDs on the Guide sheet.'),
 ('notes', 40, 'Anything you want to remember about the trade. Optional.'),
 ('result_r', 11, 'AUTO, do not type here. (exit − entry) ÷ (entry − SL). Not imported: TradeGate computes R itself.'),
]
for i, (name, w, tip) in enumerate(cols, 1):
    c = ws.cell(row=1, column=i, value=name)
    c.font = Font(name=F, bold=True, color='FFFFFF'); c.fill = head_fill; c.alignment = Alignment(horizontal='center', vertical='center'); c.border = box
    c.comment = Comment(tip, 'TradeGate'); c.comment.width = 260; c.comment.height = 90
    ws.column_dimensions[c.column_letter].width = w
ws.row_dimensions[1].height = 22
ws.freeze_panes = 'A2'
for r in range(2, N + 1):
    for i in range(1, 14):
        c = ws.cell(row=r, column=i); c.font = Font(name=F, size=10); c.border = box
        c.fill = auto_fill if i == 13 else in_fill
    ws.cell(row=r, column=3).number_format = 'yyyy-mm-dd hh:mm'
    ws.cell(row=r, column=8).number_format = 'yyyy-mm-dd hh:mm'
    for col in (4, 5, 6, 9): ws.cell(row=r, column=col).number_format = '0.00###'
    ws.cell(row=r, column=7).number_format = '0.0#'
    ws.cell(row=r, column=13).value = f'=IF(OR(D{r}="",E{r}="",I{r}="",D{r}=E{r}),"",(I{r}-D{r})/(D{r}-E{r}))'
    ws.cell(row=r, column=13).number_format = '+0.00"R";-0.00"R";0.00"R"'
    ws.cell(row=r, column=12).alignment = Alignment(wrap_text=False)

reasons = ['SL hit', 'TP hit', 'trailed stop', 'manual structure break', 'economic event', 'Friday close']
pairs = ['XAUUSD']
def dv(formula, rng, title, msg, strict=True):
    d = DataValidation(type='list', formula1=formula, allow_blank=True, showErrorMessage=strict,
                       errorTitle=title, error=msg, errorStyle='stop' if strict else 'warning')
    d.add(rng); ws.add_data_validation(d)
dv('"' + ','.join(pairs) + '"', f'A2:A{N}', 'Pair', 'Not in the list. You can still keep it if it is a valid symbol.', strict=False)
dv('"long,short"', f'B2:B{N}', 'Direction', 'Use long or short.')
dv('"' + ','.join(reasons) + '"', f'J2:J{N}', 'Exit reason', 'Pick one of the exit reasons in the list.')
for col in ('C', 'H'):
    d = DataValidation(type='date', operator='greaterThan', formula1='36526', allow_blank=True, showErrorMessage=True,
                       errorTitle='Date and time', error='Type a date and time, e.g. 2026-12-14 23:30')
    d.add(f'{col}2:{col}{N}'); ws.add_data_validation(d)
for col in ('D', 'E', 'F', 'I', 'G'):
    d = DataValidation(type='decimal', operator='greaterThan', formula1='0', allow_blank=True, showErrorMessage=True,
                       errorTitle='Number', error='Type a number above 0.')
    d.add(f'{col}2:{col}{N}'); ws.add_data_validation(d)

g = wb.create_sheet('Guide')
g.column_dimensions['A'].width = 16; g.column_dimensions['B'].width = 62; g.column_dimensions['C'].width = 90
def put(r, a, b='', c='', bold=False, size=10, color='000000'):
    for col, v in ((1, a), (2, b), (3, c)):
        cell = g.cell(row=r, column=col, value=v); cell.font = Font(name=F, bold=bold, size=size, color=color)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
r = 1
put(r, 'TradeGate backtest log', bold=True, size=14); r += 2
put(r, 'How to use', bold=True, size=12); r += 1
for step in [
  '1. Log each backtested trade as one row on the Trades sheet (yellow cells). Hover a column heading for what goes in it.',
  '2. Times are Accra time (UTC). Type them as 2026-12-14 23:30; Excel keeps that format.',
  '3. Leave tp empty for trailed trades. Leave broken_rules empty when you followed every rule.',
  '4. The grey result_r column fills itself so you can check each row. TradeGate works R out again on import.',
  '5. To import: in TradeGate, Trades page > Import CSV / Excel > choose this .xlsx file (it reads the Trades sheet). A CSV saved from the Trades sheet works too.',
  '6. The preview shows each row as valid or lists what to fix (by its row number here); Import adds the valid ones as BACKTEST trades.',
  '   Having an AI fill the log? Give it this file and point it to the "AI instructions" sheet.',
  '7. Do not change the heading names in row 1, and do not add rows above them.',
  '8. You can import the same file again: a trade already in TradeGate (same pair, direction, times and prices) is skipped, so a later change to its sl, tp, risk_pct, exit_reason, broken_rules or notes is NOT imported. To correct a trade you already imported, delete it in TradeGate first, then import again; otherwise the old trade stays, and a row with a changed price or time is added as a second trade.',
]:
    put(r, step); g.merge_cells(start_row=r, start_column=1, end_row=r, end_column=3); g.row_dimensions[r].height = 14 * max(2, -(-len(step) // 140)); r += 1
r += 1
put(r, 'Example row (format only, not on the Trades sheet so it is never imported)', bold=True, size=12); r += 1
ex = ['XAUUSD', 'short', '2026-12-14 23:31', '3656.51', '3667.84', '', '1', '2026-12-15 00:13', '3667.84', 'SL hit', 'X6 followed: leave empty', 'Stopped at the initial stop before trailing', '-1.00R']
put(r, 'Column', 'Example', 'Note', bold=True); r += 1
for (name, _, tip), v in zip(cols, ex):
    put(r, name, v, tip); r += 1
r += 1
put(r, 'Exit reasons', bold=True, size=12); r += 1
for x in reasons: put(r, x); r += 1
r += 1
put(r, f'Rule IDs for broken_rules (TradeGate rule set v{rule_set["version"]})', bold=True, size=12); r += 1
put(r, 'ID', 'Rule', 'Full wording', bold=True); r += 1
for rule in sorted(rules, key=lambda x: (x['category'] != 'entry', x['order'])):
    put(r, rule_no(rule['id']) + (' (required)' if rule['required'] else ''), rule['label'], rule['text']); r += 1

# ---------- AI instructions: a spec an AI assistant follows when it logs trades into this file ----------
ai = wb.create_sheet('AI instructions', 1)
ai.column_dimensions['A'].width = 6; ai.column_dimensions['B'].width = 26; ai.column_dimensions['C'].width = 110
def line(r, a='', b='', c='', bold=False, size=10, fill=None):
    for col, v in ((1, a), (2, b), (3, c)):
        cell = ai.cell(row=r, column=col, value=v); cell.font = Font(name=F, bold=bold, size=size)
        cell.alignment = Alignment(wrap_text=True, vertical='top')
        if fill: cell.fill = fill
    return r + 1
sec = PatternFill('solid', fgColor='DCE6F2')
r = 1
r = line(r, 'INSTRUCTIONS FOR AN AI ASSISTANT LOGGING TRADES INTO THIS WORKBOOK', bold=True, size=13); ai.merge_cells('A1:C1')
r = line(r, '', '', 'Follow every rule below exactly. The file is imported by software (TradeGate); a row that breaks a rule is rejected.')
r += 1
r = line(r, 'A', 'TASK', bold=True, fill=sec)
for i, t in enumerate([
  'Read the trades the user gives you (text, screenshots, a table or a trading-platform history) and add ONE ROW PER TRADE to the sheet named "Trades".',
  'Write only in the "Trades" sheet. Do not edit, rename, reorder, delete or add sheets, columns or the heading row (row 1).',
  'Start at the first empty row (row 2 if the sheet is empty). Fill rows one after another with no blank rows in between. Never write above row 2.',
  'Never type in column M (result_r). It is a formula that fills itself. Do not add formulas anywhere else.',
  'Keep the trades in the order they were opened (earliest first).',
  'Do not invent, estimate or round values. Copy numbers exactly as the user gives them (all decimals).',
  'Save the result as an .xlsx file (Excel workbook). Keep the file name the user gives you.',
], 1): r = line(r, f'A{i}', '', t)
r += 1
r = line(r, 'B', 'COLUMNS (exact format per column)', bold=True, fill=sec)
r = line(r, '', 'Column', 'Rule', bold=True)
spec = [
  ('A  pair', 'REQUIRED. Instrument symbol in CAPITALS with no spaces or slashes. Use the symbol shown in the source or given by the user, even when it is not gold. Write XAUUSD (gold) only when neither names a symbol. 3 to 12 letters/digits.'),
  ('B  direction', 'REQUIRED. Exactly "long" (buy) or "short" (sell), lower case.'),
  ('C  opened_at', 'REQUIRED. Entry date and time as a real Excel date-time, or text in the exact form YYYY-MM-DD HH:MM (24-hour), e.g. 2026-12-14 23:31. Time zone: Accra time = UTC (GMT+0). If the source shows another time zone (e.g. broker server time GMT+2), convert it to UTC first. No seconds needed.'),
  ('D  entry', 'REQUIRED. Entry price as a plain number, dot as the decimal point, no thousands separators, no currency sign: 3656.51'),
  ('E  sl', 'REQUIRED. The INITIAL stop loss price when the trade was opened (not a later trailed stop). Long: below entry. Short: above entry.'),
  ('F  tp', 'OPTIONAL. Take profit price. Leave EMPTY when there was none (trailed trades usually have none). Never write 0.'),
  ('G  risk_pct', 'OPTIONAL. Percent of the account risked, as a number: 1 means 1 %. Leave empty if unknown.'),
  ('H  closed_at', 'REQUIRED. Exit date and time, same format and time zone as opened_at. Must be the same as or later than opened_at.'),
  ('I  exit_price', 'REQUIRED. The price the trade actually closed at (where the stop or target was hit, or the manual close price).'),
  ('J  exit_reason', 'REQUIRED. Exactly one of these six values, written as shown: SL hit | TP hit | trailed stop | manual structure break | economic event | Friday close. See section C.'),
  ('K  broken_rules', 'OPTIONAL. IDs of the trading rules the user BROKE on this trade, separated by semicolons with no spaces: E7;X1. Leave EMPTY when every rule was followed or nothing is known. Use only IDs listed on the Guide sheet. See section D.'),
  ('L  notes', 'OPTIONAL. Short plain-text note in the user\'s words (setup, lesson). No line breaks.'),
  ('M  result_r', 'DO NOT WRITE. Calculated automatically.'),
]
for col, rule in spec: r = line(r, '', col, rule)
r += 1
r = line(r, 'C', 'CHOOSING exit_reason', bold=True, fill=sec)
for reason, when in [
  ('SL hit', 'Closed by the ORIGINAL stop loss (the stop was never moved). Usually a loss of about -1R.'),
  ('trailed stop', 'Closed by a stop loss that had been moved (trailed) after entry, at breakeven, in profit or a smaller loss.'),
  ('TP hit', 'Closed by the take profit order.'),
  ('manual structure break', 'Closed by hand because the market structure / trend broke.'),
  ('economic event', 'Closed by hand because an economic data release or event was close.'),
  ('Friday close', 'Closed by hand before the market closed on Friday (no weekend holds).'),
]: r = line(r, '', reason, when)
r = line(r, '', 'Not sure?', 'Pick the closest one and write "exit reason uncertain" in notes.')
r += 1
r = line(r, 'D', 'CHOOSING broken_rules', bold=True, fill=sec)
for t in [
  'Only list a rule when the user says (or the trade clearly shows) that the rule was NOT followed. Do not guess.',
  'Example: user says "took it without a 2:1 reward" → E7. "Held over the weekend" → X5 (TradeGate also adds X5 by itself when the dates cross Friday 22:00 UTC).',
  'A trade stopped out at the initial stop before trailing is NOT a broken rule: leave broken_rules empty (rule X6 covers it).',
  'Full list of rule IDs with their meaning: Guide sheet, section "Rule IDs".',
]: r = line(r, '', '', t)
r += 1
r = line(r, 'E', 'MISSING OR UNCLEAR INFORMATION', bold=True, fill=sec)
for t in [
  'If a REQUIRED value (pair, direction, opened_at, entry, sl, closed_at, exit_price, exit_reason) is missing for a trade, do NOT add that trade. List it in your reply to the user with what is missing.',
  'If an OPTIONAL value is missing, leave its cell empty.',
  'If the user gives only a result (e.g. "+2R") but not the prices, do not calculate prices: ask the user, or skip the trade and say so.',
  'If two trades look like duplicates (same pair, direction, open time and entry), add it once and mention it.',
]: r = line(r, '', '', t)
r += 1
r = line(r, 'F', 'CHECK BEFORE YOU FINISH', bold=True, fill=sec)
for t in [
  'Every new row has all REQUIRED cells filled and in the formats above.',
  'Long: sl < entry. Short: sl > entry. closed_at is not before opened_at.',
  'exit_reason is spelled exactly as one of the six values; broken_rules only uses IDs from the Guide sheet.',
  'No numbers stored as text with commas or currency signs; no extra sheets, columns, colours or formulas added; row 1 unchanged.',
  'Tell the user how many trades you added and list any you skipped, with the reason.',
]: r = line(r, '', '', '[ ] ' + t)
r += 1
r = line(r, 'G', 'EXAMPLE', bold=True, fill=sec)
r = line(r, '', 'User says', '"Sold gold at 3656.51 on 14 Dec 2026 23:31 GMT, stop 3667.84, no TP, risked 1%. Stopped out at 3667.84 at 00:13 on the 15th. Followed all rules."')
r = line(r, '', 'Row to add', 'pair XAUUSD | direction short | opened_at 2026-12-14 23:31 | entry 3656.51 | sl 3667.84 | tp (empty) | risk_pct 1 | closed_at 2026-12-15 00:13 | exit_price 3667.84 | exit_reason SL hit | broken_rules (empty) | notes (empty)')
ai.sheet_properties.tabColor = '2563EB'

wb.active = 0
wb.save(out)
print('saved', out)
