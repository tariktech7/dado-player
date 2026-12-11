-- Registration for web self-service records a device before it starts a trial.
ALTER TABLE devices ADD COLUMN registered_at INTEGER;
