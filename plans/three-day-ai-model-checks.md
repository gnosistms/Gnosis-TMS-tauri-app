# Check for new AI models every three days

1. Use 72 hours from the last saved attempt for the next background check. Keep the existing provider history, startup and focus triggers, and Owner notification rules.
2. Test that no request runs just before 72 hours, that a check runs at the deadline, and that a failed attempt starts another three-day interval.
3. Run the browser tests with saved history and three-day intervals to verify that the model picker and notice actions still acknowledge each discovery once.
