import { Rpc } from "@opencode/plugin/rpc"

// The snapshot is a plain JSON object whose shape is documented in FEED.md. A pass-through
// Standard Schema keeps every field exactly as built (no stripping, no reordering) while the RPC
// layer still validates that it is an object.
const objectSchema: any = {
  "~standard": {
    version: 1,
    vendor: "harness-panel",
    validate(value: unknown) {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        return { issues: [{ message: "expected an object" }] }
      }
      return { value }
    },
  },
}

export const PANEL_RPC_ID = "harness-panel"

export const PanelRpc = Rpc.define({
  id: PANEL_RPC_ID,
  methods: {
    snapshot: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      output: objectSchema,
    },
  },
  events: {
    changed: {
      schema: objectSchema,
    },
  },
})
