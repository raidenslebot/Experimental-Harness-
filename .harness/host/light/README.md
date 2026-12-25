# harness-light

New main conversations start with shorter lists of skills, connected servers and tools. Resumed conversations keep their existing lists until compaction. The full skill list and server instructions are available in the light state folder. The main conversation requests compaction at the size set by `compact.main`.

Nested starts run in the background so starters can rest. Each worker report wakes its starter. If the app refuses to deliver the report, the hook saves it in `light/letters` and sends a one-line notice through the app. Permission requests that no other mod has decided are declined, the background and the lead alike; a decision another mod has made stands.
