-- Full-text search over works (SPEC.md §4.4.6). Normative: copied verbatim from the spec.

CREATE VIRTUAL TABLE works_fts USING fts5(
  title,
  author_display,
  content = 'works',
  content_rowid = 'rid',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER works_fts_ai AFTER INSERT ON works BEGIN
  INSERT INTO works_fts(rowid, title, author_display) VALUES (new.rid, new.title, new.author_display);
END;

CREATE TRIGGER works_fts_ad AFTER DELETE ON works BEGIN
  INSERT INTO works_fts(works_fts, rowid, title, author_display)
  VALUES ('delete', old.rid, old.title, old.author_display);
END;

CREATE TRIGGER works_fts_au AFTER UPDATE OF title, author_display ON works BEGIN
  INSERT INTO works_fts(works_fts, rowid, title, author_display)
  VALUES ('delete', old.rid, old.title, old.author_display);
  INSERT INTO works_fts(rowid, title, author_display) VALUES (new.rid, new.title, new.author_display);
END;
