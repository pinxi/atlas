package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestDecisionDraftPolicy(t *testing.T) {
	api := &atlasAPI{}
	seed := decisionSeed(sample(t))
	const draft = "Policy/test-rule/2"
	const published = "Policy/test-rule/1"
	for key, status := range map[string]string{draft: "Draft", published: "Published"} {
		seed.Current.Records[key] = doc{
			"kind": "Policy", "version": key[len(key)-1:], "id": "test-rule",
			"metadata":      doc{"lifecycle": doc{"status": status}},
			"specification": doc{"scopes": []any{"Information/employee-record"}},
		}
	}
	seed.Current.Records[agreementID(seed.Contract)] = seed.Contract
	before := raw(seed)
	request := func(method, path string, body doc, status int) doc {
		t.Helper()
		body["expected"] = seed.Sequence
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/entities/"+path, bytes.NewReader(raw(body)))
		api.decisionEntity(w, req, []decisionRevision{seed}, path)
		if w.Code != status {
			t.Fatalf("%s %s returned %d, expected %d: %.120s", method, path, w.Code, status, w.Body.String())
		}
		var response doc
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		return response
	}
	spec := doc{
		"scopes": []any{"Information/employee-record"}, "includes": []any{published},
		"inputs": doc{"requirements": []any{doc{"description": "Complete the security review", "approvals": []any{"security"}, "criteria": []any{doc{"evidence": []any{"security-assessment"}}}}}},
	}
	preview := request("POST", draft+"/validate", doc{"yaml": render(spec)}, 200)
	if !reflect.DeepEqual(preview["specification"], spec) {
		t.Fatal("draft changed during validation")
	}
	request("POST", draft+"/validate", doc{"yaml": "includes: [Policy/test-rule/2]"}, 400)
	request("POST", draft+"/validate", doc{"yaml": "includes: [Policy/test-rule/404]"}, 400)
	request("POST", draft+"/validate", doc{"yaml": "inputs: {requirements: [{approvals: [{status: Approved}]}]}"}, 400)
	request("PUT", published+"/specification", doc{"yaml": render(spec)}, 409)
	request("PUT", "Blueprint/kubernetes-workload/1.0.0/specification", doc{"yaml": render(spec)}, 409)
	request("PATCH", agreementID(seed.Contract)+"/metadata", doc{"metadata": doc{"description": "replace terms"}}, 405)
	request("POST", "Blueprint/private-api/1.1.0/reviews", doc{}, 405)
	for _, patch := range []doc{
		{"lifecycle": doc{"status": "Draft"}},
		{"governance": doc{"reviews": []any{"pass"}}},
		{"extra": doc{"approvals": []any{doc{"decision": "granted"}}}},
		{"evidence": "external result"},
	} {
		request("PATCH", published+"/metadata", doc{"metadata": patch}, 400)
	}
	// A valid technical classification still breaks the consumers that rely on
	// Billing to perform this business Capability.
	reclassified := request("PATCH", "Capability/payment-processing/metadata", doc{"metadata": doc{
		"domain": "technical", "stream": streams[0].Name, "bucket": streams[0].Buckets[0].Name,
	}}, 400)
	if !strings.Contains(str(reclassified["error"]), "payment-processing") {
		t.Fatal("reclassification was not checked against production", reclassified["error"])
	}
	if !bytes.Equal(before, raw(seed)) {
		t.Error("validation mutated production")
	}
}
