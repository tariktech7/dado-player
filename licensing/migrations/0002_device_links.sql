CREATE TABLE device_links (
 subject TEXT PRIMARY KEY REFERENCES devices(subject),
 primary_subject TEXT NOT NULL REFERENCES devices(subject),
 CHECK(subject <> primary_subject)
);
CREATE INDEX device_links_primary ON device_links(primary_subject);
