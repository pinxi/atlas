package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// The dictionary is also the allow-list for native Memgraph relationship types.
type relation struct {
	Forward string `json:"forward"`
	Reverse string `json:"reverse"`
	Family  string `json:"family"`
	Pairs   string `json:"pairs"`
}

var vocabulary = map[string]relation{
	"OWNS":         {"Owns", "Owned by", "Accountability", "Team:Application Team:Dependency Team:InformationObject Team:Core Team:Service Team:Blueprint Team:Variant Team:Resource BusinessUnit:Platform"},
	"INCLUDES":     {"Includes", "Included in", "Structure", "Platform:Application Platform:Resource PlatformSnapshot:Snapshot PlatformSnapshot:Dependency PlatformSnapshot:Resource Snapshot:Subsystem InformationObject:InformationObject Blueprint:Service Variant:Service Service:Core"},
	"COMPRISES":    {"Comprises", "Part of", "Structure", "Application:SubsystemIdentity Subsystem:Component Workflow:WorkflowStep Contract:State"},
	"PROVIDES":     {"Provides", "Provided by", "Capability", "Application:BusinessCapability Subsystem:BusinessCapability Blueprint:TechnicalCapability Core:TechnicalCapability Dependency:TechnicalCapability"},
	"REQUIRES":     {"Requires", "Required by", "Dependency", "WorkflowStep:BusinessCapability Application:BusinessCapability Component:Variant Component:Dependency Subsystem:Variant Blueprint:TechnicalCapability Variant:TechnicalCapability Blueprint:Dependency Variant:Dependency Snapshot:Dependency Service:Dependency Core:Dependency Subsystem:Dependency"},
	"PERFORMS":     {"Performs", "Performed by", "Behavior", "Component:WorkflowStep Application:WorkflowStep"},
	"SPECIFIES":    {"Specifies", "Specified by", "Definition", "Contract:Application State:Snapshot"},
	"SPECIALIZES":  {"Specializes", "Specialized by", "Definition", "Variant:Blueprint"},
	"IMPLEMENTS":   {"Implements", "Implemented by", "Implementation", "Service:TechnicalCapability Core:Product"},
	"BINDS_TO":     {"Binds to", "Bound from", "Implementation", "Component:Component Component:Dependency InformationObject:Component InformationObject:Dependency Resource:Resource Resource:Snapshot Resource:Component Resource:Dependency InformationObject:Resource"},
	"PRODUCES":     {"Produces", "Produced by", "Information", "Component:InformationObject Resource:InformationObject"},
	"CONSUMES":     {"Consumes", "Consumed by", "Information", "Component:InformationObject Resource:InformationObject"},
	"CONNECTS_TO":  {"Connects to", "Receives connections from", "Connectivity", "Resource:Resource Component:Component"},
	"REVISION_OF":  {"Revision of", "Has revision", "History", "Subsystem:SubsystemIdentity Contract:ContractIdentity Blueprint:Identity Variant:Identity Service:Identity Core:Identity InformationObject:Identity Platform:Identity Dependency:Identity Snapshot:Identity"},
	"DERIVED_FROM": {"Derived from", "Has derivative", "History", "Snapshot:Snapshot Subsystem:Subsystem Variant:Variant Blueprint:Blueprint Contract:Contract Platform:Platform Core:Core Service:Service Dependency:Dependency"},
}

func layer(kind string) string {
	switch kind {
	case "Team", "BusinessUnit", "BusinessCapability", "Workflow", "WorkflowStep":
		return "Business"
	case "Platform", "Application", "Component", "Subsystem", "SubsystemIdentity":
		return "Application"
	case "Contract", "ContractIdentity", "State", "Snapshot", "PlatformSnapshot":
		return "Contract"
	case "Variant", "Blueprint", "TechnicalCapability":
		return "Blueprint"
	case "Service", "Core", "Product":
		return "Implementation"
	case "InformationObject":
		return "Information"
	case "Identity":
		return "History"
	default:
		return "Infrastructure"
	}
}

type scope struct {
	ID    string   `json:"id"`
	Label string   `json:"label"`
	Root  string   `json:"root"`
	Nodes []string `json:"nodes"`
	Edges []string `json:"edges"`
}
type model struct {
	nodes    Catalog
	links    map[string]Edge
	props    map[string]Doc
	usage    map[string]bool
	plans    Catalog
	contexts []scope
}

func (m *model) node(id, typ, label, version string) Doc {
	if m.nodes[id] == nil {
		m.nodes[id] = Doc{"id": id, "label": label, "type": typ, "version": version, "layer": layer(typ)}
	}
	return m.nodes[id]
}
func (m *model) link(from, kind, to, label string) string {
	id := fmt.Sprintf("%q/%s/%q/%q", from, kind, label, to)
	m.links[id] = Edge{id, kind, from, to, label}
	return id
}
func (m *model) validate() error {
	parents := map[string]string{}
	for _, e := range m.links {
		pair := str(m.nodes[e.Source]["type"]) + ":" + str(m.nodes[e.Target]["type"])
		if !slices.Contains(strings.Fields(vocabulary[e.Type].Pairs), pair) {
			return fmt.Errorf("invalid %s endpoints %s: %s", e.Type, pair, e.ID)
		}
		if e.Type == "COMPRISES" {
			if parent := parents[e.Target]; parent != "" && parent != e.Source {
				return fmt.Errorf("multiple structural parents for %s", e.Target)
			}
			parents[e.Target] = e.Source
		}
	}
	return checkParents(parents)
}
func checkParents(parents map[string]string) error {
	for child := range parents {
		seen := map[string]bool{}
		for k := child; k != ""; k = parents[k] {
			if seen[k] {
				return fmt.Errorf("structural cycle at %s", k)
			}
			seen[k] = true
		}
	}
	return nil
}

func buildModel(c Catalog) (*model, error) {
	m := &model{nodes: Catalog{}, links: map[string]Edge{}, props: map[string]Doc{}, usage: map[string]bool{}, plans: Catalog{}}
	ids := slices.Sorted(maps.Keys(c))
	for _, id := range ids {
		d := maps.Clone(c[id])
		d["layer"] = layer(str(d["type"]))
		m.nodes[id] = d
	}
	for _, id := range ids {
		d := c[id]
		typ, logical := str(d["type"]), str(d["logical"])
		if typ != "Resource" {
			identity, kind := "identity/"+typ+"/"+logical, "Identity"
			if typ == "Subsystem" {
				kind = "SubsystemIdentity"
			}
			m.node(identity, kind, str(d["label"])+" · "+logical, "")
			m.link(id, "REVISION_OF", identity, "")
		}
		switch typ {
		case "Snapshot":
			app := "application/" + logical
			m.node(app, "Application", str(d["label"]), "")["owner"] = d["owner"]
			for _, sid := range object(d["subsystems"]) {
				m.link(app, "COMPRISES", "identity/Subsystem/"+str(c[str(sid)]["logical"]), "")
			}
		case "Subsystem":
			for k, raw := range object(d["instances"]) {
				key := id + "#" + k
				label := componentName(logical, k, object(raw))
				n := m.node(key, "Component", label, str(d["version"]))
				n["owner"], n["configuration"], n["key"] = d["owner"], raw, k
				m.usage[m.link(id, "COMPRISES", key, k)] = true
				if v := str(object(raw)["variant"]); v != "" {
					m.usage[m.link(key, "REQUIRES", v, "Blueprint selection")] = true
				}
			}
		case "Platform":
			for _, a := range list(d["applications"]) {
				m.link(id, "INCLUDES", "application/"+str(a), "")
			}
			for _, f := range list(d["flows"]) {
				flow := object(f)
				kind := "CONNECTS_TO"
				switch flow["kind"] {
				case "filtersIngress", "allowsPostgres", "assumesExecutionRole", "assumesRole", "encryptsAtRest", "permitsExecution", "authorizesInvoke", "authenticatesPull":
					kind = "BINDS_TO"
				}
				if flow["layer"] == "functional" {
					// The standalone transfer platform has no application contracts.
					// Preserve its exchange semantics without inventing application pins.
					if logical == "platform/transfer" {
						m.transfer(id, flow)
					}
					continue
				}
				label := str(flow["label"])
				if flow["kind"] == "forwardsHTTPS" {
					label = "Distribute · " + label
				}
				e := m.link(id+"/"+str(flow["source"]), kind, id+"/"+str(flow["target"]), label)
				m.props[e] = maps.Clone(flow)
			}
		case "Resource":
			if dep := str(d["dependency"]); dep != "" && c[dep]["type"] == "Dependency" {
				m.link(id, "BINDS_TO", dep, "Shared resource")
			}
			if snap := str(d["snapshot"]); snap != "" {
				m.link(id, "BINDS_TO", snap, "Diagram reference")
			}
		}
		if typ != "Resource" {
			for _, e := range edges(c, id) {
				kind := map[string]string{"derivedFrom": "DERIVED_FROM", "requires": "REQUIRES", "contains": "INCLUDES", "includesResource": "INCLUDES", "provisions": "INCLUDES", "configures": "INCLUDES", "specializes": "SPECIALIZES"}[e.Type]
				if kind == "" {
					continue
				}
				key := m.link(id, kind, e.Target, e.Label)
				m.usage[key] = kind != "DERIVED_FROM" && typ != "Platform"
			}
		}
		if owner := str(d["owner"]); owner != "" && slices.Contains([]string{"Snapshot", "Blueprint", "Service", "Core", "Variant", "Resource", "Dependency"}, typ) {
			team := "team/" + owner
			m.node(team, "Team", owner, "")
			target := id
			if typ == "Snapshot" {
				target = "application/" + logical
			}
			m.link(team, "OWNS", target, "")
		}
	}
	m.offerings(c)
	m.makePlans(c, ids)
	return m, m.validate()
}

func (m *model) transfer(platform string, flow Doc) {
	type transfer struct {
		name, classification string
		reverse              bool
	}
	exchanges := map[string]transfer{
		"loadsConsole":    {"Console request", "Request", false},
		"fetchesAssets":   {"Console assets", "Dataset", true},
		"signsIn":         {"Sign-in request", "Request", false},
		"submitsJob":      {"Transfer request", "Request", false},
		"invokesResolver": {"Resolver input", "Request", false},
		"recordsJob":      {"Transfer job", "Record", false},
		"startsWorkflow":  {"Transfer instructions", "Command", false},
		"createsStack":    {"Stack request", "Request", false},
		"readsTemplate":   {"Job template", "Document", true},
		"definesTask":     {"Task definition", "Document", false},
		"pullsImage":      {"Container image", "Artifact", true},
		"copiesObjects":   {"Transferred objects", "Dataset", false},
	}
	x, ok := exchanges[str(flow["kind"])]
	if !ok {
		return
	}
	source, target := platform+"/"+str(flow["source"]), platform+"/"+str(flow["target"])
	key := platform + "/exchange/" + str(flow["kind"])
	n := m.node(key, "InformationObject", x.name, str(m.nodes[platform]["version"]))
	n["classification"] = x.classification
	m.link(key, "BINDS_TO", target, str(flow["label"]))
	if x.reverse {
		source, target = target, source
	}
	m.link(source, "PRODUCES", key, "")
	m.link(target, "CONSUMES", key, "")
}

func componentName(logical, k string, raw Doc) string {
	names := map[string]string{"orders/app.web": "Storefront", "orders/app.api": "Orders API", "orders/data.db": "Order Ledger", "orders/data.oracle": "Oracle", "orders/batch.batch": "Reporting", "orders/storage.bucket": "Order Exports", "billing/app.api": "Billing API", "billing/storage.bucket": "Invoices", "transaction/app.api": "Transaction API", "transaction/app.publisher": "Event Publisher", "transaction/data.db": "Transaction Database", "settlement/app.worker": "Settlement Worker", "settlement/data.db": "Settlement Ledger", "regulatory/storage.bucket": "Report Archive", "operations/app.web": "Staff Console", "operations/app.api": "Customer Lookup", "regulatory/app.worker": "Report Generator"}
	if name := names[logical+"."+k]; name != "" {
		return name
	}
	if label := str(raw["existing"]); label != "" {
		return label
	}
	return strings.ToUpper(k[:1]) + k[1:]
}
func (m *model) offerings(c Catalog) {
	cap := "capability/elasticity"
	m.node(cap, "TechnicalCapability", "Elasticity", "")
	for id, d := range c {
		if d["type"] == "Blueprint" && d["logical"] == "cloud/compute/blueprint/ec2" {
			m.link(id, "PROVIDES", cap, "")
		}
		if d["type"] == "Service" && d["logical"] == "internal/asg" {
			m.link(id, "IMPLEMENTS", cap, "")
			core := str(d["core"])
			m.node("product/asg", "Product", "Amazon EC2 Auto Scaling", "")
			m.node("capability/scaling", "TechnicalCapability", "Auto Scaling", "")
			m.link(core, "IMPLEMENTS", "product/asg", "")
			m.link(core, "PROVIDES", "capability/scaling", "")
		}
	}
}
