-- Set general minimum deposit to GHS 255.00 for all deposits.
WITH previous AS (
  SELECT * FROM money_rules WHERE id = 1 AND min_deposit <> 255
),
changed AS (
  UPDATE money_rules
     SET min_deposit = 255,
         rules_version = rules_version + 1,
         updated_by = 'migration:064',
         updated_at = now()
   WHERE id IN (SELECT id FROM previous)
  RETURNING *
)
INSERT INTO money_rule_changes (admin, changes, rules_version)
SELECT 'migration:064',
       jsonb_build_object('min_deposit', jsonb_build_object('before', p.min_deposit, 'after', c.min_deposit)),
       c.rules_version
  FROM previous p JOIN changed c USING (id);
