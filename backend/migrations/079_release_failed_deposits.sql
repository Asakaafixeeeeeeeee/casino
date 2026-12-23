CREATE OR REPLACE FUNCTION release_failed_deposits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.enabled = false THEN
    WITH released AS (
      UPDATE deposit_restrictions SET removed_at=now(),removed_by=coalesce(NEW.updated_by,'system'),
        removal_reason='Failed-deposit timer switched off'
      WHERE removed_at IS NULL AND expires_at>now()
      RETURNING id,user_id
    )
    INSERT INTO deposit_restriction_events(restriction_id,user_id,actor,action,details)
    SELECT id,user_id,coalesce(NEW.updated_by,'system'),'restriction.removed',
      '{"reason":"Failed-deposit timer switched off"}'::jsonb FROM released;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS release_failed_deposits_on_disable ON deposit_restriction_settings;
CREATE TRIGGER release_failed_deposits_on_disable AFTER INSERT OR UPDATE OF enabled ON deposit_restriction_settings
FOR EACH ROW EXECUTE FUNCTION release_failed_deposits();
UPDATE deposit_restriction_settings SET enabled=false WHERE id=1 AND enabled=false;
