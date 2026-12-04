# AI Review row scope

- Offer **Review unreviewed rows** and **Review all rows** in the warning for reviewed translations. Keep a Cancel action and open the mode selector directly when every eligible row is unreviewed.
- Carry the chosen scope through preparation, batch requests, single-row fallback, and result application. The all-rows scope includes existing reviewed rows and rechecks unchanged clarity comments. Both scopes require live rows with target-language content and use the existing review outcomes to update flags. Meaning comments require source-paired content.
- Reflect the scope in the configuration and results. Verify the modal actions, empty and deleted rows, and the request and save paths for all review modes.
- Group the two review actions on one row and check their alignment at the editor's minimum window width.
