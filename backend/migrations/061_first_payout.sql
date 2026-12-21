ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS moolre_ref text UNIQUE;
CREATE UNIQUE INDEX IF NOT EXISTS one_first_payout ON withdrawals(user_id)
  WHERE moolre_ref IS NOT NULL AND status IN ('PAYING','PAID');
UPDATE currencies SET min_withdrawal=10.00 WHERE code='GHS';
WITH previous AS (SELECT * FROM money_rules WHERE id=1 AND policy_min_withdrawal='GHS 20.00.'),
changed AS (UPDATE money_rules SET policy_min_withdrawal='Manual: GHS 10.00. First instant payout, when available: GHS 10.00.',
  withdraw_info=replace(withdraw_info,'The minimum withdrawal is GHS 20.00.', 'Manual withdrawals start at GHS 10.00.'),
  rules_version=rules_version+1 WHERE id IN (SELECT id FROM previous) RETURNING *)
INSERT INTO money_rule_changes(admin,changes,rules_version)
SELECT 'migration:061',jsonb_build_object(
  'policy_min_withdrawal',jsonb_build_object('before',p.policy_min_withdrawal,'after',c.policy_min_withdrawal),
  'withdraw_info',jsonb_build_object('before',p.withdraw_info,'after',c.withdraw_info)),c.rules_version
FROM previous p JOIN changed c USING(id);
