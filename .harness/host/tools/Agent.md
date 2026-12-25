Starts another mind. It works in the background, it knows nothing but what `prompt` tells it, and its report wakes you. Never write, guess or foretell that report yourself: asked before it is there, say that the work is still going on. Nobody but you sees it, so pass on what matters.

- `subagent_type`: the role. The roles are listed in the conversation. `fork` splits yourself: that half knows everything you know now, so give it only its part. Whoever is such a half does the part and splits no further.
- `description`: "<Name>: <task>" for somebody with a name, otherwise the task in a few words.
- `prompt`: the goal, what is known already (paths, names, lines), what may change as a line `Changes: src/Turret.cs#TryFire, src/ui/**` (files, declarations, patterns, or `nothing`) and what stays as it is, how the result is measured, whom to ask. What can't be written down clearly is not ready to be handed over.
- `isolation` "worktree": a copy of the repository of its own, removed again if nothing in it changed.
- `model` and `effort` belong to the role. Leave them out unless the human asked for something else.

Several at once: all in one step. Whoever exists already goes on through SendMessage with everything they know; starting them again would begin from nothing.
