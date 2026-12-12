// api-catalog enumerates the real HTTP router without starting services.
package main

import (
	"commerce-platform/backend/internal/httpapi"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"net/http"
	"os"
	"reflect"
	"runtime"
	"sort"
	"strings"
)

type route struct {
	Method        string `json:"method"`
	Path          string `json:"path"`
	Handler       string `json:"handler"`
	Authenticated bool   `json:"authenticated"`
	Contract      schema `json:"contract"`
}

func main() {
	var server httpapi.Server
	x := inspectPackage()
	routes := []route{}
	err := chi.Walk(server.RouteTree(), func(method, path string, handler http.Handler, middleware ...func(http.Handler) http.Handler) error {
		name := runtime.FuncForPC(reflect.ValueOf(handler).Pointer()).Name()
		if i := strings.LastIndex(name, "."); i >= 0 {
			name = name[i+1:]
		}
		name = strings.TrimSuffix(name, "-fm")
		authenticated := false
		for _, mw := range middleware {
			if strings.Contains(runtime.FuncForPC(reflect.ValueOf(mw).Pointer()).Name(), "authenticate") {
				authenticated = true
			}
		}
		routes = append(routes, route{method, path, name, authenticated, x.contract(name)})
		return nil
	})
	if err != nil {
		panic(err)
	}
	sort.Slice(routes, func(i, j int) bool {
		if routes[i].Path == routes[j].Path {
			return routes[i].Method < routes[j].Method
		}
		return routes[i].Path < routes[j].Path
	})
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err = enc.Encode(schema{"routes": routes, "schemas": x.models}); err != nil {
		panic(err)
	}
}
