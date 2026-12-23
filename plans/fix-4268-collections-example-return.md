# An example chosen in the collections stays dropped after the user comes back (#4268)

## Problem

Choosing an example over the office's list of collections reads the documents first. Leaving the list during that read drops the
start. The check was whether the list is on screen now, so coming back before the read ended made it true again: the conversation
started, and the user was taken away from the list.

## Change

`officeCollectionsGuide.ts` counts each time the list comes on screen or leaves it. The read of the collections already used that
number to drop an old answer. A start now keeps the number it was made under, and is wanted only while it is still the same.

`busy` is let go when the list leaves the screen, so another example can be chosen on coming back. The end of the first start then
touches neither `busy` nor the message that there is no room.
