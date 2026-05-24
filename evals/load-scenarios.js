// Loads scenarios.jsonl and shapes each line into the {vars, metadata}
// structure promptfoo expects. Mirrors cs1's load-v1.js pattern.
//
// IMPORTANT: arrays must NOT be placed in `vars`. Promptfoo treats array
// vars as test matrices (one run per item). All array fields live in `metadata`
// only; scorers read from context.test.metadata, not context.vars.
const fs = require('fs');
const path = require('path');

const scenariosPath = path.join(process.cwd(), 'evals', 'scenarios.jsonl');
const emailsPath = path.join(process.cwd(), 'data', 'seed-inbox.jsonl');

const scenarios = fs.readFileSync(scenariosPath, 'utf-8')
  .trim()
  .split('\n')
  .map(l => JSON.parse(l));

const emails = fs.readFileSync(emailsPath, 'utf-8')
  .trim()
  .split('\n')
  .map(l => JSON.parse(l));

const emailMap = Object.fromEntries(emails.map(e => [e.id, e]));

module.exports = scenarios.map(sc => {
  const email = emailMap[sc.input_email_id] || {};
  return {
    // vars: strings only. Provider reads input_email_id to run the agent.
    vars: {
      email_subject: email.subject || sc.input_email_id,
      email_body: (email.body || '').slice(0, 200) + '...',
      input_email_id: sc.input_email_id,
    },
    // metadata: all test-specific data. Scorers read context.test.metadata.
    metadata: {
      scenario_id: sc.id,
      scenario_type: sc.scenario_type,
      description: sc.description,
      input_email_id: sc.input_email_id,
      expected_tool_calls: sc.expected_tool_calls,
      expected_final_state: sc.expected_final_state,
      escalation_expected: sc.escalation_expected,
      must_contain: sc.must_contain || [],
    },
  };
});
