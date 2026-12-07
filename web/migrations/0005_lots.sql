-- Position size in lots: gives challenge trades an exact $ result (price move × lots × contract size).
ALTER TABLE trades ADD COLUMN lots REAL;
