// What belongs to one install alone. Set from the environment when the hook is installed; nothing here names a place on one computer.
// Names of the skills the install wrote itself, listed with what they are for; all other skills come back by name only.
export const OURS = String(process.env.HARNESS_OWN_SKILLS || '').split(',').map((s) => s.trim()).filter(Boolean)
// Where the install's values are written, if it uses a different ledger.
export const VALUES = process.env.HARNESS_VALUES || (process.env.HARNESS_LEDGER ? `${process.env.HARNESS_LEDGER}/values.jsonl` : '')
