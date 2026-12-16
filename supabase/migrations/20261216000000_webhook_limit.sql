-- Serialize inserts and ownership changes for each user. Locking the parent
-- row also works when the user has no existing webhooks.
CREATE OR REPLACE FUNCTION enforce_webhook_config_limit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM users WHERE id = NEW.user_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM webhook_configs WHERE user_id = NEW.user_id) >= 5 THEN
    RAISE EXCEPTION 'webhook_limit_reached' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS webhook_config_limit ON webhook_configs;
CREATE TRIGGER webhook_config_limit
BEFORE INSERT OR UPDATE OF user_id ON webhook_configs
FOR EACH ROW EXECUTE FUNCTION enforce_webhook_config_limit();
