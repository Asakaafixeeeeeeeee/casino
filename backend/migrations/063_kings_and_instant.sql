-- Kings Mode, per-user instant withdrawal limits, and player withdrawal mode preference.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS kings_mode BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS instant_withdraw_limit NUMERIC(14,2) CHECK (instant_withdraw_limit IS NULL OR (instant_withdraw_limit >= 0.01 AND instant_withdraw_limit <= 50000)),
  ADD COLUMN IF NOT EXISTS withdraw_mode TEXT NOT NULL DEFAULT 'manual' CHECK (withdraw_mode IN ('manual', 'instant'));

-- Eligible players (after 3 qualifying deposits or in Kings Mode) may make multiple instant withdrawals.
DROP INDEX IF EXISTS one_first_payout;

-- Remove "Manual withdrawals..." phrasing from default withdrawal info copy.
WITH previous AS (
  SELECT * FROM money_rules
   WHERE id = 1 AND (
     withdraw_info LIKE '%Manual withdrawals start at GHS 0.01.%'
     OR policy_min_withdrawal LIKE 'Manual:%'
   )
),
changed AS (
  UPDATE money_rules
     SET policy_min_withdrawal = 'Minimum withdrawal: GHS 0.01. First instant payout, when available: GHS 10.00.',
         withdraw_info = replace(withdraw_info, 'Manual withdrawals start at GHS 0.01.', 'The minimum withdrawal is GHS 0.01.'),
         rules_version = rules_version + 1
   WHERE id IN (SELECT id FROM previous)
  RETURNING *
)
INSERT INTO money_rule_changes(admin, changes, rules_version)
SELECT 'migration:063',
       jsonb_build_object(
         'policy_min_withdrawal', jsonb_build_object('before', p.policy_min_withdrawal, 'after', c.policy_min_withdrawal),
         'withdraw_info', jsonb_build_object('before', p.withdraw_info, 'after', c.withdraw_info)
       ),
       c.rules_version
  FROM previous p JOIN changed c USING (id);
