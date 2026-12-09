CREATE TABLE device_link_exclusions (
 subject TEXT NOT NULL REFERENCES devices(subject),
 primary_subject TEXT NOT NULL REFERENCES devices(subject),
 blocked_at INTEGER NOT NULL,
 PRIMARY KEY(subject, primary_subject)
);
