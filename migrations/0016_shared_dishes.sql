-- Family-style meals: the photo shows the whole dish; the person ate a share.
ALTER TABLE meal_entries ADD COLUMN share_pct REAL;        -- % of the photographed dish eaten (1-100)
ALTER TABLE meal_entries ADD COLUMN servings_total INTEGER; -- people the dish served (share = 1/servings when share_pct is empty)
