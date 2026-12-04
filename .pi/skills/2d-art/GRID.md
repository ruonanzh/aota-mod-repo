# AOTA character grids

Declare a palette, then one or more named sprite blocks. Each key represents one pixel. A period is transparent.
Declare each visible key with an approved six-digit RGB colour. Each row must match the declared width. End each block with `end`.
The following block illustrates the syntax.

```text
palette amber
  . = transparent
  k = #111412
  g = #FDD769
sprite wick 3x3
  .k.
  kgk
  .k.
end
```

Read the same-slot [original samples](../../../reference/art-samples/README.md). Use the reference dimensions and alpha rules for the target asset.
The parent supplies the approved palette. The artist saves the editable .sprite file and returns its path and block names in the foreground receipt.
