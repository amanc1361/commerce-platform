package main

import (
	"fmt"
	"regexp"
	"strings"
)

var dollarQuote = regexp.MustCompile(`^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$`)

// Migration files historically contain their own BEGIN/COMMIT, sometimes followed
// by more SQL. Strip only whole top-level transaction statements. The runner owns
// the transaction including the schema_migrations insert. Function bodies, quoted
// strings and comments must stay byte-for-byte intact.
func migrationBody(sql string) (string, error) {
	var output, code strings.Builder
	start := 0
	var quote byte
	escaped := false
	dollar := ""
	lineComment := false
	blockDepth := 0
	flush := func(end int) {
		keyword := strings.ToUpper(strings.TrimSpace(code.String()))
		if keyword != "BEGIN" && keyword != "COMMIT" {
			output.WriteString(sql[start:end])
		}
		code.Reset()
		start = end
	}
	for i := 0; i < len(sql); i++ {
		if lineComment {
			if sql[i] == '\n' {
				lineComment = false
			}
			continue
		}
		if blockDepth > 0 {
			if strings.HasPrefix(sql[i:], "/*") {
				blockDepth++
				i++
			} else if strings.HasPrefix(sql[i:], "*/") {
				blockDepth--
				i++
			}
			continue
		}
		if dollar != "" {
			if strings.HasPrefix(sql[i:], dollar) {
				code.WriteString(dollar)
				i += len(dollar) - 1
				dollar = ""
			} else {
				code.WriteByte(sql[i])
			}
			continue
		}
		if quote != 0 {
			code.WriteByte(sql[i])
			if escaped && sql[i] == '\\' && i+1 < len(sql) {
				i++
				code.WriteByte(sql[i])
				continue
			}
			if sql[i] == quote {
				if i+1 < len(sql) && sql[i+1] == quote {
					i++
					code.WriteByte(sql[i])
				} else {
					quote = 0
				}
			}
			continue
		}
		if strings.HasPrefix(sql[i:], "--") {
			lineComment = true
			code.WriteByte(' ')
			i++
			continue
		}
		if strings.HasPrefix(sql[i:], "/*") {
			blockDepth = 1
			code.WriteByte(' ')
			i++
			continue
		}
		if sql[i] == '\'' || sql[i] == '"' {
			quote = sql[i]
			escaped = quote == '\'' && i > 0 && (sql[i-1] == 'e' || sql[i-1] == 'E')
			code.WriteByte(sql[i])
			continue
		}
		if sql[i] == '$' {
			if delimiter := dollarQuote.FindString(sql[i:]); delimiter != "" {
				dollar = delimiter
				code.WriteString(delimiter)
				i += len(delimiter) - 1
				continue
			}
		}
		if sql[i] == ';' {
			flush(i + 1)
			continue
		}
		code.WriteByte(sql[i])
	}
	if quote != 0 || dollar != "" || blockDepth > 0 {
		return "", fmt.Errorf("unterminated SQL string, function body or comment")
	}
	flush(len(sql))
	return output.String(), nil
}
