package main

type Doc = map[string]any
type Catalog = map[string]Doc
type Edge struct {
	ID     string `json:"id"`
	Type   string `json:"type"`
	Source string `json:"source"`
	Target string `json:"target"`
	Label  string `json:"label"`
}
