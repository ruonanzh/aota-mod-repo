# Project subagents

The project settings load `./vendor/pi-subagents` from this checkout.
The runtime and its two bundled dependencies match Probably Stolen commit `54bf2b5` byte for byte.
That checkout uses the EU5 foreground package and includes the parent-scoped shutdown fix.

The package registers the foreground `subagent` tool with `model-only` exposure. The parent model calls it directly, including when codemode is enabled. The three project profiles live in `.pi/agents/`.
Each profile declares its read tools and its private preview extension. The parent receives the result and writes the mod files.

The MIT license for pi-subagents is in `pi-subagents/LICENSE`. The bundled acorn and yaml packages retain their license files.
