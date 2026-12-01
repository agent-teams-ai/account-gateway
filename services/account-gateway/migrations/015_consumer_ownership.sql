-- One durable service owner per consumer. Additive: a consumer without an owner
-- keeps its prior behavior until its first acquisition, and is never reset.
-- Superseded owners are fenced by their expired worker lease, which every
-- dispatch, effect and cleanup-claim already requires and which cannot renew.
BEGIN;
SET LOCAL search_path = ag_kernel, pg_catalog;
ALTER TABLE consumers ADD COLUMN owner_worker uuid;
ALTER TABLE consumers ADD COLUMN owner_epoch bigint NOT NULL DEFAULT 0
  CHECK (owner_epoch BETWEEN 0 AND 9007199254740991);
-- Exact engine of this epoch. Its protected retirement receipt, never a PID or
-- process absence, may end the epoch before its lease expires.
ALTER TABLE consumers ADD COLUMN owner_origin_ref text
  CHECK (owner_origin_ref ~ '^[a-zA-Z0-9_.:-]{1,128}$');
ALTER TABLE consumers ADD COLUMN owner_incarnation uuid;
ALTER TABLE consumers ADD CONSTRAINT consumers_owner_engine
  CHECK ((owner_origin_ref IS NULL) = (owner_incarnation IS NULL)
    AND (owner_worker IS NOT NULL OR owner_incarnation IS NULL));
ALTER TABLE consumers ADD CONSTRAINT consumers_owner_epoch
  CHECK ((owner_worker IS NULL) = (owner_epoch = 0));

-- Every transfer advances the epoch once and requires that no other enrolled
-- worker, including a writer predating this migration, still holds a live lease.
CREATE FUNCTION guard_consumer_owner() RETURNS trigger LANGUAGE plpgsql
  SET search_path=ag_kernel,pg_catalog AS $$
BEGIN
  IF ROW(NEW.owner_worker,NEW.owner_epoch,NEW.owner_origin_ref,NEW.owner_incarnation)
      IS NOT DISTINCT FROM ROW(OLD.owner_worker,OLD.owner_epoch,OLD.owner_origin_ref,OLD.owner_incarnation) THEN
    RETURN NEW;
  END IF;
  IF NEW.owner_worker IS NULL OR NEW.owner_worker IS NOT DISTINCT FROM OLD.owner_worker
      OR NEW.owner_epoch <> OLD.owner_epoch+1
      OR EXISTS (SELECT 1 FROM workers w WHERE w.consumer=NEW.consumer
        AND w.worker<>NEW.owner_worker AND w.lease_until>clock_timestamp()) THEN
    RAISE EXCEPTION 'consumer ownership transfer' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER consumers_owner BEFORE UPDATE OF owner_worker,owner_epoch,owner_origin_ref,owner_incarnation ON consumers
  FOR EACH ROW EXECUTE FUNCTION guard_consumer_owner();

-- Independent of the writer's version: an older binary cannot enroll or renew
-- beside an owner. Expiring a lease is always permitted.
CREATE FUNCTION guard_worker_owner() RETURNS trigger LANGUAGE plpgsql
  SET search_path=ag_kernel,pg_catalog AS $$
DECLARE owner uuid;
BEGIN
  IF NEW.lease_until<=clock_timestamp() THEN RETURN NEW; END IF;
  SELECT owner_worker INTO owner FROM consumers WHERE consumer=NEW.consumer FOR UPDATE;
  IF owner IS NOT NULL AND owner<>NEW.worker THEN
    RAISE EXCEPTION 'foreign consumer owner' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workers_owner BEFORE INSERT OR UPDATE ON workers
  FOR EACH ROW EXECUTE FUNCTION guard_worker_owner();
REVOKE ALL ON FUNCTION guard_consumer_owner(), guard_worker_owner() FROM PUBLIC;
COMMIT;
