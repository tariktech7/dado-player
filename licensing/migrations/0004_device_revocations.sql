CREATE TABLE device_revocations (
 subject TEXT PRIMARY KEY REFERENCES devices(subject),
 revoked_at INTEGER NOT NULL,
 reason TEXT NOT NULL DEFAULT ''
);
