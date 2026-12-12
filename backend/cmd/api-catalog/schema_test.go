package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"go/types"
	"testing"
)

// A multi-return repository call must retain the selected variable's model;
// treating the whole call as its initializer previously erased product fields.
func TestResponseFromMultiReturnCallRetainsJSONModel(t *testing.T) {
	const source = `package fixture
 type Product struct { ID string ` + "`json:\"id\"`" + `; Secret string ` + "`json:\"-\"`" + ` }
 func fetch() (Product, error) { return Product{}, nil }
 func write(w any, status int, value any) {}
 func endpoint(w any) { item, err := fetch(); _ = err; write(w, 200, map[string]any{"data":item}) }
 `
	fs := token.NewFileSet()
	f, err := parser.ParseFile(fs, "fixture.go", source, 0)
	if err != nil {
		t.Fatal(err)
	}
	info := &types.Info{Types: map[ast.Expr]types.TypeAndValue{}, Defs: map[*ast.Ident]types.Object{}, Uses: map[*ast.Ident]types.Object{}}
	if _, err = (&types.Config{}).Check("fixture", fs, []*ast.File{f}, info); err != nil {
		t.Fatal(err)
	}
	x := &inspector{info: info, funcs: map[string]*ast.FuncDecl{}, models: map[string]any{}, active: map[string]bool{}}
	for _, d := range f.Decls {
		if fn, ok := d.(*ast.FuncDecl); ok {
			x.funcs[fn.Name.Name] = fn
		}
	}
	response := x.contract("endpoint")["responses"].(schema)["200"].(schema)
	data := response["properties"].(schema)["data"].(schema)
	if data["$ref"] != "#/components/schemas/fixture_Product" {
		t.Fatalf("lost product schema: %#v", data)
	}
	fields := x.models["fixture_Product"].(schema)["properties"].(schema)
	if _, ok := fields["id"]; !ok {
		t.Fatal("JSON id missing")
	}
	if _, ok := fields["Secret"]; ok {
		t.Fatal("json:- field exposed")
	}
}
