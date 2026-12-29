package main

// explorerResponse reads a nonempty journal snapshot. The response shares
// records with that snapshot and is read-only through encoding.
func explorerResponse(history []decisionRevision, date string) doc {
	live := history[len(history)-1].Current
	summaries := make([]doc, 0, len(history))
	for _, rev := range history {
		if rev.Contract != nil {
			summaries = append(summaries, doc{"sequence": rev.Sequence, "contract": rev.Contract})
		}
	}
	out := searchDecisionCatalog(history, nil)
	out["conditions"] = policyConditions(live, date)
	_, out["coverage"] = selectionCoverage(live)
	out["current"], out["history"], out["examples"], out["streams"] = live, summaries, history[0].Examples, streams
	return out
}
