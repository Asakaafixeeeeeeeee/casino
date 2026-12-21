UPDATE currencies SET min_withdrawal=0.01 WHERE code='GHS';
WITH previous AS (SELECT * FROM money_rules WHERE id=1 AND policy_min_withdrawal IN ('GHS 10.00.', 'Manual: GHS 10.00. First instant payout, when available: GHS 10.00.')),
changed AS (UPDATE money_rules SET policy_min_withdrawal='Manual: GHS 0.01. First instant payout, when available: GHS 10.00.',
  withdraw_info=replace(replace(withdraw_info,'The minimum withdrawal is GHS 10.00.', 'Manual withdrawals start at GHS 0.01.'),'Manual withdrawals start at GHS 10.00.', 'Manual withdrawals start at GHS 0.01.'),
  rules_version=rules_version+1 WHERE id IN (SELECT id FROM previous) RETURNING *)
INSERT INTO money_rule_changes(admin,changes,rules_version)
SELECT 'migration:062',jsonb_build_object(
  'policy_min_withdrawal',jsonb_build_object('before',p.policy_min_withdrawal,'after',c.policy_min_withdrawal),
  'withdraw_info',jsonb_build_object('before',p.withdraw_info,'after',c.withdraw_info)),c.rules_version
FROM previous p JOIN changed c USING(id);
