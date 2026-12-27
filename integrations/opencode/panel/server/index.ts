import { Plugin } from "@opencode/plugin"
import { PanelRpc } from "./rpc.js"
import { Feed } from "./feed.js"

export default Plugin.define({
  id: "harness-panel",
  async setup(ctx) {
    const options: any = ctx.options || {}
    const feed = new Feed({
      ...(options.dbPath ? { dbPath: options.dbPath } : {}),
      ...(options.configDir ? { configDir: options.configDir } : {}),
      ...(options.projectDir ? { projectDir: options.projectDir } : {}),
      projectDir: options.projectDir || ctx.location?.directory || process.cwd(),
    })
    const registration = await ctx.rpc.register(PanelRpc, {
      snapshot: async () => feed.snapshot(),
    })
    feed.setEmit((snapshot: any) => registration.events.emit("changed", snapshot))
    return () => {
      feed.setEmit(null as any)
      feed.stop()
      void registration.dispose()
    }
  },
})
