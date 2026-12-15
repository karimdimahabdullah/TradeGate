# Builds the Excel backtest log (Trades + Guide) that matches the Trades page CSV import.
# Usage (from web/): python tools/backtest-log.py src/shared/rules.json TradeGate-backtest-log.xlsx   (needs openpyxl)
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment

rules = json.load(open(sys.argv[1], encoding='utf-8'))['rules']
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

reasons = ['SL hit', 'TP hit', 'trailed stop', 'manual structure break', 'Friday close']
pairs = ['XAUUSD', 'BTCUSD', 'EURUSD', 'USDJPY']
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
  '5. To import: keep the Trades sheet open, File > Save As > "CSV UTF-8 (Comma delimited) (*.csv)". Excel saves only that sheet, which is what you want. Keep this .xlsx as your master copy.',
  '6. In TradeGate: Trades page > Import CSV > choose the .csv. The preview shows each row as valid or lists what to fix; Import adds the valid ones as BACKTEST trades.',
  '7. Do not change the heading names in row 1, and do not add rows above them.',
  '8. Importing the same rows twice adds them twice. After an import, start a new copy of this file or clear the rows you imported.',
]:
    put(r, step); g.merge_cells(start_row=r, start_column=1, end_row=r, end_column=3); g.row_dimensions[r].height = 28; r += 1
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
put(r, 'Rule IDs for broken_rules (TradeGate rule set v2)', bold=True, size=12); r += 1
put(r, 'ID', 'Rule', 'Full wording', bold=True); r += 1
for rule in sorted(rules, key=lambda x: (x['category'] != 'entry', x['order'])):
    put(r, rule['id'] + (' (required)' if rule['required'] else ''), rule['label'], rule['text']); r += 1
wb.active = 0
wb.save(out)
print('saved', out)
