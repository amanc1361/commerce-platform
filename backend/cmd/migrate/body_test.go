package main

import (
	"strings"
	"testing"
)

func TestMigrationBodyPreservesFunctionsAndOwnsWholeFile(t *testing.T) {
	function := `CREATE FUNCTION example() RETURNS void LANGUAGE plpgsql AS $body$
 BEGIN
  PERFORM 'COMMIT; BEGIN;';
 END $body$;`
	raw := "-- header\nBEGIN;\nCREATE TABLE example(id int);\nCOMMIT;\n" + function + "\nINSERT INTO example VALUES(1);"
	body, e := migrationBody(raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(body, function) || !strings.Contains(body, "INSERT INTO example VALUES(1);") {
		t.Fatal("function or trailing SQL was changed")
	}
	if strings.Contains(body, "\nCOMMIT;") || strings.Contains(body, "\nBEGIN;") {
		t.Fatal("transaction statement retained")
	}
	for _, sql := range []string{`SELECT 'a;''b';`, `SELECT E'a\';b';`, `/* outer /* nested ; */ comment */ SELECT 1;`, `DO $$ BEGIN PERFORM 1; END $$;`, "SELECT 1; -- COMMIT;"} {
		actual, e := migrationBody(sql)
		if e != nil || actual != sql {
			t.Fatalf("SQL changed: %q => %q (%v)", sql, actual, e)
		}
	}
	if _, e := migrationBody("SELECT 'unfinished"); e == nil {
		t.Fatal("unterminated SQL accepted")
	}
}
