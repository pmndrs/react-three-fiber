---
'@react-three/fiber': patch
---

Remove an object from its previous parent when it is inserted before a sibling. A `<primitive />` whose object already had a parent stayed in that parent's `children`, and when the old parent later removed it the object was left in the new parent with `parent` set to `null`.
