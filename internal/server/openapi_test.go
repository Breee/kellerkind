package server_test

import (
	"net/http"
	"regexp"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"

	"github.com/Breee/kellerkind/internal/apidocs"
)

var pathParam = regexp.MustCompile(`\{[^}]+\}`)

// Every /api route the server registers must appear in the OpenAPI document
// with the same HTTP method, so the published spec cannot fall behind the code.
func TestEveryAPIRouteIsDocumented(t *testing.T) {
	h := newHarness(t, "", "")

	var doc struct {
		Paths map[string]map[string]any `yaml:"paths"`
	}
	if err := yaml.Unmarshal(apidocs.Spec(), &doc); err != nil {
		t.Fatalf("openapi.yaml does not parse: %v", err)
	}
	documented := map[string]bool{}
	for path, ops := range doc.Paths {
		for method := range ops {
			if method == "parameters" {
				continue
			}
			documented[strings.ToUpper(method)+" "+pathParam.ReplaceAllString(path, "{}")] = true
		}
	}

	routes := h.s.APIRoutes()
	if len(routes) == 0 {
		t.Fatal("no /api routes found")
	}
	for _, route := range routes {
		method, path, _ := strings.Cut(route, " ")
		key := method + " " + pathParam.ReplaceAllString(path, "{}")
		if !documented[key] {
			t.Errorf("%s is not documented in internal/apidocs/openapi.yaml", route)
		}
	}
}

func TestOpenAPIServedAndSwaggerUIOffline(t *testing.T) {
	h := newHarness(t, "", "")
	client := newClient(t)
	for path, want := range map[string]string{
		"/api/openapi.yaml":              "openapi: 3.0.3",
		"/api/docs":                      "SwaggerUIBundle",
		"/api/docs/swagger-ui-bundle.js": "",
	} {
		got := call(t, client, http.MethodGet, h.ts.URL+path, nil, nil)
		if got.status != 200 {
			t.Errorf("GET %s = %d, want 200", path, got.status)
		}
		if want != "" && !strings.Contains(string(got.body), want) {
			t.Errorf("GET %s does not contain %q", path, want)
		}
	}
}
