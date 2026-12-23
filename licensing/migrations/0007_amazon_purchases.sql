CREATE TABLE amazon_device_purchases (
 subject TEXT NOT NULL REFERENCES devices(subject),
 license_id TEXT NOT NULL,
 PRIMARY KEY(subject, license_id)
);

CREATE TABLE amazon_cancellations (
 license_id TEXT PRIMARY KEY
);
