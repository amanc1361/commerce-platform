package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/constant"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"os"
	"os/exec"
	"reflect"
	"strings"
)

type schema = map[string]any

type inspector struct {
	info   *types.Info
	funcs  map[string]*ast.FuncDecl
	models map[string]any
	active map[string]bool
}

func inspectPackage() *inspector {
	cmd := exec.Command("go", "list", "-deps", "-export", "-json", "./internal/httpapi")
	raw, err := cmd.Output()
	if err != nil {
		panic(err)
	}
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	exports := map[string]string{}
	var target struct {
		Dir     string
		GoFiles []string
	}
	for {
		var p struct {
			ImportPath, Export, Dir string
			GoFiles                 []string
		}
		if err = dec.Decode(&p); err == io.EOF {
			break
		}
		if err != nil {
			panic(err)
		}
		exports[p.ImportPath] = p.Export
		if strings.HasSuffix(p.ImportPath, "/internal/httpapi") {
			target.Dir = p.Dir
			target.GoFiles = p.GoFiles
		}
	}
	fs := token.NewFileSet()
	files := []*ast.File{}
	funcs := map[string]*ast.FuncDecl{}
	for _, name := range target.GoFiles {
		f, e := parser.ParseFile(fs, target.Dir+"/"+name, nil, 0)
		if e != nil {
			panic(e)
		}
		files = append(files, f)
		for _, d := range f.Decls {
			if fn, ok := d.(*ast.FuncDecl); ok {
				funcs[fn.Name.Name] = fn
			}
		}
	}
	info := &types.Info{Types: map[ast.Expr]types.TypeAndValue{}, Defs: map[*ast.Ident]types.Object{}, Uses: map[*ast.Ident]types.Object{}}
	conf := types.Config{Importer: importer.ForCompiler(fs, "gc", func(path string) (io.ReadCloser, error) { return os.Open(exports[path]) })}
	if _, err = conf.Check("commerce-platform/backend/internal/httpapi", fs, files, info); err != nil {
		panic(err)
	}
	return &inspector{info, funcs, map[string]any{}, map[string]bool{}}
}
func (x *inspector) shape(t types.Type) schema {
	if t == nil {
		return schema{"description": "Dynamic JSON; inspect live response."}
	}
	t = types.Unalias(t)
	switch v := t.(type) {
	case *types.Pointer:
		return schema{"anyOf": []any{x.shape(v.Elem()), schema{"type": "null"}}}
	case *types.Named:
		name := v.Obj().Name()
		if v.Obj().Pkg() != nil {
			name = v.Obj().Pkg().Name() + "_" + name
		}
		if v.Obj().Pkg() != nil && v.Obj().Pkg().Scope().Lookup(v.Obj().Name()) != v.Obj() {
			name += fmt.Sprintf("_%d", v.Obj().Pos())
		}
		if name == "time_Time" {
			return schema{"type": "string", "format": "date-time"}
		}
		if name == "json_RawMessage" {
			return schema{"description": "Dynamic JSON document; structure depends on content type."}
		}
		if _, ok := v.Underlying().(*types.Struct); !ok {
			return x.shape(v.Underlying())
		}
		if !x.active[name] {
			x.active[name] = true
			x.models[name] = x.shape(v.Underlying())
		}
		return schema{"$ref": "#/components/schemas/" + name}
	case *types.Basic:
		switch {
		case v.Info()&types.IsBoolean != 0:
			return schema{"type": "boolean"}
		case v.Info()&types.IsInteger != 0:
			return schema{"type": "integer"}
		case v.Info()&types.IsFloat != 0:
			return schema{"type": "number"}
		case v.Info()&types.IsString != 0:
			return schema{"type": "string"}
		}
	case *types.Slice:
		return schema{"type": "array", "items": x.shape(v.Elem())}
	case *types.Array:
		return schema{"type": "array", "items": x.shape(v.Elem()), "minItems": v.Len(), "maxItems": v.Len()}
	case *types.Map:
		return schema{"type": "object", "additionalProperties": x.shape(v.Elem())}
	case *types.Struct:
		props := schema{}
		for i := 0; i < v.NumFields(); i++ {
			f := v.Field(i)
			if !f.Exported() {
				continue
			}
			tag := reflect.StructTag(v.Tag(i)).Get("json")
			name := strings.Split(tag, ",")[0]
			if name == "-" {
				continue
			}
			if name == "" {
				name = f.Name()
			}
			props[name] = x.shape(f.Type())
		}
		return schema{"type": "object", "properties": props}
	}
	return schema{"description": "Dynamic JSON value; inspect live response."}
}
func (x *inspector) literal(e ast.Expr) any {
	if tv, ok := x.info.Types[e]; ok && tv.Value != nil {
		switch tv.Value.Kind() {
		case constant.String:
			return constant.StringVal(tv.Value)
		case constant.Int:
			n, _ := constant.Int64Val(tv.Value)
			return n
		case constant.Bool:
			return constant.BoolVal(tv.Value)
		}
	}
	return nil
}
func callName(e ast.Expr) string {
	switch c := e.(type) {
	case *ast.Ident:
		return c.Name
	case *ast.SelectorExpr:
		return c.Sel.Name
	}
	return ""
}
func (x *inspector) expression(e ast.Expr, init map[types.Object]ast.Expr, depth int) schema {
	if depth > 8 {
		return x.shape(x.info.TypeOf(e))
	}
	if id, ok := e.(*ast.Ident); ok {
		if v, ok := init[x.info.Uses[id]]; ok {
			// Multi-value function calls have tuple types. Preserve the actual
			// variable's type; only inline literals to recover map properties.
			if _, composite := v.(*ast.CompositeLit); composite {
				return x.expression(v, init, depth+1)
			}
			if x.literal(v) != nil {
				return x.expression(v, init, depth+1)
			}
		}
	}
	if c, ok := e.(*ast.CompositeLit); ok {
		if _, ok := x.info.TypeOf(e).Underlying().(*types.Map); ok {
			p := schema{}
			for _, el := range c.Elts {
				if kv, ok := el.(*ast.KeyValueExpr); ok {
					if k, ok := x.literal(kv.Key).(string); ok {
						p[k] = x.expression(kv.Value, init, depth+1)
					}
				}
			}
			if len(p) > 0 {
				return schema{"type": "object", "properties": p}
			}
		}
	}
	out := x.shape(x.info.TypeOf(e))
	if v := x.literal(e); v != nil {
		out["example"] = v
	}
	return out
}
func (x *inspector) contract(name string) schema { return x.contractDepth(name, 0) }
func (x *inspector) contractDepth(name string, depth int) schema {
	fn := x.funcs[name]
	if fn == nil {
		return schema{}
	}
	init := map[types.Object]ast.Expr{}
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		switch a := n.(type) {
		case *ast.AssignStmt:
			for i, l := range a.Lhs {
				if i >= len(a.Rhs) {
					break
				}
				if id, ok := l.(*ast.Ident); ok {
					obj := x.info.Defs[id]
					if obj == nil {
						obj = x.info.Uses[id]
					}
					init[obj] = a.Rhs[i]
				}
			}
		case *ast.ValueSpec:
			for i, id := range a.Names {
				if i < len(a.Values) {
					init[x.info.Defs[id]] = a.Values[i]
				}
			}
		}
		return true
	})
	bodies := []any{}
	responses := schema{}
	query := schema{}
	errors := []any{}
	forms := schema{}
	headers := schema{}
	statuses := func(e ast.Expr) []string {
		result := []string{}
		if n := x.literal(e); n != nil {
			return []string{fmt.Sprint(n)}
		}
		id, ok := e.(*ast.Ident)
		if !ok {
			return result
		}
		obj := x.info.Uses[id]
		ast.Inspect(fn.Body, func(n ast.Node) bool {
			switch a := n.(type) {
			case *ast.AssignStmt:
				for i, l := range a.Lhs {
					if i >= len(a.Rhs) {
						break
					}
					if target, ok := l.(*ast.Ident); ok {
						other := x.info.Defs[target]
						if other == nil {
							other = x.info.Uses[target]
						}
						if other == obj {
							if v := x.literal(a.Rhs[i]); v != nil {
								result = append(result, fmt.Sprint(v))
							}
						}
					}
				}
			}
			return true
		})
		return result
	}

	ast.Inspect(fn.Body, func(n ast.Node) bool {
		c, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		nm := callName(c.Fun)
		if (nm == "decodeJSON" && len(c.Args) >= 3) || (nm == "Decode" && len(c.Args) == 1) {
			e := c.Args[len(c.Args)-1]
			if u, ok := e.(*ast.UnaryExpr); ok {
				e = u.X
			}
			bodies = append(bodies, x.shape(x.info.TypeOf(e)))
		}
		if nm == "write" && len(c.Args) == 3 {
			for _, status := range statuses(c.Args[1]) {
				responses[status] = x.expression(c.Args[2], init, 0)
			}
		}
		if nm == "WriteHeader" && len(c.Args) == 1 {
			for _, status := range statuses(c.Args[0]) {
				responses[status] = schema{"description": "Empty response body"}
			}
		}
		if nm == "Get" && len(c.Args) == 1 {
			if sel, ok := c.Fun.(*ast.SelectorExpr); ok {
				if h, ok := sel.X.(*ast.SelectorExpr); ok && h.Sel.Name == "Header" {
					if k, ok := x.literal(c.Args[0]).(string); ok {
						headers[k] = schema{"type": "string"}
					}
				}
			}
		}
		if depth < 3 && nm != "problem" && nm != "write" && nm != "decodeJSON" && nm != name && x.funcs[nm] != nil && len(c.Args) >= 2 {
			a, okA := c.Args[0].(*ast.Ident)
			b, okB := c.Args[1].(*ast.Ident)
			if okA && okB && a.Name == "w" && b.Name == "r" {
				sub := x.contractDepth(nm, depth+1)
				if req, ok := sub["request"]; ok {
					bodies = append(bodies, req)
				}
				for k, v := range sub["responses"].(schema) {
					responses[k] = v
				}
				for k, v := range sub["query"].(schema) {
					query[k] = v
				}
				errors = append(errors, sub["errors"].([]any)...)
			}
		}

		if nm == "problem" && len(c.Args) >= 4 {
			errors = append(errors, schema{"status": x.literal(c.Args[1]), "code": x.literal(c.Args[2]), "message": x.literal(c.Args[3])})
		}
		if nm == "Get" && len(c.Args) == 1 {
			if sel, ok := c.Fun.(*ast.SelectorExpr); ok {
				if q, ok := sel.X.(*ast.CallExpr); ok && callName(q.Fun) == "Query" {
					if k, ok := x.literal(c.Args[0]).(string); ok {
						query[k] = schema{"type": "string"}
					}
				}
			}
		}
		if nm == "intParam" && len(c.Args) >= 5 {
			if k, ok := x.literal(c.Args[1]).(string); ok {
				query[k] = schema{"type": "integer", "default": x.literal(c.Args[2]), "minimum": x.literal(c.Args[3]), "maximum": x.literal(c.Args[4])}
			}
		}
		if (nm == "FormValue" || nm == "FormFile") && len(c.Args) == 1 {
			if k, ok := x.literal(c.Args[0]).(string); ok {
				s := schema{"type": "string"}
				if nm == "FormFile" {
					s["format"] = "binary"
				}
				forms[k] = s
			}
		}
		return true
	})
	// Session and cookie helpers emit shared responses outside the handler body.
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		if c, ok := n.(*ast.CallExpr); ok && callName(c.Fun) == "startSession" {
			responses["200"] = schema{"type": "object", "properties": schema{"access_token": schema{"type": "string"}, "token_type": schema{"type": "string", "example": "Bearer"}, "expires_in": schema{"type": "integer", "example": 900}, "guest_cart_merged": schema{"type": "boolean"}}}
		}
		return true
	})
	out := schema{"responses": responses, "errors": errors, "query": query, "form": forms, "headers": headers}
	if len(bodies) == 1 {
		out["request"] = bodies[0]
	} else if len(bodies) > 1 {
		out["request"] = schema{"anyOf": bodies}
	}
	return out
}
