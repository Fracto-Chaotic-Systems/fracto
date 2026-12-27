---
id: X-NNNN-FLOW
title:
type: flow
state: placeholder
experiences: [key]
links: []
contributors: [] # who, and agents with their exact model designation (ADR-0035)
updated: YYYY-MM-DD
---

# Title — flow

```mermaid
flowchart TD
  AA01[AA-01 First step] --> AA02{AA-02 A choice?}
  AA02 -- yes --> AA03[AA-03 Step]
  AA02 -- no --> AA04[AA-04 Step]
```

## Steps

| Id | Step | Status | Today | To settle |
| --- | --- | --- | --- | --- |
| AA-01 | | placeholder | | |

Status is `built`, `partial`, `placeholder` or `retired`. Step ids use a two-letter
prefix unique to the experience and are never reused.
